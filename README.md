# agent-approvals

Ask before acting: approval gates for tool-using AI agents.

An agent that can send email, delete files or pay should read freely but wait for a person's **yes** before anything it can't take back. This library is that gate:

- **Ask:** a send, delete or payment becomes a pending action (an approval card) instead of running. Only a send can be let through by a standing rule that names its recipients.
- **Run once:** approving claims the action atomically, so a double tap or a second device can't run it twice. Asking again for a card that's already waiting returns the same card.
- **Run what was shown:** the tool, title, detail, arguments and unknown-recipient marks are hashed when the card is made and checked before running.
- **Expire:** cards that wait too long can no longer be approved (24 hours by default).
- **Undo:** a reversible write (a tool with an `undo`) can run at once, with an Undo window counted from when it ran.
- **Levels and rules:** each person chooses how much runs without a card.
- **Known recipients:** give a turn the person's list and a card names whoever it reaches that isn't on it.
- **Outside content:** web pages, emails and app data reach the model inside per-result `<untrusted>` markers, and a turn that has read any asks again for writes.

Zero runtime dependencies. TypeScript, Web Crypto, for Cloudflare Workers and Node 22.18+. Stores: in memory, or D1/SQLite.

## Install

It isn't published on npm. Install it from GitHub:

```bash
npm install github:arka6fx/agent-approvals
```

The built JavaScript is committed, so installing runs no scripts. npm 12 blocks git dependencies unless you allow them: add `--allow-git=root`.

## Example

This is [`examples/quickstart.ts`](examples/quickstart.ts). Save it in a project that has the package installed (with `"type": "module"`) and run `node quickstart.ts`.

```ts
import { MemoryStore, createGate } from "agent-approvals"

const outbox: string[] = []
const events = new Map<string, string>()

const gate = createGate({
  store: new MemoryStore(),
  tools: {
    send_email: {
      risk: "send",
      targets: (args: { to: string; body: string }) => [args.to],
      run: async (args: { to: string; body: string }) => {
        outbox.push(args.to)
        return { sent: true }
      },
    },
    add_reminder: {
      risk: "write",
      run: async (args: { text: string }) => {
        const id = `r${events.size + 1}`
        events.set(id, args.text)
        return { id }
      },
      undo: async (_args, result: { id: string }) => {
        events.delete(result.id)
      },
    },
  },
})

const turn = gate.turn("ana")

// A reversible write runs at once, with Undo.
const reminder = await turn.call({
  tool: "add_reminder",
  title: "Remind me to call Sam",
  risk: "write",
  args: { text: "call Sam" },
})
console.log(reminder.status, events.size) // done 1
if (reminder.status === "done") await gate.undo(reminder.id, "ana")
console.log("after undo", events.size) // after undo 0

// A send waits for a yes.
const args = { to: "sam@example.com", body: "Friday at 1?" }
const email = await turn.call({
  tool: "send_email",
  title: `Send an email to ${args.to}`,
  detail: args.body,
  risk: "send",
  args,
})
console.log(email.status, outbox.length) // waiting 0
console.log((await gate.waiting("ana")).map((card) => card.title)) // [ 'Send an email to sam@example.com' ]

// The person taps Yes (your UI, never the model). A second tap does nothing.
if (email.status === "waiting") {
  console.log((await gate.approve(email.id, "ana")).status) // done
  console.log((await gate.approve(email.id, "ana")).status) // already_decided
}

// With their standing rule, the next email to Sam goes without asking.
const trusted = gate.turn("ana", { rules: [{ tool: "send_email", to: ["sam@example.com"] }] })
const next = await trusted.call({
  tool: "send_email",
  title: `Send an email to ${args.to}`,
  detail: "See you then",
  risk: "send",
  args: { to: args.to, body: "See you then" },
})
console.log(next.status, outbox.length) // done 2
```

In an agent, `outcome.message` goes back to the model and `gate.approve` is called only from your UI.

## Levels and rules

```ts
const turn = gate.turn(userId, { level: "reversible", rules })
```

| level | runs without a card |
| --- | --- |
| `"ask"` | nothing |
| `"reversible"` (default) | writes that have an `undo` |
| `"writes"` | every write |

A rule is a person's standing yes to one tool: `{ tool: "send_email", to: ["sam@example.com"] }`. Your app stores levels and rules; read them from your own database, never from the model.

- A tool that reaches other people declares `targets(args)`, returning their addresses or channel ids. Those calls run only on a rule whose `to` lists **every** one, whatever the level. A `send` tool without `targets` always asks.
- Rules match strings exactly, so normalise addresses in `targets`.
- A `write` that reaches nobody can have a rule with no `to`.
- After the turn has read outside content, rules stop applying and the card asks. A rule that names recipients can opt back in with `afterOutside: true`. Only do that if the person accepts that a web page or email could then shape what is sent to them without a card.
- `delete` and `pay` always ask.

`store.get(id)` shows `via`: `"yes"`, `"rule"`, `"level"` or `"reversible"`.

## Known recipients

A send to a mistyped or invented address looks like any other card. Pass the people and places this person already knows, and the card says who isn't among them:

```ts
const turn = gate.turn(userId, { known: ["sam@example.com"] })
// a send to "sarn@example.com" makes a card with unknownTargets: ["sarn@example.com"]
```

Show `unknownTargets`, from `gate.waiting` or `store.get(id)`, prominently on your card. The library doesn't render it.

- It only marks the card. It never approves or blocks: a marked card needs the same yes, and a rule naming an address still sends to it, listed or not.
- Build `known` from your own data (contacts, people the person has written to), never from the model or from content it read. The gate never adds to it.
- Matching is exact, like rules, so spell `known` the way `targets` does. A look-alike isn't a match. It can look identical on screen, which is why the mark matters; invisible characters in a marked address are spelled out, like `<U+200B>`.
- With no `known`, cards are as before. An empty list marks everyone.
- No mark doesn't mean safe: a tool without `targets`, or one whose `targets` throws, gets none.
- Marks are set when the card is made. Asking again for a waiting card returns it as it was, even if your list has changed since.

With `SqlStore` on an existing table, add the column before passing `known` (also exported as `PENDING_ACTIONS_KNOWN_SQL`). Without it, making a marked card throws and nothing runs.

```sql
ALTER TABLE pending_actions ADD COLUMN unknown_targets TEXT;
```

A custom store has to keep `unknownTargets` with the action, or a marked card reports `changed` when approved.

## Outside content

Pass it through the turn, so it's marked and the turn remembers:

```ts
const page = turn.untrusted(await fetchPage(url), "web")
// <untrusted id="9f2c..." source="web"> ... </untrusted id="9f2c...">
```

Add `UNTRUSTED_RULES` to your system prompt once. Tool results and error messages come back to you unwrapped; if they carry other people's words, wrap them the same way. The turn only knows what you tell it, so call `turn.markOutside()` if outside content is already in the conversation from earlier.

## Outcomes

`turn.call(card)` returns:

- `waiting`: a card was made (`repeated: true` if it was already waiting).
- `done`: it ran without asking. `undoUntil` is set when it can be undone.
- `failed`: it ran without asking and the tool threw.
- `refused`: unknown tool, or a card whose risk doesn't match its tool.

`gate.approve(id, owner)` returns `done`, `failed`, `expired`, `already_decided`, `changed` (the stored card no longer matches what was shown) or `not_found` (wrong id or wrong owner). `gate.deny`, `gate.undo` and `gate.waiting(owner)` take the owner too.

A `failed` outcome with `mayHaveRun: true` was a timeout or abort: check before trying again. A tool can set `error.mayHaveRun = true` for other cases like that.

## Storage

`MemoryStore` for tests and single processes. `SqlStore` takes a D1 binding (or anything with D1's `prepare().bind().run()/first()/all()`); create its table with `PENDING_ACTIONS_SQL`. The claim is one conditional `UPDATE ... WHERE status = 'pending'`, so it's safe across requests. Write your own store by implementing `PendingStore`.

Coming from 0.1.0, run this once before deploying (it only adds; also exported as `PENDING_ACTIONS_UPGRADE_SQL`), and see the [changelog](CHANGELOG.md):

```sql
ALTER TABLE pending_actions ADD COLUMN ran_at INTEGER;
ALTER TABLE pending_actions ADD COLUMN via TEXT;
```

See [`examples/worker.ts`](examples/worker.ts) for a Worker with an `/approve` route.

## What it doesn't do

- It doesn't decide what's risky: you set `risk` and `targets` per tool.
- It doesn't check that a card's title describes its arguments. Build the title and detail in your code from the arguments, not from the model's words.
- It doesn't render cards or authenticate people: pass the owner id from your own auth.
- It isn't exactly-once at the other end. If your process dies mid-run the action stays `approved` and isn't retried; whether it happened is for you to check. Use the other service's idempotency keys where it has them.
- The check for an identical waiting card isn't atomic: two identical calls made at the same instant can make two cards. It looks at the person's 200 newest.
- Arguments and results are kept as JSON. A `Map` or `Set` becomes `{}`, and a result JSON can't hold is saved as `null`, which is what `undo` then gets.
- It has no rate limits or spending limits.
- The `<untrusted>` marker lowers prompt-injection risk; it doesn't remove it. That's why approvals come only from your UI, never from the model.

## Developing

```bash
npm install
npm run typecheck
npm test
npm run build   # commit dist/ with your change; CI checks it matches src/
```

## License

MIT
