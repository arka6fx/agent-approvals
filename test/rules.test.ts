import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { createGate, type ActionCard, type Risk, type Rule, type Tools, type TurnOptions } from "../src/index.ts"
import { stores } from "./stores.ts"

const guests = (args: { guests?: string[] }) => args.guests ?? []
const run = async () => "ok"
const tools: Tools = {
  email: { risk: "send", run, targets: (args: { to: string[] }) => args.to },
  shout: { risk: "send", run }, // a send that doesn't say who it reaches
  event: { risk: "write", run, targets: guests, undo: async () => {} },
  rename: { risk: "write", run },
  trash: { risk: "delete", run },
  pay: { risk: "pay", run },
  broken: {
    risk: "write",
    run,
    targets: () => {
      throw new Error("bad arguments")
    },
  },
}

const card = (tool: string, args: Record<string, unknown> = {}): ActionCard => ({
  tool,
  title: tool,
  risk: tools[tool]!.risk as Risk,
  args,
})
const SAM = "sam@example.com"
const KIM = "kim@example.com"

for (const [name, makeStore] of stores) {
  describe(`levels and rules (${name})`, () => {
    async function call(c: ActionCard, settings: TurnOptions = {}, outside = false) {
      const store = makeStore()
      const turn = createGate({ store, tools }).turn("ana", settings)
      if (outside) turn.markOutside()
      const out = await turn.call(c)
      if (out.status === "refused") throw new Error(out.message)
      return { status: out.status, via: (await store.get(out.id))?.via }
    }
    const waits = { status: "waiting", via: undefined }
    const ran = (via: string) => ({ status: "done", via })
    const rules = (...list: Rule[]) => ({ rules: list })

    test("a send runs only on a rule naming everyone it reaches", async () => {
      const send = card("email", { to: [SAM, KIM] })
      assert.deepEqual(await call(send), waits)
      assert.deepEqual(await call(send, { level: "writes" }), waits)
      assert.deepEqual(await call(send, rules({ tool: "email" })), waits)
      assert.deepEqual(await call(send, rules({ tool: "email", to: [SAM] })), waits)
      assert.deepEqual(await call(send, rules({ tool: "event", to: [SAM, KIM] })), waits)
      assert.deepEqual(await call(send, rules({ tool: "email", to: [SAM, KIM] })), ran("rule"))
    })

    test("after outside content a rule naming the person asks, unless it opts in", async () => {
      const send = card("email", { to: [SAM] })
      const rule = { tool: "email", to: [SAM] }
      assert.deepEqual(await call(send, rules(rule), true), waits)
      assert.deepEqual(await call(send, rules({ ...rule, afterOutside: false }), true), waits)
      assert.deepEqual(await call(send, rules({ ...rule, afterOutside: true }), true), ran("rule"))
      // one opted-in rule is enough, whatever the order
      assert.deepEqual(await call(send, rules(rule, { ...rule, afterOutside: true }), true), ran("rule"))
    })

    test("opting in still needs every recipient, and a write that stays with them still asks", async () => {
      const send = card("email", { to: [SAM, KIM] })
      const opted = { tool: "email", to: [SAM], afterOutside: true }
      assert.deepEqual(await call(send, rules(opted), true), waits)
      const own = rules({ tool: "rename", afterOutside: true })
      assert.deepEqual(await call(card("rename"), own, true), waits)
    })

    test("a send with no known recipients always asks", async () => {
      assert.deepEqual(await call(card("shout"), rules({ tool: "shout" })), waits)
      assert.deepEqual(await call(card("email", { to: [] }), rules({ tool: "email" })), waits)
    })

    test("a write that reaches people asks like a send", async () => {
      assert.deepEqual(await call(card("event")), ran("reversible"))
      assert.deepEqual(await call(card("event", { guests: [KIM] })), waits)
      assert.deepEqual(await call(card("event", { guests: [KIM] }), { level: "writes" }), waits)
    })

    test("each level", async () => {
      assert.deepEqual(await call(card("event"), { level: "ask" }), waits)
      assert.deepEqual(await call(card("rename")), waits)
      assert.deepEqual(await call(card("rename"), { level: "writes" }), ran("level"))
      assert.deepEqual(await call(card("rename"), rules({ tool: "rename" })), ran("rule"))
      assert.deepEqual(await call(card("rename"), { level: "writes" }, true), waits)
      assert.deepEqual(await call(card("rename"), rules({ tool: "rename" }), true), waits)
    })

    test("deletes and payments ask whatever is set", async () => {
      for (const tool of ["trash", "pay"]) {
        const settings: TurnOptions = { level: "writes", rules: [{ tool, to: [SAM] }] }
        assert.deepEqual(await call(card(tool), settings), waits)
      }
    })

    test("when who it reaches can't be worked out, it asks", async () => {
      assert.deepEqual(await call(card("broken"), { level: "writes" }), waits)
    })

    test("a yes is recorded as one", async () => {
      const store = makeStore()
      const gate = createGate({ store, tools })
      const out = await gate.turn("ana").call(card("trash"))
      if (out.status !== "waiting") throw new Error("expected a card")
      await gate.approve(out.id, "ana")
      assert.equal((await store.get(out.id))?.via, "yes")
    })
  })
}
