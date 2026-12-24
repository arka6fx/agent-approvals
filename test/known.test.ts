import assert from "node:assert/strict"
import { describe, test } from "node:test"

import {
  PENDING_ACTIONS_KNOWN_SQL,
  PENDING_ACTIONS_SQL,
  SqlStore,
  createGate,
  type ActionCard,
  type Tools,
  type TurnOptions,
} from "../src/index.ts"
import { sqliteD1 } from "./sqlite-d1.ts"
import { stores } from "./stores.ts"

const SAM = "sam@example.com"
const KIM = "kim@example.com"
const LOOKALIKE = "s\u0430m@example.com" // Cyrillic a
const run = async () => "ok"
const tools: Tools = {
  email: { risk: "send", run, targets: (args: { to: string[] }) => args.to },
  shout: { risk: "send", run },
  event: { risk: "write", run, targets: (args: { to: string[] }) => args.to, undo: async () => {} },
  broken: {
    risk: "send",
    run,
    targets: () => {
      throw new Error("bad arguments")
    },
  },
}
const email = (...to: string[]): ActionCard => ({ tool: "email", title: "Send", risk: "send", args: { to } })

for (const [name, makeStore] of stores) {
  describe(`known recipients (${name})`, () => {
    async function ask(card: ActionCard, settings: TurnOptions) {
      const store = makeStore()
      const gate = createGate({ store, tools })
      const out = await gate.turn("ana", settings).call(card)
      if (out.status === "refused") throw new Error(out.message)
      return { gate, out, saved: (await store.get(out.id))! }
    }

    test("a known recipient gives no mark", async () => {
      const { saved } = await ask(email(SAM, KIM), { known: [SAM, KIM] })
      assert.equal("unknownTargets" in saved, false)
    })

    test("unknown and look-alike addresses are listed on the card", async () => {
      const typo = "sarn@example.com"
      const { gate, saved } = await ask(email(SAM, typo, LOOKALIKE, "Sam@example.com", typo), { known: [SAM] })
      const listed = [typo, LOOKALIKE, "Sam@example.com"]
      assert.deepEqual(saved.unknownTargets, listed)
      assert.deepEqual((await gate.waiting("ana"))[0]!.unknownTargets, listed)
    })

    test("invisible characters in a marked address are spelled out", async () => {
      const { saved } = await ask(email("sam\u200B@example.com\u202E"), { known: [SAM] })
      assert.deepEqual(saved.unknownTargets, ["sam<U+200B>@example.com<U+202E>"])
    })

    test("with no list supplied, cards are as they were", async () => {
      const { saved } = await ask(email(KIM), {})
      assert.equal("unknownTargets" in saved, false)
    })

    test("an empty list marks everyone", async () => {
      assert.deepEqual((await ask(email(SAM), { known: [] })).saved.unknownTargets, [SAM])
    })

    test("a marked card still needs the same yes", async () => {
      for (const settings of [{ known: [SAM] }, { known: [SAM], level: "writes" as const }]) {
        const { gate, out, saved } = await ask(email(KIM), settings)
        assert.equal(out.status, "waiting")
        assert.equal(saved.status, "pending")
        assert.equal((await gate.approve(saved.id, "ana")).status, "done")
      }
    })

    test("being known never approves anything", async () => {
      for (const tool of ["email", "event"]) {
        const risk = tools[tool]!.risk as "send" | "write"
        const card = { tool, title: tool, risk, args: { to: [SAM] } }
        assert.equal((await ask(card, { known: [SAM], level: "writes" })).out.status, "waiting")
      }
    })

    test("a rule still decides what runs, marked or not", async () => {
      const rules = [{ tool: "email", to: [KIM] }]
      const { out, saved } = await ask(email(KIM), { known: [SAM], rules })
      assert.equal(out.status, "done")
      assert.equal(saved.via, "rule")
      assert.deepEqual(saved.unknownTargets, [KIM])
    })

    test("the card the model asks for can't add to the list or set the mark", async () => {
      const card = { ...email(KIM), known: [KIM], unknownTargets: [], args: { to: [KIM], known: [KIM] } }
      assert.deepEqual((await ask(card, { known: [SAM] })).saved.unknownTargets, [KIM])
      const forged = { ...email(SAM), unknownTargets: ["x@example.com"] }
      assert.equal("unknownTargets" in (await ask(forged, {})).saved, false)
    })

    test("a send that was asked for doesn't become known, and the turn keeps its own list", async () => {
      const known = [SAM]
      const gate = createGate({ store: makeStore(), tools })
      const turn = gate.turn("ana", { known })
      const first = await turn.call(email(KIM))
      if (first.status !== "waiting") throw new Error("expected a card")
      await gate.approve(first.id, "ana")
      known.push(KIM)
      await turn.call(email(KIM))
      assert.deepEqual((await gate.waiting("ana"))[0]!.unknownTargets, [KIM])
    })

    test("a changed list doesn't make a second card for the same ask", async () => {
      const gate = createGate({ store: makeStore(), tools })
      const first = await gate.turn("ana", { known: [SAM] }).call(email(KIM))
      for (const settings of [{ known: [KIM] }, { known: [SAM] }, {}]) {
        const again = await gate.turn("ana", settings).call(email(KIM))
        assert.ok(first.status === "waiting" && again.status === "waiting")
        assert.equal(again.id, first.id)
      }
      assert.equal((await gate.waiting("ana")).length, 1)
    })

    test("a tool that can't say who it reaches gets no mark, and asks", async () => {
      for (const tool of ["shout", "broken"]) {
        const card = { tool, title: tool, risk: "send" as const, args: {} }
        const { out, saved } = await ask(card, { known: [] })
        assert.equal(out.status, "waiting")
        assert.equal("unknownTargets" in saved, false)
      }
    })

    test("a mark that was removed from the stored card isn't run", async () => {
      const store = makeStore()
      const get = store.get.bind(store)
      const gate = createGate({ store, tools })
      const out = await gate.turn("ana", { known: [] }).call(email(KIM))
      if (out.status !== "waiting") throw new Error("expected a card")
      store.get = async (id) => {
        const { unknownTargets: _, ...rest } = (await get(id))!
        return rest
      }
      assert.equal((await gate.approve(out.id, "ana")).status, "changed")
    })
  })
}

const OLD_SQL = PENDING_ACTIONS_SQL.replace(/,\s*unknown_targets TEXT/, "")

test("a table without the column works until a card needs a mark", async () => {
  assert.doesNotMatch(OLD_SQL, /unknown_targets/)
  const gate = createGate({ store: new SqlStore(sqliteD1(OLD_SQL)), tools })
  assert.equal((await gate.turn("ana").call(email(SAM))).status, "waiting")
  assert.equal((await gate.turn("ana", { known: [KIM] }).call(email(KIM))).status, "waiting")
  await assert.rejects(gate.turn("ana", { known: [] }).call(email("new@example.com")), /unknown_targets/)
})

test("the known-recipients statement adds the column", async () => {
  const db = sqliteD1(`${OLD_SQL}\n${PENDING_ACTIONS_KNOWN_SQL}`)
  const gate = createGate({ store: new SqlStore(db), tools })
  await gate.turn("ana", { known: [] }).call(email(KIM))
  assert.deepEqual((await gate.waiting("ana"))[0]!.unknownTargets, [KIM])
})
