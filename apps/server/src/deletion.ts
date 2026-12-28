// Deleting a score (docs/spec/accounts.md, section 8; docs/spec/routes.md, 3.3): its Owner
// deletes it, softly; for 30 days the Owner finds it among the deleted ones and can restore it;
// after that a job of this process deletes it for good, its members and its versions with it, or
// the Owner does before that. The folders in the trash go the same way (folders.ts).
import { Forbidden } from "@hocuspocus/common";
import { DELETED_SCORE_DAYS, deletedScoreList } from "@studio/contracts";
import type { FastifyInstance } from "fastify";
import { Op, type Transaction, type WhereOptions } from "sequelize";

import type { Collab } from "./collab";
import { daysAgo, NOW } from "./db/clock";
import { Folder, Score, ScoreMember } from "./db/models";
import { lockFolders } from "./folderTree";
import { isUuid, notFound } from "./http";
import { changeMembers, unlessRefused } from "./members";
import { purgeExpiredRecognitions } from "./recognitions";

/** How often the job that deletes for good runs; it also runs once as the server starts. */
export const PURGE_INTERVAL_MS = 60 * 60 * 1000;

/**
 * The moment 30 days ago, by the clock of the database, which also says when a score is deleted:
 * what is deleted for good cannot be brought back, so no clock of a process, which may jump,
 * decides it. A score deleted at this moment or later can still be restored; one deleted before
 * is to be deleted for good. A folder too.
 */
const RESTORABLE_SINCE = daysAgo(DELETED_SCORE_DAYS);

/** `deleted_at` of a score, or a folder, its Owner can still restore: what is in the trash. */
export const RESTORABLE = { [Op.gte]: RESTORABLE_SINCE };

/**
 * Delete for good the scores deleted more than 30 days ago; returns how many. Their members go
 * with them, and their versions, by the foreign keys of those tables (`ON DELETE CASCADE`). Rows
 * of the `scores` table only, and only those marked deleted.
 */
export async function purgeDeletedScores(): Promise<number> {
  return Score.destroy({ where: { deletedAt: { [Op.ne]: null, [Op.lt]: RESTORABLE_SINCE } } });
}

/**
 * Delete for good the folders deleted more than 30 days ago; returns how many. What went to the
 * trash with one has the same `deleted_at`, and goes in the same run. Whatever else names it (a
 * score of someone else's kept in it) is at the top from then on: those foreign keys are set null.
 */
export async function purgeDeletedFolders(): Promise<number> {
  return Folder.destroy({ where: { deletedAt: { [Op.ne]: null, [Op.lt]: RESTORABLE_SINCE } } });
}

/**
 * Lock the rows of these scores, of those that are as `where` says, in the order of their ids,
 * and return the ids of the ones the account owns. Whose they are is read only then: a score
 * being handed over meanwhile is waited for, and belongs to whoever got it.
 */
export async function lockOwnedScores(ids: string[], accountId: string, where: WhereOptions<Score>, transaction: Transaction): Promise<string[]> {
  if (ids.length === 0) return [];
  const locked = await Score.findAll({ where: { [Op.and]: [{ id: ids }, where] }, attributes: ["id"], order: [["id", "ASC"]], lock: transaction.LOCK.UPDATE, transaction });
  const owned = await ScoreMember.findAll({ where: { scoreId: locked.map(({ id }) => id), accountId, role: "owner" }, attributes: ["scoreId"], transaction });
  return owned.map(({ scoreId }) => scoreId);
}

/**
 * Delete these scores softly, their rows locked: by themselves, or with a folder of their Owner's
 * (`deletedWith`). The link goes for good: a score restored has none until its Owner makes one.
 * `silent`: `updated_at` stays what the last change of the content left. Once it is committed,
 * `closeDeleted`.
 */
export async function deleteScores(ids: string[], deletedWith: string | null, transaction: Transaction): Promise<void> {
  await Score.update({ deletedAt: NOW, deletedWith, linkToken: null }, { where: { id: ids }, silent: true, transaction });
}

/**
 * After the commit: everyone's connections to these scores, the guests' and the ones still loading
 * too. Whatever comes back finds no score (docs/spec/accounts.md, section 9).
 */
export function closeDeleted(collab: Collab, ids: string[]): void {
  for (const scoreId of ids) collab.closeConnections({ scoreId }, Forbidden);
}

/**
 * Bring these scores back from the trash, their rows locked. Whatever link a row holds is not one
 * of the score restored: it has none until its Owner makes one (docs/spec/accounts.md, section 7).
 */
export async function restoreScores(ids: string[], transaction: Transaction): Promise<void> {
  await Score.update({ deletedAt: null, deletedWith: null, linkToken: null }, { where: { id: ids }, silent: true, transaction });
}

type ScoreParams = { Params: { id: string } };

export function registerDeletion(app: FastifyInstance, { collab }: { collab: Collab }): void {
  // Only an Owner has any. Those that went with a folder are not listed: the folder is
  // (docs/spec/library.md, section 5).
  app.get("/api/scores/deleted", async (request) => {
    const owned = await ScoreMember.findAll({
      where: { accountId: request.account!.id, role: "owner" },
      include: [{ model: Score, as: "score", where: { deletedAt: RESTORABLE, deletedWith: null }, required: true, attributes: ["id", "title", "artist", "deletedAt"] }],
      order: [[{ model: Score, as: "score" }, "deletedAt", "DESC"]],
    });
    return deletedScoreList.parse({
      scores: owned.map((member) => {
        const score = member.get("score") as Score;
        return { id: score.id, title: score.title, artist: score.artist, deletedAt: score.deletedAt!.toISOString() };
      }),
    });
  });

  app.delete<ScoreParams>("/api/scores/:id", async (request, reply) => {
    const { id } = request.params;
    return unlessRefused(reply, async () => {
      // With the score's row locked, as every change of its members: whoever deletes is still its
      // Owner as it is deleted, not the Owner of a moment before a transfer.
      await changeMembers(id, { accountId: request.account!.id, by: "owner" }, ({ transaction }) => deleteScores([id], null, transaction));
      closeDeleted(collab, [id]);
      return reply.code(204).send();
    });
  });

  /**
   * Change a score of mine that is in the trash, its row locked, my folders held before it; false,
   * with nothing changed, when it is not there. To anyone but its Owner a deleted score is not
   * there, and neither is one not deleted, or deleted too long ago (docs/spec/security.md, section 8).
   */
  async function changeDeleted(id: string, accountId: string, change: (transaction: Transaction) => Promise<void>): Promise<boolean> {
    if (!isUuid(id)) return false;
    return Score.sequelize!.transaction(async (transaction) => {
      await lockFolders(accountId, transaction);
      // Locked: the job that deletes for good waits, then finds a score restored no longer deleted.
      if ((await lockOwnedScores([id], accountId, { deletedAt: RESTORABLE }, transaction)).length === 0) return false;
      await change(transaction);
      return true;
    });
  }

  app.post<ScoreParams>("/api/scores/:id/restore", async (request, reply) => {
    const { id } = request.params;
    const accountId = request.account!.id;
    const restored = await changeDeleted(id, accountId, async (transaction) => {
      await restoreScores([id], transaction);
      // Its folder is still in the trash: back to the top, for its Owner. The other members keep
      // it where they do (docs/spec/library.md, section 5).
      await Score.sequelize!.query(
        "UPDATE score_members SET folder_id = NULL FROM folders WHERE score_id = $1 AND account_id = $2 AND folders.id = folder_id AND folders.deleted_at IS NOT NULL",
        { bind: [id, accountId], transaction },
      );
    });
    if (!restored) return notFound(reply);
    return reply.code(204).send();
  });

  app.delete<ScoreParams>("/api/scores/deleted/:id", async (request, reply) => {
    const { id } = request.params;
    const deleted = await changeDeleted(id, request.account!.id, async (transaction) => {
      await Score.destroy({ where: { id }, transaction });
    });
    if (!deleted) return notFound(reply);
    return reply.code(204).send();
  });

  // The job, in this process: there is only one (docs/adr/0001).
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> = Promise.resolve();
  async function purge(): Promise<void> {
    try {
      const count = await purgeDeletedScores();
      if (count > 0) app.log.info({ count }, "deleted for good the scores deleted more than 30 days ago");
    } catch (error) {
      // Tried again in an hour; the scores stay deleted meanwhile.
      app.log.error({ error }, "deleting for good the scores deleted more than 30 days ago failed");
    }
    try {
      const count = await purgeDeletedFolders();
      if (count > 0) app.log.info({ count }, "deleted for good the folders deleted more than 30 days ago");
    } catch (error) {
      app.log.error({ error }, "deleting for good the folders deleted more than 30 days ago failed");
    }
    // The same job deletes the recognitions kept 7 days (docs/spec/recognizer.md, section 7).
    try {
      const count = await purgeExpiredRecognitions();
      if (count > 0) app.log.info({ count }, "deleted the recognitions started more than 7 days ago");
    } catch (error) {
      app.log.error({ error }, "deleting the recognitions started more than 7 days ago failed");
    }
  }
  app.addHook("onReady", async () => {
    running = purge();
    await running;
    timer = setInterval(() => {
      running = purge();
    }, PURGE_INTERVAL_MS);
  });
  // Before anything is closed, the database included (whoever built the app closes it in
  // `onClose`): no run is left under way.
  app.addHook("preClose", async () => {
    clearInterval(timer);
    await running;
  });
}
