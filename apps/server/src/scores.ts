// Scores and their members (docs/spec/routes.md, 3.3; docs/spec/collab.md, sections 2 and 3):
// creating one, from the dialog or from an imported file, listing mine, opening one, giving one
// another title, and the collab ticket to edit it.
import { collabTicket, collabTicketRequest, createdScore, createScoreRequest, eachPart, importScoreRequest, type NewScore, renameScoreRequest, type Role, scoreDetails, scoreList } from "@studio/contracts";
import { addPart, barsOf, createScore, insertBars, jsonToDoc, PART_PRESETS, parsePlain, partNames, SCHEMA_VERSION, setTitle, writableCopy } from "@studio/score-model";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import * as Y from "yjs";

import { type Collab, ScoreReadOnly } from "./collab";
import type { CollabTickets } from "./collabTickets";
import { NOW } from "./db/clock";
import { Account, Folder, Score, ScoreMember } from "./db/models";
import { liveFolder, lockFolders } from "./folderTree";
import { invalidFields, invalidRequest, isUuid, notFound, rateLimited } from "./http";
import { IMPORT_BODY_LIMIT } from "./limits";
import { changeMembers, Refusal, unlessRefused } from "./members";
import { MEMBER_TICKET_BY_ACCOUNT, type RateLimiter } from "./rateLimit";

/** The score with this id, its stored state with it, unless it does not exist or is deleted. */
export async function liveScore(id: string): Promise<Score | null> {
  if (!isUuid(id)) return null;
  return Score.findOne({ where: { id, deletedAt: null }, attributes: { exclude: ["preview"] } });
}

/** The columns of a score that a membership check loads unless told others. */
const MEMBERSHIP_COLUMNS: readonly (keyof Score)[] = ["id", "title", "artist"];

/**
 * The account's role in the score, with the score (these columns of it); null when either is
 * missing, the score is deleted or the account is no member. Role and columns are read in one
 * statement, as of the same moment.
 */
export async function membership(scoreId: string, accountId: string, columns: readonly (keyof Score)[] = MEMBERSHIP_COLUMNS): Promise<{ score: Score; role: Role } | null> {
  if (!isUuid(scoreId)) return null;
  const member = await ScoreMember.findOne({
    where: { scoreId, accountId },
    // Never the Yjs state, the largest column of the table; the preview only for whoever asks for it.
    include: [{ model: Score, as: "score", where: { deletedAt: null }, required: true, attributes: [...columns] }],
  });
  return member === null ? null : { score: member.get("score") as Score, role: member.role };
}

/**
 * The score (these columns of it) when the session's account is its Owner; otherwise null, the
 * refusal sent: 404 to anyone who is no member (docs/spec/security.md, section 8), 403 to the
 * other members. Checked without any lock: whatever the route writes after it is checked again
 * with the score's row locked (`changeMembers` in members.ts), as an Owner may hand the score
 * over in between.
 */
export async function ownedScore(request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply, columns: readonly (keyof Score)[] = MEMBERSHIP_COLUMNS): Promise<Score | null> {
  const member = await membership(request.params.id, request.account!.id, columns);
  if (member?.role === "owner") return member.score;
  if (member === null) notFound(reply);
  else reply.code(403).send({ code: "forbidden" });
  return null;
}

/**
 * What a new score starts with (docs/spec/commands.md, section 10): the parts chosen, each as its
 * preset with the tuning chosen and numbered by the name of its preset, then the bars, of the time
 * signature chosen, the first at the tempo chosen. Written by the server through the commands of
 * score-model, but for the tempo: the command that sets one comes with the bar properties (#22).
 */
export function startContent(doc: Y.Doc, { title, parts, timeSig, tempo, bars }: NewScore): void {
  createScore(doc, title);
  const each = eachPart(parts);
  const names = partNames(each.map(({ preset }) => preset));
  each.forEach(({ preset, tuning }, index) => {
    const { kind, tuning: standard, staves, program } = PART_PRESETS[preset];
    addPart(doc, { name: names[index] as string, kind, tuning: [...(tuning ?? standard)], staves: [...staves], program });
  });
  const [first] = insertBars(doc, { after: null, count: bars, timeSig });
  // Written even when it is 120, which an unwritten tempo reads as: the first bar says what was chosen.
  doc.transact(() => barsOf(doc).get(first as string)!.set("tempo", tempo));
}

/** The row of a score to make: its title and artist, and which of its Owner's folders it goes in (null: at the top). */
interface ScoreToMake {
  title: string;
  artist?: string | null;
  folderId: string | null;
}

/**
 * Make a score owned by the account, its content written by `write` as a participant; returns its
 * id. A `Refusal` (404), with nothing made, when the folder is none of the account's, or in the
 * trash (docs/spec/library.md, section 4).
 */
async function makeScore(collab: Collab, ownerId: string, { title, artist = null, folderId }: ScoreToMake, write: (doc: Y.Doc) => void): Promise<string> {
  const score = await Score.sequelize!.transaction(async (transaction) => {
    if (folderId !== null) {
      await lockFolders(ownerId, transaction);
      await liveFolder(folderId, ownerId, transaction);
    }
    const created = await Score.create({ title, artist, docState: Buffer.from(Y.encodeStateAsUpdate(new Y.Doc())), schemaVersion: SCHEMA_VERSION }, { transaction });
    await ScoreMember.create({ scoreId: created.id, accountId: ownerId, role: "owner", folderId }, { transaction });
    return created;
  });
  // Between the commit and the end of `change`, the row holds an empty document. Nobody can open
  // it meanwhile: its id is only answered below, and only its Owner is a member.
  try {
    await collab.change(score.id, write);
  } catch (error) {
    // Its folder went to the trash in between, and the score with it: as if a moment earlier.
    const trashed = (await membership(score.id, ownerId)) === null;
    // No empty score left behind for its Owner to find.
    await score.destroy();
    throw trashed ? new Refusal(404, "not_found") : error;
  }
  return score.id;
}

export function registerScores(app: FastifyInstance, { collab, tickets, limiter }: { collab: Collab; tickets: CollabTickets; limiter: RateLimiter }): void {
  app.post("/api/scores", async (request, reply) => {
    const body = createScoreRequest.safeParse(request.body);
    if (!body.success) return invalidRequest(reply, body.error);
    return unlessRefused(reply, async () => {
      const id = await makeScore(collab, request.account!.id, { title: body.data.title, folderId: body.data.folderId }, (doc) => startContent(doc, body.data));
      return reply.code(201).send(createdScore.parse({ id }));
    });
  });

  // A body past its limit is refused by Fastify before it is read (413). Within it, a score past
  // 5 MB of JSON or the limits on bars and parts, or one zod refuses, is a 400: nothing is made.
  app.post("/api/scores/import", { bodyLimit: IMPORT_BODY_LIMIT }, async (request, reply) => {
    // Read as a value of the document is (#78, #102): its own fields only, no deeper than the limit.
    const body = parsePlain(importScoreRequest, request.body);
    if (!body.success) return invalidRequest(reply, body.error);
    const score = writableCopy(body.data.score);
    if (score === undefined) return invalidFields(reply, [{ path: ["score"], code: "custom" }]);
    return unlessRefused(reply, async () => {
      const id = await makeScore(collab, request.account!.id, { title: score.title, artist: score.artist, folderId: body.data.folderId }, (doc) => jsonToDoc(score, doc));
      return reply.code(201).send(createdScore.parse({ id }));
    });
  });

  app.get("/api/scores", async (request) => {
    const members = await ScoreMember.findAll({
      where: { accountId: request.account!.id },
      include: [
        {
          model: Score,
          as: "score",
          where: { deletedAt: null },
          required: true,
          attributes: ["id", "title", "artist", "updatedAt"],
          // Its Owner: a score has exactly one.
          include: [{ model: ScoreMember, as: "members", where: { role: "owner" }, required: true, include: [{ model: Account, as: "account", required: true, attributes: ["id", "displayName"] }] }],
        },
        // None when it is in the trash: the score is shown at the top meanwhile (docs/spec/library.md, section 5).
        { model: Folder, as: "folder", where: { deletedAt: null }, required: false, attributes: ["id"] },
      ],
      order: [[{ model: Score, as: "score" }, "updatedAt", "DESC"]],
    });
    return scoreList.parse({
      scores: members.map((member) => {
        const score = member.get("score") as Score;
        const owner = (score.get("members") as ScoreMember[])[0]!.get("account") as Account;
        return {
          id: score.id,
          title: score.title,
          artist: score.artist,
          role: member.role,
          owner: { accountId: owner.id, displayName: owner.displayName },
          folderId: (member.get("folder") as Folder | null)?.id ?? null,
          updatedAt: score.updatedAt.toISOString(),
          openedAt: member.openedAt?.toISOString() ?? null,
          addedAt: member.addedAt.toISOString(),
        };
      }),
    });
  });

  app.get<{ Params: { id: string } }>("/api/scores/:id", async (request, reply) => {
    const member = await membership(request.params.id, request.account!.id);
    if (member === null) return notFound(reply);
    const owner = await ScoreMember.findOne({ where: { scoreId: member.score.id, role: "owner" }, include: [{ model: Account, as: "account", required: true }] });
    const account = owner?.get("account") as Account | undefined;
    if (account === undefined) throw new Error(`score ${member.score.id} has no owner`);
    return scoreDetails.parse({
      id: member.score.id,
      title: member.score.title,
      artist: member.score.artist,
      role: member.role,
      owner: { accountId: account.id, displayName: account.displayName },
    });
  });

  // Another title, without opening the score: written in the document as the server, a
  // participant, so that whoever has it open sees it. Who asks is checked before anything is
  // loaded, and again with the score's row locked as the title is written (`changeMembers`): what
  // is checked then holds until it is.
  app.patch<{ Params: { id: string } }>("/api/scores/:id", (request, reply) =>
    unlessRefused(reply, async () => {
      const { id } = request.params;
      const accountId = request.account!.id;
      const refuseViewer = (role: Role) => {
        if (role === "viewer") throw new Refusal(403, "forbidden");
      };
      const member = await membership(id, accountId);
      if (member === null) throw new Refusal(404, "not_found");
      refuseViewer(member.role);
      const body = renameScoreRequest.safeParse(request.body);
      if (!body.success) return invalidRequest(reply, body.error);
      try {
        await collab.change(
          member.score.id,
          (doc) => setTitle(doc, body.data.title),
          (write) =>
            changeMembers(id, { accountId, by: "member" }, async ({ me }) => {
              refuseViewer(me.role);
              await write();
            }),
        );
      } catch (error) {
        if (error instanceof ScoreReadOnly) throw new Refusal(409, "score_read_only");
        // Deleted since it was found above: no deleted score is loaded.
        if (!(error instanceof Refusal) && (await membership(id, accountId)) === null) throw new Refusal(404, "not_found");
        throw error;
      }
      return reply.code(204).send();
    }),
  );

  app.post<{ Params: { id: string } }>("/api/scores/:id/collab-ticket", async (request, reply) => {
    // Every attempt counts, whatever the score: a provider asks again at each reconnection.
    const attempt = await limiter.take(MEMBER_TICKET_BY_ACCOUNT, request.account!.id);
    if (!attempt.ok) return rateLimited(reply, attempt.retryAfterSeconds);
    const member = await membership(request.params.id, request.account!.id);
    if (member === null) return notFound(reply);
    const body = collabTicketRequest.safeParse(request.body);
    if (!body.success) return invalidRequest(reply, body.error);
    // When they last opened it, for the lists (docs/spec/library.md, sections 1 and 3): a page
    // that reconnects by itself opens nothing.
    if (body.data?.opening === true) await ScoreMember.update({ openedAt: NOW }, { where: { scoreId: member.score.id, accountId: request.account!.id } });
    const ticket = await tickets.issue({ kind: "member", scoreId: member.score.id, accountId: request.account!.id, sessionId: request.session!.id, role: member.role });
    return collabTicket.parse({ ticket, role: member.role });
  });
}
