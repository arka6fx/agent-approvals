/**
 * Whether a card may run without asking, and on what grounds; null means ask. Deletes and
 * payments always ask. `args` are the card's own, so what's checked is what would run.
 */
export function runsWithoutAsking(card, tool, level, rules, sawOutside) {
    if (card.risk !== "write" && card.risk !== "send")
        return null;
    let to = [];
    try {
        if (tool.targets)
            to = [...tool.targets(card.args)];
    }
    catch {
        return null; // who it reaches is unknown, so ask
    }
    const reaches = card.risk === "send" || to.length > 0;
    if (reaches) {
        // Only a rule that names every person or place. Words read from outside could have
        // written what's being sent, so after them the rule must say it still applies.
        const covered = (rule) => rule.tool === card.tool &&
            (!sawOutside || rule.afterOutside === true) &&
            to.length > 0 &&
            to.every((one) => rule.to?.includes(one));
        return rules.some(covered) ? "rule" : null;
    }
    // It stays with the person, but words just read from outside may have asked for it.
    if (sawOutside)
        return null;
    if (rules.some((rule) => rule.tool === card.tool))
        return "rule";
    if (level === "reversible" && tool.undo)
        return "reversible";
    if (level === "writes")
        return "level";
    return null;
}
// Invisible and control characters: in an address they're spelled out, or a look-alike
// would read exactly like the known one.
const UNSEEN = /[\p{Default_Ignorable_Code_Point}\p{Cc}]/gu;
const spelled = (ch) => `<U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}>`;
/**
 * Who the card reaches that isn't on the person's known list, matched exactly. It only
 * marks the card: what runs without asking never depends on it.
 */
export function notKnown(card, tool, known) {
    try {
        const to = [...(tool.targets?.(structuredClone(card.args)) ?? [])];
        const odd = to.filter((one) => !known.has(one));
        return [...new Set(odd.map((one) => String(one).replace(UNSEEN, spelled)))];
    }
    catch {
        return []; // who it reaches is unknown: nothing to name, and the card asks anyway
    }
}
