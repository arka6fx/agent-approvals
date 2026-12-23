import type { ActionCard, Level, Rule, Tool, Via } from "./types.ts";
/**
 * Whether a card may run without asking, and on what grounds; null means ask. Deletes and
 * payments always ask. `args` are the card's own, so what's checked is what would run.
 */
export declare function runsWithoutAsking(card: ActionCard, tool: Tool<any, any>, level: Level, rules: readonly Rule[], sawOutside: boolean): Exclude<Via, "yes"> | null;
