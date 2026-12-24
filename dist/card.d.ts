import type { ActionCard } from "./types.ts";
/**
 * The card as it's kept and run: its own copy of the arguments in their JSON form (so
 * nothing changed by the caller afterwards reaches the tool), a one-line title, and no
 * characters that show the person something other than what's there.
 */
export declare function freeze(card: ActionCard): ActionCard;
/** Everything a yes is bound to: the tool, its risk, what was shown and what will run. */
export declare function cardHash(card: ActionCard & {
    unknownTargets?: string[];
}): Promise<string>;
