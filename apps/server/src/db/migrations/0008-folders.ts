// The library (docs/spec/library.md): the folders of each account, where each member keeps a
// score and when they last opened it, what went to the trash with which folder, and the start of
// each score for its thumbnail.
import { DataTypes, type QueryInterface } from "sequelize";

type Step = { context: QueryInterface };

export async function up({ context: queryInterface }: Step): Promise<void> {
  await queryInterface.sequelize.transaction(async (transaction) => {
    /** A column that names a folder, and stands empty once the folder is deleted for good. */
    const folderColumn = { type: DataTypes.UUID, allowNull: true, references: { model: "folders", key: "id" }, onDelete: "SET NULL" };
    /** An index of the rows that name a folder: for finding them, and for the foreign key as a folder is deleted. */
    const indexFolder = (table: string, column: string) =>
      queryInterface.sequelize.query(`CREATE INDEX ${table}_${column}_idx ON ${table} (${column}) WHERE ${column} IS NOT NULL`, { transaction });
    /** Only what is deleted went to the trash with a folder. */
    const checkDeletedWith = (table: string) =>
      queryInterface.sequelize.query(`ALTER TABLE ${table} ADD CONSTRAINT ${table}_deleted_with_check CHECK (deleted_with IS NULL OR deleted_at IS NOT NULL)`, { transaction });

    await queryInterface.createTable(
      "folders",
      {
        id: { type: DataTypes.UUID, primaryKey: true, defaultValue: queryInterface.sequelize.fn("gen_random_uuid") },
        // Only this account sees it; it goes with the account.
        owner_id: {
          type: DataTypes.UUID,
          allowNull: false,
          references: { model: "accounts", key: "id" },
          onDelete: "CASCADE",
        },
        // The folder it is in, of the same account; null at the top.
        parent_id: folderColumn,
        name: { type: DataTypes.STRING(100), allowNull: false },
        created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: queryInterface.sequelize.fn("now") },
        updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: queryInterface.sequelize.fn("now") },
        deleted_at: { type: DataTypes.DATE, allowNull: true },
        // The folder it went to the trash with; null when it was deleted by itself.
        deleted_with: folderColumn,
      },
      { transaction },
    );
    await queryInterface.sequelize.query("ALTER TABLE folders ADD CONSTRAINT folders_parent_id_check CHECK (parent_id <> id)", { transaction });
    await checkDeletedWith("folders");
    // "My folders", and how many an account has.
    await queryInterface.addIndex("folders", ["owner_id"], { name: "folders_owner_id_idx", transaction });
    await indexFolder("folders", "parent_id");
    await indexFolder("folders", "deleted_with");

    // Where this member keeps the score, in a folder of their own; null at the top.
    await queryInterface.addColumn("score_members", "folder_id", folderColumn, { transaction });
    await indexFolder("score_members", "folder_id");
    // When this member last opened the score; null when they never have.
    await queryInterface.addColumn("score_members", "opened_at", { type: DataTypes.DATE, allowNull: true }, { transaction });

    // The folder of its Owner it went to the trash with; null when it was deleted by itself.
    await queryInterface.addColumn("scores", "deleted_with", folderColumn, { transaction });
    await checkDeletedWith("scores");
    await indexFolder("scores", "deleted_with");
    // The start of the score as a `ScoreJSON`, written with each store; null until the first after this migration.
    await queryInterface.addColumn("scores", "preview", { type: DataTypes.JSONB, allowNull: true }, { transaction });
  });
}

export async function down({ context: queryInterface }: Step): Promise<void> {
  await queryInterface.sequelize.transaction(async (transaction) => {
    // Their indexes, foreign keys and checks go with the columns.
    for (const [table, column] of [
      ["scores", "preview"],
      ["scores", "deleted_with"],
      ["score_members", "opened_at"],
      ["score_members", "folder_id"],
    ] as const) {
      await queryInterface.removeColumn(table, column, { transaction });
    }
    await queryInterface.dropTable("folders", { transaction });
  });
}
