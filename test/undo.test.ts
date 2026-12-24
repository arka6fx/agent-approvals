import assert from "node:assert/strict"
import { describe, test } from "node:test"

import {
  PENDING_ACTIONS_SQL,
  PENDING_ACTIONS_UPGRADE_SQL,
  SqlStore,
  createGate,
  type Tools,
} from "../src/index.ts"
import { sqliteD1 } from "./sqlite-d1.ts"
import { stores } from "./stores.ts"

const HOUR = 3_600_000
const EVENT = { tool: "add", title: "Add lunch", risk: "write" as const, args: { at: "13:00" } }

function setup(makeStore: (typeof stores)[number][1]) {
  let clock = 0
  let undone = 0
  let fail = false
  const tools: Tools = {
    add: {
      risk: "write",
      run: async () => ({ id: "e1" }),
      undo: async () => {
        if (fail) throw new Error("try later")
        undone++
      },
    },
  }
  const gate = createGate({ store: makeStore(), tools, now: () => clock })
  return {
    gate,
    at: (ms: number) => (clock = ms),
    failing: (value: boolean) => (fail = value),
    undone: () => undone,
  }
}

async function approvedLate(s: ReturnType<typeof setup>) {
  const turn = s.gate.turn("ana")
  turn.markOutside()
  const out = await turn.call(EVENT)
  if (out.status !== "waiting") throw new Error("expected a card")
  s.at(23 * HOUR)
  const yes = await s.gate.approve(out.id, "ana")
  assert.deepEqual(yes, { status: "done", result: { id: "e1" }, undoUntil: 47 * HOUR })
  return out.id
}

for (const [name, makeStore] of stores) {
  describe(`undo window (${name})`, () => {
    test("starts when the action ran, not when the card was made", async () => {
      const s = setup(makeStore)
      const id = await approvedLate(s)
      s.at(46 * HOUR)
      assert.deepEqual(await s.gate.undo(id, "ana"), { ok: true })
    })

    test("closes undoMs after the run", async () => {
      const s = setup(makeStore)
      const id = await approvedLate(s)
      s.at(48 * HOUR)
      assert.deepEqual(await s.gate.undo(id, "ana"), { ok: false, reason: "too_late" })
    })

    test("a failed undo can be tried again, in the same window", async () => {
      const s = setup(makeStore)
      const id = await approvedLate(s)
      s.failing(true)
      assert.deepEqual(await s.gate.undo(id, "ana"), { ok: false, reason: "try later" })
      s.failing(false)
      s.at(46 * HOUR)
      assert.deepEqual(await s.gate.undo(id, "ana"), { ok: true })
      assert.equal(s.undone(), 1)
    })

    test("two taps on Undo take it back once", async () => {
      const s = setup(makeStore)
      const id = await approvedLate(s)
      await Promise.all([s.gate.undo(id, "ana"), s.gate.undo(id, "ana")])
      assert.equal(s.undone(), 1)
    })
  })
}

// The table as 0.1.0 made it.
const OLD_SQL = PENDING_ACTIONS_SQL.replace(/,\s*ran_at INTEGER,\s*via TEXT,\s*unknown_targets TEXT/, "")

test("the upgrade statement brings a 0.1.0 table up to date", async () => {
  const s = setup(() => new SqlStore(sqliteD1(`${OLD_SQL}\n${PENDING_ACTIONS_UPGRADE_SQL}`)))
  assert.equal((await s.gate.turn("ana").call(EVENT)).status, "done")
})

test("a table that wasn't upgraded fails before anything runs", async () => {
  assert.doesNotMatch(OLD_SQL, /ran_at/)
  let ran = 0
  const gate = createGate({
    store: new SqlStore(sqliteD1(OLD_SQL)),
    tools: { add: { risk: "write", run: async () => ++ran, undo: async () => {} } },
  })
  await assert.rejects(gate.turn("ana").call(EVENT), /ran_at/)
  assert.equal(ran, 0)
})
