/** The most waiting cards one call returns. */
const WAITING_MAX = 200;
/** In memory, for tests and single-process use. */
export class MemoryStore {
    #rows = new Map();
    async create(action) {
        this.#rows.set(action.id, structuredClone(action));
    }
    async get(id) {
        const row = this.#rows.get(id);
        return row ? structuredClone(row) : null;
    }
    async waiting(owner, now) {
        const rows = [...this.#rows.values()].filter((row) => row.owner === owner && row.status === "pending" && row.expiresAt > now);
        return structuredClone(rows.reverse().sort((a, b) => b.createdAt - a.createdAt).slice(0, WAITING_MAX));
    }
    async claim(id, to, now, via) {
        const row = this.#rows.get(id);
        if (!row || row.status !== "pending")
            return false;
        if (to !== "expired" && row.expiresAt <= now)
            return false;
        row.status = to;
        if (via)
            row.via = via;
        return true;
    }
    async finish(id, status, result, ranAt) {
        const row = this.#rows.get(id);
        if (row)
            Object.assign(row, { status, result, ...(ranAt === undefined ? {} : { ranAt }) });
    }
    async markUndone(id) {
        const row = this.#rows.get(id);
        if (!row || row.status !== "done")
            return false;
        row.status = "undone";
        return true;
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
CREATE INDEX IF NOT EXISTS pending_actions_owner ON pending_actions (owner, status);`;
/** Run once on a table made by 0.1.0, before deploying this version. Only adds. */
export const PENDING_ACTIONS_UPGRADE_SQL = `ALTER TABLE pending_actions ADD COLUMN ran_at INTEGER;
ALTER TABLE pending_actions ADD COLUMN via TEXT;`;
/** Run once on a table made before `known` lists, before passing one to a turn. Only adds. */
export const PENDING_ACTIONS_KNOWN_SQL = `ALTER TABLE pending_actions ADD COLUMN unknown_targets TEXT;`;
function fromRow(row) {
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
    };
}
/** On D1 (or any SQLite with the same small API). The claim is one conditional UPDATE. */
export class SqlStore {
    db;
    constructor(db) {
        this.db = db;
    }
    async create(a) {
        // Named only when there's a mark, so a table without the column works until you use `known`.
        const marks = a.unknownTargets ? [JSON.stringify(a.unknownTargets)] : [];
        await this.db
            .prepare(`INSERT INTO pending_actions
         (id, owner, tool, title, detail, risk, args, args_hash, status, created_at, expires_at, ran_at, via${marks.length ? ", unknown_targets" : ""})
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${marks.length ? ", ?" : ""})`)
            .bind(a.id, a.owner, a.tool, a.title, a.detail ?? null, a.risk, JSON.stringify(a.args), a.argsHash, a.status, a.createdAt, a.expiresAt, a.ranAt ?? null, a.via ?? null, ...marks)
            .run();
    }
    async get(id) {
        const row = await this.db.prepare("SELECT * FROM pending_actions WHERE id = ?").bind(id).first();
        return row ? fromRow(row) : null;
    }
    async waiting(owner, now) {
        const { results } = await this.db
            .prepare(`SELECT * FROM pending_actions WHERE owner = ? AND status = 'pending' AND expires_at > ?
         ORDER BY created_at DESC, rowid DESC LIMIT ${WAITING_MAX}`)
            .bind(owner, now)
            .all();
        return results.map(fromRow);
    }
    async claim(id, to, now, via) {
        const alive = to === "expired" ? "" : " AND expires_at > ?";
        const values = to === "expired" ? [to, via ?? null, id] : [to, via ?? null, id, now];
        const out = await this.db
            .prepare(`UPDATE pending_actions SET status = ?, via = COALESCE(?, via) WHERE id = ? AND status = 'pending'${alive}`)
            .bind(...values)
            .run();
        return out.meta.changes === 1;
    }
    async finish(id, status, result, ranAt) {
        await this.db
            .prepare("UPDATE pending_actions SET status = ?, result = ?, ran_at = COALESCE(?, ran_at) WHERE id = ?")
            .bind(status, JSON.stringify(result ?? null), ranAt ?? null, id)
            .run();
    }
    async markUndone(id) {
        const out = await this.db
            .prepare("UPDATE pending_actions SET status = 'undone' WHERE id = ? AND status = 'done'")
            .bind(id)
            .run();
        return out.meta.changes === 1;
    }
}
