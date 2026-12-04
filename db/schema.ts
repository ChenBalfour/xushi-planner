import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const boards = sqliteTable("boards", {
  owner: text("owner").primaryKey(),
  revision: integer("revision").notNull(),
  items: text("items").notNull(),
});
