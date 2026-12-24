import type { PendingAction, PendingStatus, Via } from "./types.ts"

/**
 * Where pending actions live. `claim` must be atomic: it moves an action out of
 * "pending" only once, so a double tap (or two devices) can't run it twice.
 */
export interface PendingStore {
  create(action: PendingAction): Promise<void>
  get(id: string): Promise<PendingAction | null>
  /**
   * Move a pending, unexpired action to `to`. False when it wasn't pending any more.
   * `via` is kept with it when given.
   */
  claim(id: string, to: "approved" | "denied" | "expired", now: number, via?: Via): Promise<boolean>
  /** Keep how a run went. Without `ranAt`, keep the one already saved. */
  finish(id: string, status: "done" | "failed", result: unknown, ranAt?: number): Promise<void>
  /**
   * One person's cards still waiting for a yes, newest first. Optional for your own store:
   * without it, `gate.waiting` throws and an identical ask makes a second card.
   */
  waiting?(owner: string, now: number): Promise<PendingAction[]>
  /** Move a done action to "undone", once. False when it wasn't "done". */
  markUndone(id: string): Promise<boolean>
}

/** The most waiting cards one call returns. */
const WAITING_MAX = 200

/** In memory, for tests and single-process use. */
export class MemoryStore implements PendingStore {
  #rows = new Map<string, PendingAction>()

  async create(action: PendingAction) {
    this.#rows.set(action.id, structuredClone(action))
  }

  async get(id: string) {
    const row = this.#rows.get(id)
    return row ? structuredClone(row) : null
  }

  async waiting(owner: string, now: number) {
    const rows = [...this.#rows.values()].filter(
      (row) => row.owner === owner && row.status === "pending" && row.expiresAt > now,
    )
    return structuredClone(rows.reverse().sort((a, b) => b.createdAt - a.createdAt).slice(0, WAITING_MAX))
  }

  async claim(id: string, to: "approved" | "denied" | "expired", now: number, via?: Via) {
    const row = this.#rows.get(id)
    if (!row || row.status !== "pending") return false
    if (to !== "expired" && row.expiresAt <= now) return false
    row.status = to
    if (via) row.via = via
    return true
  }

  async finish(id: string, status: "done" | "failed", result: unknown, ranAt?: number) {
    const row = this.#rows.get(id)
    if (row) Object.assign(row, { status, result, ...(ranAt === undefined ? {} : { ranAt }) })
  }

  async markUndone(id: string) {
    const row = this.#rows.get(id)
    if (!row || row.status !== "done") return false
    row.status = "undone"
    return true
  }
}

/** The part of Cloudflare D1's API this store uses (also met by small SQLite adapters). */
export interface D1Like {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      run(): Promise<{ meta: { changes: number } }>
      first<T = Record<string, unknown>>(): Promise<T | null>
      all<T = Record<string, unknown>>(): Promise<{ results: T[] }>
    }
  }
}

/** The table SqlStore expects. Run it once as a migration. */
export const PENDING_ACTIONS_SQL = `CREATE TABLE IF NOT EXISTS pending_actions (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  tool TEXT NOT NULL,
  title TEXT NOT NULL,
  detail TEXT,
  risk TEXT NOT NULL,
  args TEXT NOT NULL,
  args_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  result TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  ran_at INTEGER,
  via TEXT,
  unknown_targets TEXT
);
CREATE INDEX IF NOT EXISTS pending_actions_owner ON pending_actions (owner, status);`

/** Run once on a table made by 0.1.0, before deploying this version. Only adds. */
export const PENDING_ACTIONS_UPGRADE_SQL = `ALTER TABLE pending_actions ADD COLUMN ran_at INTEGER;
ALTER TABLE pending_actions ADD COLUMN via TEXT;`

/** Run once on a table made before `known` lists, before passing one to a turn. Only adds. */
export const PENDING_ACTIONS_KNOWN_SQL = `ALTER TABLE pending_actions ADD COLUMN unknown_targets TEXT;`

type Row = {
  id: string
  owner: string
  tool: string
  title: string
  detail: string | null
  risk: PendingAction["risk"]
  args: string
  args_hash: string
  status: PendingStatus
  result: string | null
  created_at: number
  expires_at: number
  ran_at: number | null
  via: Via | null
  unknown_targets?: string | null
}

function fromRow(row: Row): PendingAction {
  return {
    id: row.id,
    owner: row.owner,
    tool: row.tool,
    title: row.title,
    ...(row.detail == null ? {} : { detail: row.detail }),
    risk: row.risk,
    args: JSON.parse(row.args),
    argsHash: row.args_hash,
    status: row.status,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    ...(row.ran_at == null ? {} : { ranAt: row.ran_at }),
    ...(row.via == null ? {} : { via: row.via }),
    ...(row.unknown_targets == null ? {} : { unknownTargets: JSON.parse(row.unknown_targets) }),
    ...(row.result == null ? {} : { result: JSON.parse(row.result) }),
  }
}

/** On D1 (or any SQLite with the same small API). The claim is one conditional UPDATE. */
export class SqlStore implements PendingStore {
  private db: D1Like

  constructor(db: D1Like) {
    this.db = db
  }

  async create(a: PendingAction) {
    // Named only when there's a mark, so a table without the column works until you use `known`.
    const marks = a.unknownTargets ? [JSON.stringify(a.unknownTargets)] : []
    await this.db
      .prepare(
        `INSERT INTO pending_actions
         (id, owner, tool, title, detail, risk, args, args_hash, status, created_at, expires_at, ran_at, via${marks.length ? ", unknown_targets" : ""})
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${marks.length ? ", ?" : ""})`,
      )
      .bind(
        a.id,
        a.owner,
        a.tool,
        a.title,
        a.detail ?? null,
        a.risk,
        JSON.stringify(a.args),
        a.argsHash,
        a.status,
        a.createdAt,
        a.expiresAt,
        a.ranAt ?? null,
        a.via ?? null,
        ...marks,
      )
      .run()
  }

  async get(id: string) {
    const row = await this.db.prepare("SELECT * FROM pending_actions WHERE id = ?").bind(id).first<Row>()
    return row ? fromRow(row) : null
  }

  async waiting(owner: string, now: number) {
    const { results } = await this.db
      .prepare(
        `SELECT * FROM pending_actions WHERE owner = ? AND status = 'pending' AND expires_at > ?
         ORDER BY created_at DESC, rowid DESC LIMIT ${WAITING_MAX}`,
      )
      .bind(owner, now)
      .all<Row>()
    return results.map(fromRow)
  }

  async claim(id: string, to: "approved" | "denied" | "expired", now: number, via?: Via) {
    const alive = to === "expired" ? "" : " AND expires_at > ?"
    const values: unknown[] = to === "expired" ? [to, via ?? null, id] : [to, via ?? null, id, now]
    const out = await this.db
      .prepare(`UPDATE pending_actions SET status = ?, via = COALESCE(?, via) WHERE id = ? AND status = 'pending'${alive}`)
      .bind(...values)
      .run()
    return out.meta.changes === 1
  }

  async finish(id: string, status: "done" | "failed", result: unknown, ranAt?: number) {
    await this.db
      .prepare("UPDATE pending_actions SET status = ?, result = ?, ran_at = COALESCE(?, ran_at) WHERE id = ?")
      .bind(status, JSON.stringify(result ?? null), ranAt ?? null, id)
      .run()
  }

  async markUndone(id: string) {
    const out = await this.db
      .prepare("UPDATE pending_actions SET status = 'undone' WHERE id = ? AND status = 'done'")
      .bind(id)
      .run()
    return out.meta.changes === 1
  }
}
