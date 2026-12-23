import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { MemoryStore, createGate, type ActionCard, type Tools } from "../src/index.ts"
import { stores } from "./stores.ts"

const card = (tool: string, risk: ActionCard["risk"] = "send"): ActionCard => ({
  tool,
  title: `Run ${tool}`,
  risk,
  args: {},
})

async function ask(gate: ReturnType<typeof createGate>, c: ActionCard) {
  const out = await gate.turn("ana").call(c)
  if (out.status !== "waiting") throw new Error("expected a card")
  return out.id
}

for (const [name, makeStore] of stores) {
  describe(`what really happened (${name})`, () => {
    test("a result no store can keep is still done, not failed", async () => {
      let sent = 0
      const tools: Tools = {
        send: { risk: "send", run: async () => ({ count: ++sent, big: 1n, fn: () => 1 }) },
      }
      const store = makeStore()
      const gate = createGate({ store, tools })
      const id = await ask(gate, card("send"))
      assert.equal((await gate.approve(id, "ana")).status, "done")
      assert.equal((await store.get(id))?.status, "done")
      assert.equal(sent, 1)
    })

    test("a timeout says it may have run", async () => {
      const tools: Tools = {
        send: {
          risk: "send",
          run: async () => {
            throw new DOMException("The operation timed out", "TimeoutError")
          },
        },
      }
      const gate = createGate({ store: makeStore(), tools })
      const id = await ask(gate, card("send"))
      assert.deepEqual(await gate.approve(id, "ana"), {
        status: "failed",
        error: "The operation timed out",
        mayHaveRun: true,
      })
    })

    test("a reversible write that fails is failed, not refused", async () => {
      const tools: Tools = {
        add: {
          risk: "write",
          run: async () => {
            throw new Error("calendar is down")
          },
          undo: async () => {},
        },
      }
      const gate = createGate({ store: makeStore(), tools })
      const out = await gate.turn("ana").call(card("add", "write"))
      assert.equal(out.status, "failed")
      if (out.status !== "failed") return
      assert.equal(out.error, "calendar is down")
      assert.ok(out.id)
    })

    test("saying no to an expired card says expired", async () => {
      let clock = 0
      const tools: Tools = { send: { risk: "send", run: async () => null } }
      const store = makeStore()
      const gate = createGate({ store, tools, ttlMs: 10, now: () => clock })
      const id = await ask(gate, card("send"))
      clock = 11
      assert.deepEqual(await gate.deny(id, "ana"), { status: "expired" })
      assert.equal((await store.get(id))?.status, "expired")
    })

    test("names inherited from Object are not tools", async () => {
      const gate = createGate({ store: makeStore(), tools: {} })
      const out = await gate
        .turn("ana")
        .call({ ...card("constructor"), risk: undefined as unknown as "send" })
      assert.deepEqual(out, { status: "refused", message: "No tool named constructor." })
    })
  })
}

test("a store that fails to save the outcome doesn't turn a sent message into a failure", async () => {
  class Broken extends MemoryStore {
    override async finish(): Promise<void> {
      throw new Error("database is down")
    }
  }
  const lost: string[] = []
  let sent = 0
  const gate = createGate({
    store: new Broken(),
    tools: { send: { risk: "send", run: async () => ++sent } },
    onStoreError: (_error, id) => lost.push(id),
  })
  const id = await ask(gate, card("send"))
  assert.deepEqual(await gate.approve(id, "ana"), { status: "done", result: 1 })
  assert.deepEqual(await gate.approve(id, "ana"), { status: "already_decided" })
  assert.equal(sent, 1)
  assert.deepEqual(lost, [id])
})
