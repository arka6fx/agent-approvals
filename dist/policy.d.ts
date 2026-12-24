import type { ActionCard, Level, Rule, Tool, Via } from "./types.ts";
/**
 * Whether a card may run without asking, and on what grounds; null means ask. Deletes and
 * payments always ask. `args` are the card's own, so what's checked is what would run.
 */
export declare function runsWithoutAsking(card: ActionCard, tool: Tool<any, any>, level: Level, rules: readonly Rule[], sawOutside: boolean): Exclude<Via, "yes"> | null;
/**
 * Who the card reaches that isn't on the person's known list, matched exactly. It only
 * marks the card: what runs without asking never depends on it.
 */
export declare function notKnown(card: ActionCard, tool: Tool<any, any>, known: ReadonlySet<string>): string[];
