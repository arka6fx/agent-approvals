// Run it: `node quickstart.ts` in a project that has agent-approvals installed.
// The tools are made up: they only keep a list in memory.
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
