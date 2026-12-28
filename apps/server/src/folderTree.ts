// The folders of an account (docs/spec/library.md, section 4) as what changes them, or where a
// score is kept, goes through them: one change at a time, in folders that are the account's and
// not in the trash.
import { QueryTypes, type Transaction } from "sequelize";

import { Folder } from "./db/models";
import { isUuid } from "./http";
import { Refusal } from "./members";

/**
 * Hold the account's folders until the transaction ends: whatever changes one of them, or where
 * the account keeps a score, takes this first, before it locks the row of any score, and then
 * the rows of the scores in the order of their ids. So what one change reads (a folder is not in
 * the trash, nor inside the one being moved) is still so when it writes. Not a lock on the
 * account's row: handing a score over locks the score's row first, and an account's after it.
 */
export async function lockFolders(accountId: string, transaction: Transaction): Promise<void> {
  await Folder.sequelize!.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", { bind: [accountId], transaction });
}

/** The account's folder with this id, not in the trash; a `Refusal` (404) when there is none: someone else's is none too. */
export async function liveFolder(id: string, ownerId: string, transaction: Transaction): Promise<Folder> {
  const folder = isUuid(id) ? await Folder.findOne({ where: { id, ownerId, deletedAt: null }, transaction }) : null;
  if (folder === null) throw new Refusal(404, "not_found");
  return folder;
}

/** The ids of the folder and of those inside it, at any depth, that are not in the trash. None of these is inside one that is. */
export async function liveFoldersIn(id: string, transaction: Transaction): Promise<string[]> {
  const rows = await Folder.sequelize!.query<{ id: string }>(
    `WITH RECURSIVE inside AS (
       SELECT id FROM folders WHERE id = $1 AND deleted_at IS NULL
       UNION
       SELECT folders.id FROM folders JOIN inside ON folders.parent_id = inside.id WHERE folders.deleted_at IS NULL
     )
     SELECT id FROM inside`,
    { bind: [id], type: QueryTypes.SELECT, transaction },
  );
  return rows.map((row) => row.id);
}
