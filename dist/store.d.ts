import type { PendingAction, Via } from "./types.ts";
/**
 * Where pending actions live. `claim` must be atomic: it moves an action out of
 * "pending" only once, so a double tap (or two devices) can't run it twice.
 */
export interface PendingStore {
    create(action: PendingAction): Promise<void>;
    get(id: string): Promise<PendingAction | null>;
    /**
     * Move a pending, unexpired action to `to`. False when it wasn't pending any more.
     * `via` is kept with it when given.
     */
    claim(id: string, to: "approved" | "denied" | "expired", now: number, via?: Via): Promise<boolean>;
    /** Keep how a run went. Without `ranAt`, keep the one already saved. */
    finish(id: string, status: "done" | "failed", result: unknown, ranAt?: number): Promise<void>;
    /**
     * One person's cards still waiting for a yes, newest first. Optional for your own store:
     * without it, `gate.waiting` throws and an identical ask makes a second card.
     */
    waiting?(owner: string, now: number): Promise<PendingAction[]>;
    /** Move a done action to "undone", once. False when it wasn't "done". */
    markUndone(id: string): Promise<boolean>;
}
/** In memory, for tests and single-process use. */
export declare class MemoryStore implements PendingStore {
    #private;
    create(action: PendingAction): Promise<void>;
    get(id: string): Promise<PendingAction | null>;
    waiting(owner: string, now: number): Promise<PendingAction[]>;
    claim(id: string, to: "approved" | "denied" | "expired", now: number, via?: Via): Promise<boolean>;
    finish(id: string, status: "done" | "failed", result: unknown, ranAt?: number): Promise<void>;
    markUndone(id: string): Promise<boolean>;
}
/** The part of Cloudflare D1's API this store uses (also met by small SQLite adapters). */
export interface D1Like {
    prepare(sql: string): {
        bind(...values: unknown[]): {
            run(): Promise<{
                meta: {
                    changes: number;
                };
            }>;
            first<T = Record<string, unknown>>(): Promise<T | null>;
            all<T = Record<string, unknown>>(): Promise<{
                results: T[];
            }>;
        };
    };
}
/** The table SqlStore expects. Run it once as a migration. */
export declare const PENDING_ACTIONS_SQL = "CREATE TABLE IF NOT EXISTS pending_actions (\n  id TEXT PRIMARY KEY,\n  owner TEXT NOT NULL,\n  tool TEXT NOT NULL,\n  title TEXT NOT NULL,\n  detail TEXT,\n  risk TEXT NOT NULL,\n  args TEXT NOT NULL,\n  args_hash TEXT NOT NULL,\n  status TEXT NOT NULL DEFAULT 'pending',\n  result TEXT,\n  created_at INTEGER NOT NULL,\n  expires_at INTEGER NOT NULL,\n  ran_at INTEGER,\n  via TEXT,\n  unknown_targets TEXT\n);\nCREATE INDEX IF NOT EXISTS pending_actions_owner ON pending_actions (owner, status);";
/** Run once on a table made by 0.1.0, before deploying this version. Only adds. */
export declare const PENDING_ACTIONS_UPGRADE_SQL = "ALTER TABLE pending_actions ADD COLUMN ran_at INTEGER;\nALTER TABLE pending_actions ADD COLUMN via TEXT;";
/** Run once on a table made before `known` lists, before passing one to a turn. Only adds. */
export declare const PENDING_ACTIONS_KNOWN_SQL = "ALTER TABLE pending_actions ADD COLUMN unknown_targets TEXT;";
/** On D1 (or any SQLite with the same small API). The claim is one conditional UPDATE. */
export declare class SqlStore implements PendingStore {
    private db;
    constructor(db: D1Like);
    create(a: PendingAction): Promise<void>;
    get(id: string): Promise<PendingAction | null>;
    waiting(owner: string, now: number): Promise<PendingAction[]>;
    claim(id: string, to: "approved" | "denied" | "expired", now: number, via?: Via): Promise<boolean>;
    finish(id: string, status: "done" | "failed", result: unknown, ranAt?: number): Promise<void>;
    markUndone(id: string): Promise<boolean>;
}
