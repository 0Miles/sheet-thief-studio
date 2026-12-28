// Each account's folders, and its trash (docs/spec/library.md, sections 4 and 5; docs/spec/routes.md,
// 3.3): making, renaming and moving a folder, keeping a score in one, and deleting one softly with
// what is in it, restoring it and deleting it for good. Nobody else sees them: to anyone but its
// owner a folder does not exist. Every change holds the account's folders first (`lockFolders`).
import { changeFolderRequest, createFolderRequest, deletedFolderList, folder as folderShape, folderList, MAX_FOLDERS, placeScoreRequest } from "@studio/contracts";
import type { FastifyInstance } from "fastify";
import { Op, type Transaction, type WhereOptions } from "sequelize";

import type { Collab } from "./collab";
import { NOW } from "./db/clock";
import { Folder, Score, ScoreMember } from "./db/models";
import { closeDeleted, deleteScores, lockOwnedScores, RESTORABLE, restoreScores } from "./deletion";
import { liveFolder, liveFoldersIn, lockFolders } from "./folderTree";
import { invalidRequest, isUuid } from "./http";
import { changeMembers, Refusal, unlessRefused } from "./members";

type FolderParams = { Params: { id: string } };

function shown(folder: Folder) {
  return folderShape.parse({ id: folder.id, name: folder.name, parentId: folder.parentId ?? null, createdAt: folder.createdAt.toISOString(), updatedAt: folder.updatedAt.toISOString() });
}

/** Change the account's folders in one transaction, nobody else changing them meanwhile. */
function changeFolders<T>(accountId: string, change: (transaction: Transaction) => Promise<T>): Promise<T> {
  return Folder.sequelize!.transaction(async (transaction) => {
    await lockFolders(accountId, transaction);
    return change(transaction);
  });
}

/** The account's folder with this id, in the trash by itself; a `Refusal` (404) when there is none: one that went with another is restored, or deleted for good, with that one. */
async function deletedFolder(id: string, ownerId: string, transaction: Transaction): Promise<Folder> {
  const folder = isUuid(id) ? await Folder.findOne({ where: { id, ownerId, deletedAt: RESTORABLE, deletedWith: null }, transaction }) : null;
  if (folder === null) throw new Refusal(404, "not_found");
  return folder;
}

/** The scores of the account that went to the trash with this folder, their rows locked. */
async function lockScoresDeletedWith(folderId: string, accountId: string, transaction: Transaction): Promise<string[]> {
  const scores = await Score.findAll({ where: { deletedWith: folderId }, attributes: ["id"], transaction });
  return lockOwnedScores(scores.map(({ id }) => id), accountId, { deletedWith: folderId }, transaction);
}

/**
 * Delete for good these folders of the account and these scores it owns, all in the trash, its
 * folders held. Deleting a score takes every member's placement of it away, and deleting a folder
 * empties the account's placements in it: so the rows of the scores of both kinds are locked
 * first, in the order of their ids, and two members deleting at once, each keeping the other's
 * scores in their folders, wait for one another in one order.
 */
async function deleteForGood(accountId: string, folders: WhereOptions<Folder>, scores: WhereOptions<Score>, transaction: Transaction): Promise<void> {
  const folderIds = (await Folder.findAll({ where: folders, attributes: ["id"], transaction })).map(({ id }) => id);
  const kept = await ScoreMember.findAll({ where: { accountId, folderId: folderIds }, attributes: ["scoreId"], transaction });
  const owned = await ScoreMember.findAll({
    where: { accountId, role: "owner" },
    include: [{ model: Score, as: "score", where: scores, required: true, attributes: ["id"] }],
    attributes: ["scoreId", "accountId"],
    transaction,
  });
  const ownedIds = owned.map(({ scoreId }) => scoreId);
  const touched = [...new Set([...ownedIds, ...kept.map(({ scoreId }) => scoreId)])];
  await Score.findAll({ where: { id: touched }, attributes: ["id"], order: [["id", "ASC"]], lock: transaction.LOCK.UPDATE, transaction });
  await Score.destroy({ where: { id: await lockOwnedScores(ownedIds, accountId, scores, transaction) }, transaction });
  await Folder.destroy({ where: { id: folderIds }, transaction });
}

export function registerFolders(app: FastifyInstance, { collab }: { collab: Collab }): void {
  app.get("/api/folders", async (request) => {
    const folders = await Folder.findAll({
      where: { ownerId: request.account!.id, deletedAt: null },
      order: [
        ["name", "ASC"],
        ["id", "ASC"],
      ],
    });
    return folderList.parse({ folders: folders.map(shown) });
  });

  app.post("/api/folders", async (request, reply) => {
    const body = createFolderRequest.safeParse(request.body);
    if (!body.success) return invalidRequest(reply, body.error);
    const { name, parentId } = body.data;
    const ownerId = request.account!.id;
    return unlessRefused(reply, async () => {
      const made = await changeFolders(ownerId, async (transaction) => {
        if (parentId !== null) await liveFolder(parentId, ownerId, transaction);
        // Those in the trash too.
        if ((await Folder.count({ where: { ownerId }, transaction })) >= MAX_FOLDERS) throw new Refusal(422, "limit_exceeded", { limit: "folders" });
        return Folder.create({ ownerId, name, parentId }, { transaction });
      });
      return reply.code(201).send(shown(made));
    });
  });

  app.patch<FolderParams>("/api/folders/:id", async (request, reply) => {
    const body = changeFolderRequest.safeParse(request.body);
    if (!body.success) return invalidRequest(reply, body.error);
    const { name, parentId } = body.data;
    const { id } = request.params;
    const ownerId = request.account!.id;
    return unlessRefused(reply, () =>
      changeFolders(ownerId, async (transaction) => {
        const folder = await liveFolder(id, ownerId, transaction);
        if (parentId != null) {
          const parent = await liveFolder(parentId, ownerId, transaction);
          // Into itself, or one inside it: it would be nowhere any more.
          if ((await liveFoldersIn(folder.id, transaction)).includes(parent.id)) throw new Refusal(400, "invalid_request", { issues: [{ path: ["parentId"], code: "custom" }] });
        }
        await folder.update({ ...(name === undefined ? {} : { name }), ...(parentId === undefined ? {} : { parentId }) }, { transaction });
        return shown(folder);
      }),
    );
  });

  // To the trash, with every folder in it and the scores in them that are mine: each deleted as
  // by itself (docs/spec/accounts.md, section 8), all at the same moment. What was deleted before
  // stays as it was, and so do the others' scores, at the top until the folder is restored.
  app.delete<FolderParams>("/api/folders/:id", async (request, reply) => {
    const accountId = request.account!.id;
    return unlessRefused(reply, async () => {
      const deleted = await changeFolders(accountId, async (transaction) => {
        const { id } = await liveFolder(request.params.id, accountId, transaction);
        const folders = await liveFoldersIn(id, transaction);
        // Whoever owns them now: one may be being handed over to me, or by me.
        const kept = await ScoreMember.findAll({ where: { accountId, folderId: folders }, attributes: ["scoreId"], transaction });
        const scores = await lockOwnedScores(kept.map(({ scoreId }) => scoreId), accountId, { deletedAt: null }, transaction);
        await deleteScores(scores, id, transaction);
        await Folder.update({ deletedAt: NOW }, { where: { id }, silent: true, transaction });
        await Folder.update({ deletedAt: NOW, deletedWith: id }, { where: { id: folders.filter((inside) => inside !== id) }, silent: true, transaction });
        return scores;
      });
      closeDeleted(collab, deleted);
      return reply.code(204).send();
    });
  });

  // Which of my folders I keep a score in: the other members keep it where they do.
  app.put<FolderParams>("/api/scores/:id/folder", async (request, reply) => {
    const body = placeScoreRequest.safeParse(request.body);
    if (!body.success) return invalidRequest(reply, body.error);
    const { folderId } = body.data;
    const accountId = request.account!.id;
    return unlessRefused(reply, async () => {
      await changeFolders(accountId, (within) =>
        changeMembers(
          request.params.id,
          { accountId, by: "member" },
          async ({ me, transaction }) => {
            if (folderId !== null) await liveFolder(folderId, accountId, transaction);
            await ScoreMember.update({ folderId }, { where: { scoreId: me.scoreId, accountId }, transaction });
          },
          within,
        ),
      );
      return reply.code(204).send();
    });
  });

  app.get("/api/folders/deleted", async (request) => {
    const folders = await Folder.findAll({
      where: { ownerId: request.account!.id, deletedAt: RESTORABLE, deletedWith: null },
      order: [
        ["deletedAt", "DESC"],
        ["id", "ASC"],
      ],
    });
    const scores = await Score.findAll({ where: { deletedWith: folders.map(({ id }) => id) }, attributes: ["deletedWith"] });
    return deletedFolderList.parse({
      folders: folders.map(({ id, name, deletedAt }) => ({ id, name, deletedAt: deletedAt!.toISOString(), scoreCount: scores.filter(({ deletedWith }) => deletedWith === id).length })),
    });
  });

  app.post<FolderParams>("/api/folders/:id/restore", async (request, reply) => {
    const ownerId = request.account!.id;
    return unlessRefused(reply, async () => {
      await changeFolders(ownerId, async (transaction) => {
        const { id, parentId } = await deletedFolder(request.params.id, ownerId, transaction);
        await restoreScores(await lockScoresDeletedWith(id, ownerId, transaction), transaction);
        // The folder it was in is still in the trash: back to the top.
        const parent = parentId === null ? null : await Folder.findOne({ where: { id: parentId, deletedAt: null }, attributes: ["id"], transaction });
        await Folder.update({ deletedAt: null, parentId: parent?.id ?? null }, { where: { id }, silent: true, transaction });
        await Folder.update({ deletedAt: null, deletedWith: null }, { where: { deletedWith: id }, silent: true, transaction });
      });
      return reply.code(204).send();
    });
  });

  // For good, with what went to the trash with it. What was deleted by itself before stays in the
  // trash, and is restored to the top.
  app.delete<FolderParams>("/api/folders/deleted/:id", async (request, reply) => {
    const ownerId = request.account!.id;
    return unlessRefused(reply, async () => {
      await changeFolders(ownerId, async (transaction) => {
        const { id } = await deletedFolder(request.params.id, ownerId, transaction);
        await deleteForGood(ownerId, { [Op.or]: [{ id }, { deletedWith: id }] }, { deletedWith: id }, transaction);
      });
      return reply.code(204).send();
    });
  });

  // Everything of mine in the trash, for good. What the hourly job is to delete is left to it.
  app.delete("/api/trash", async (request, reply) => {
    const accountId = request.account!.id;
    await changeFolders(accountId, (transaction) => deleteForGood(accountId, { ownerId: accountId, deletedAt: RESTORABLE }, { deletedAt: RESTORABLE }, transaction));
    return reply.code(204).send();
  });
}
