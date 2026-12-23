import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { canonicalJson, createGate, type ActionCard, type PendingAction, type Tools } from "../src/index.ts"
import { stores } from "./stores.ts"

function setup(makeStore: (typeof stores)[number][1]) {
  const ran: unknown[] = []
  const run = async (args: unknown) => (ran.push(args), "ok")
  const tools: Tools = {
    send: { risk: "send", run },
    forward: { risk: "send", run },
    note: { risk: "write", run, undo: async () => {} },
  }
  const store = makeStore()
  return { ran, store, gate: createGate({ store, tools }) }
}

const card = (extra: Partial<ActionCard> = {}): ActionCard => ({
  tool: "send",
  title: "Send a note to sam@example.com",
  detail: "See you Friday",
  risk: "send",
  args: { to: "sam@example.com" },
  ...extra,
})

async function ask(gate: ReturnType<typeof createGate>, c: ActionCard) {
  const out = await gate.turn("ana").call(c)
  if (out.status !== "waiting") throw new Error("expected a card")
  return out.id
}

for (const [name, makeStore] of stores) {
  describe(`bound to what was shown (${name})`, () => {
    for (const [what, edit] of [
      ["tool", { tool: "forward" }],
      ["title", { title: "Send a note to kim@example.com" }],
      ["detail", { detail: "Something else" }],
      ["args", { args: { to: "mallory@example.net" } }],
    ] as Array<[string, Partial<PendingAction>]>) {
      test(`a stored ${what} edited after the card was shown is refused`, async () => {
        const { gate, store, ran } = setup(makeStore)
        const id = await ask(gate, card())
        const row = (await store.get(id))!
        // Stand in for someone editing the row: the same store, a changed copy under a new id.
        await store.create({ ...row, ...edit, id: "edited" })
        assert.deepEqual(await gate.approve("edited", "ana"), { status: "changed" })
        assert.equal(ran.length, 0)
      })
    }

    test("changing the arguments object after asking changes nothing", async () => {
      const { gate, ran } = setup(makeStore)
      const args = { to: ["sam@example.com"] }
      const asking = gate.turn("ana").call(card({ args }))
      args.to.push("mallory@example.net")
      const out = await asking
      if (out.status !== "waiting") throw new Error("expected a card")
      await gate.approve(out.id, "ana")
      assert.deepEqual(ran, [{ to: ["sam@example.com"] }])
    })

    test("the tool gets the same JSON form whether it asked first or ran at once", async () => {
      const { gate, ran } = setup(makeStore)
      const args = { at: new Date("2027-01-02T03:04:05Z"), skip: undefined }
      await gate.turn("ana").call(card({ tool: "note", risk: "write", args }))
      assert.deepEqual(ran, [{ at: "2027-01-02T03:04:05.000Z" }])
    })

    test("a card shows nothing reordered or hidden", async () => {
      const { gate, store } = setup(makeStore)
      const id = await ask(gate, card({ title: "Send\ninvoice\u202Efdp.exe", detail: "a\u200Bb\nc" }))
      const row = await store.get(id)
      assert.equal(row?.title, "Send invoicefdp.exe")
      assert.equal(row?.detail, "ab\nc")
    })
  })
}

test("an argument named __proto__ is hashed like any other", () => {
  assert.notEqual(canonicalJson(JSON.parse('{"__proto__":{"a":1}}')), canonicalJson({}))
})

test("values with toJSON hash by what they say", () => {
  const url = (path: string) => ({ url: new URL(`https://example.com/${path}`) })
  assert.notEqual(canonicalJson(url("a")), canonicalJson(url("b")))
})
