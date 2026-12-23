import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { createGate, type Tools } from "../src/index.ts"
import { stores } from "./stores.ts"

const tools: Tools = { send: { risk: "send", run: async () => "ok" } }
const card = (to: string) => ({
  tool: "send",
  title: `Send to ${to}`,
  risk: "send" as const,
  args: { to },
})

for (const [name, makeStore] of stores) {
  describe(`waiting cards (${name})`, () => {
    function setup() {
      let clock = 0
      const gate = createGate({ store: makeStore(), tools, ttlMs: 100, now: () => clock })
      return { gate, tick: (ms: number) => (clock += ms) }
    }

    test("asking again for the same thing gives the card already waiting", async () => {
      const { gate } = setup()
      const first = await gate.turn("ana").call(card("sam@example.com"))
      const again = await gate.turn("ana").call(card("sam@example.com"))
      assert.ok(first.status === "waiting" && again.status === "waiting")
      assert.equal(again.id, first.id)
      assert.equal(again.repeated, true)
      assert.equal((await gate.waiting("ana")).length, 1)
    })

    test("something different, or someone else's, is its own card", async () => {
      const { gate } = setup()
      await gate.turn("ana").call(card("sam@example.com"))
      await gate.turn("ana").call(card("kim@example.com"))
      await gate.turn("bo").call(card("sam@example.com"))
      assert.equal((await gate.waiting("ana")).length, 2)
      assert.equal((await gate.waiting("bo")).length, 1)
    })

    test("once answered or expired, asking makes a new card", async () => {
      const { gate, tick } = setup()
      const first = await gate.turn("ana").call(card("sam@example.com"))
      if (first.status !== "waiting") throw new Error("expected a card")
      await gate.deny(first.id, "ana")
      const second = await gate.turn("ana").call(card("sam@example.com"))
      assert.ok(second.status === "waiting" && second.id !== first.id)
      tick(101)
      assert.deepEqual(await gate.waiting("ana"), [])
      const third = await gate.turn("ana").call(card("sam@example.com"))
      assert.ok(third.status === "waiting" && third.id !== second.id && !third.repeated)
    })

    test("newest first", async () => {
      const { gate, tick } = setup()
      await gate.turn("ana").call(card("a@example.com"))
      tick(1)
      await gate.turn("ana").call(card("b@example.com"))
      assert.deepEqual(
        (await gate.waiting("ana")).map((one) => one.args.to),
        ["b@example.com", "a@example.com"],
      )
    })
  })
}
