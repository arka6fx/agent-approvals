import { MemoryStore, PENDING_ACTIONS_SQL, SqlStore, type PendingStore } from "../src/index.ts"
import { sqliteD1 } from "./sqlite-d1.ts"

/** Every store that ships: each behaviour test runs against all of them. */
export const stores: Array<[string, () => PendingStore]> = [
  ["MemoryStore", () => new MemoryStore()],
  ["SqlStore (SQLite)", () => new SqlStore(sqliteD1(PENDING_ACTIONS_SQL))],
]
