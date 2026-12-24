import { argsHash, canonicalJson } from "./hash.ts"
import type { ActionCard } from "./types.ts"

// Characters that reorder or hide text (bidi embeddings, overrides and isolates, the
// zero-width space): "invoice\u202Efdp.exe" shows as "invoiceexe.pdf". Joiners and
// direction marks stay, as many languages and emoji need them.
const FLIP_MARKS = /[\u200B\u202A-\u202E\u2066-\u2069]/g

/**
 * The card as it's kept and run: its own copy of the arguments in their JSON form (so
 * nothing changed by the caller afterwards reaches the tool), a one-line title, and no
 * characters that show the person something other than what's there.
 */
export function freeze(card: ActionCard): ActionCard {
  return {
    tool: card.tool,
    title: card.title.replace(FLIP_MARKS, "").replace(/\s+/g, " ").trim(),
    ...(card.detail === undefined ? {} : { detail: card.detail.replace(FLIP_MARKS, "") }),
    risk: card.risk,
    args: JSON.parse(canonicalJson(card.args)),
  }
}

/** Everything a yes is bound to: the tool, its risk, what was shown and what will run. */
export function cardHash(card: ActionCard & { unknownTargets?: string[] }): Promise<string> {
  const { tool, risk, title, detail, args, unknownTargets } = card
  // Left out when there's no mark, so cards without one hash as they did before.
  return argsHash({ tool, risk, title, detail: detail ?? null, args, ...(unknownTargets ? { unknownTargets } : {}) })
}
