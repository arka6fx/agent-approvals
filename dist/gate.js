import { cardHash, freeze } from "./card.js";
import { notKnown, runsWithoutAsking } from "./policy.js";
import { untrusted } from "./untrusted.js";
const HOUR = 3_600_000;
/** Sent, with no answer: a timeout or an abort, or a tool's own `error.mayHaveRun`. */
function noAnswer(error) {
    const e = error;
    return e?.name === "TimeoutError" || e?.name === "AbortError" || e?.mayHaveRun === true;
}
/** A result as any store can keep it: its JSON form, or null when it has none. */
function storable(result) {
    try {
        return JSON.parse(JSON.stringify(result ?? null));
    }
    catch {
        return null;
    }
}
export function createGate(options) {
    const { store, tools } = options;
    const ttlMs = options.ttlMs ?? 24 * HOUR;
    const undoMs = options.undoMs ?? 24 * HOUR;
    const defaultLevel = (options.autoReversible ?? true) ? "reversible" : "ask";
    const now = options.now ?? Date.now;
    const newId = options.newId ?? (() => crypto.randomUUID());
    /** A card exactly like this one still waiting for this person, if the store can say. */
    async function alreadyWaiting(owner, card, hash) {
        for (const action of (await store.waiting?.(owner, now())) ?? []) {
            if (action.tool !== card.tool)
                continue;
            // A mark isn't part of the ask: a changed list mustn't make a second card that could run too.
            const asked = action.unknownTargets
                ? await cardHash({ ...action, unknownTargets: undefined })
                : action.argsHash;
            if (asked === hash)
                return action;
        }
    }
    async function record(owner, card, hash) {
        const at = now();
        const action = {
            ...card,
            id: newId(),
            owner,
            status: "pending",
            argsHash: hash,
            createdAt: at,
            expiresAt: at + ttlMs,
        };
        await store.create(action);
        return action;
    }
    const toolNamed = (name) => (Object.hasOwn(tools, name) ? tools[name] : undefined);
    /** Keep how a run went. A store that fails here mustn't change what really happened. */
    async function save(id, status, result, ranAt) {
        try {
            await store.finish(id, status, result, ranAt);
            return true;
        }
        catch (error) {
            options.onStoreError?.(error, id);
            return false;
        }
    }
    async function runClaimed(action) {
        const tool = toolNamed(action.tool);
        if (!tool) {
            await save(action.id, "failed", "unknown tool");
            return { status: "failed", error: "unknown tool" };
        }
        // Only the tool's own run is in the try: saving its result can't turn a success into a failure.
        let result;
        try {
            result = await tool.run(action.args);
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            await save(action.id, "failed", message);
            return { status: "failed", error: message, ...(noAnswer(error) ? { mayHaveRun: true } : {}) };
        }
        const ranAt = now();
        const saved = await save(action.id, "done", storable(result), ranAt);
        // Undo works from the saved row, so don't offer it for one that wasn't saved.
        return { status: "done", result, ...(saved && tool.undo ? { undoUntil: ranAt + undoMs } : {}) };
    }
    /**
     * One agent turn for one person. Mark outside content as the turn reads it: after that,
     * nothing runs without a card, not even a reversible write.
     */
    function turn(owner, settings = {}) {
        const level = settings.level ?? defaultLevel;
        const rules = settings.rules ?? [];
        const known = settings.known && new Set(settings.known); // our own copy
        let sawOutside = false;
        return {
            get sawOutside() {
                return sawOutside;
            },
            /** Wrap outside content for the model, and remember the turn has read some. */
            untrusted(text, source) {
                sawOutside = true;
                return untrusted(text, source);
            },
            markOutside() {
                sawOutside = true;
            },
            /**
             * Ask for a yes, or run at once what the person's level or rules allow. A send runs
             * only on a rule naming its recipients; a delete or payment always asks.
             */
            async call(asked) {
                const card = freeze(asked); // before the first await: the caller can't change it under us
                const tool = toolNamed(card.tool);
                if (!tool)
                    return { status: "refused", message: `No tool named ${card.tool}.` };
                if (tool.risk !== card.risk) {
                    return { status: "refused", message: `${card.tool} is a ${tool.risk} action.` };
                }
                const hash = await cardHash(card);
                const same = await alreadyWaiting(owner, card, hash);
                if (same) {
                    const message = `Already waiting for the person's yes: ${same.title}. Nothing new was asked; don't ask again.`;
                    return { status: "waiting", id: same.id, message, repeated: true };
                }
                const odd = known ? notKnown(card, tool, known) : [];
                const marked = odd.length ? { ...card, unknownTargets: odd } : card;
                const action = await record(owner, marked, odd.length ? await cardHash(marked) : hash);
                const via = runsWithoutAsking(action, tool, level, rules, sawOutside);
                if (via && (await store.claim(action.id, "approved", now(), via))) {
                    const out = await runClaimed(action);
                    if (out.status === "done")
                        return { ...out, id: action.id };
                    if (out.status === "failed")
                        return { ...out, id: action.id };
                }
                return {
                    status: "waiting",
                    id: action.id,
                    message: `Waiting for the person's yes: ${action.title}. Don't ask again or retry.`,
                };
            },
        };
    }
    /**
     * The person said yes (from your UI, never from the model). Claims the action once,
     * checks the stored card still matches what was shown, then runs it.
     */
    async function approve(id, owner) {
        const action = await store.get(id);
        if (!action || action.owner !== owner)
            return { status: "not_found" };
        if (action.status !== "pending")
            return { status: "already_decided" };
        if (action.expiresAt <= now()) {
            await store.claim(id, "expired", now());
            return { status: "expired" };
        }
        if ((await cardHash(action)) !== action.argsHash) {
            await store.claim(id, "denied", now());
            return { status: "changed" };
        }
        if (!(await store.claim(id, "approved", now(), "yes")))
            return { status: "already_decided" };
        return runClaimed(action);
    }
    async function deny(id, owner) {
        const action = await store.get(id);
        if (!action || action.owner !== owner)
            return { status: "not_found" };
        if (action.status === "pending" && action.expiresAt <= now()) {
            await store.claim(id, "expired", now());
            return { status: "expired" };
        }
        return (await store.claim(id, "denied", now())) ? { status: "denied" } : { status: "already_decided" };
    }
    /** Take back an auto-run (or approved) reversible action inside its undo window. */
    async function undo(id, owner) {
        const action = await store.get(id);
        if (!action || action.owner !== owner)
            return { ok: false, reason: "not_found" };
        const tool = toolNamed(action.tool);
        if (!tool?.undo)
            return { ok: false, reason: "not_undoable" };
        if (action.status !== "done")
            return { ok: false, reason: "not_done" };
        // From when it ran: a yes can come long after the card. (Rows from 0.1.0 have no ranAt.)
        if (now() > (action.ranAt ?? action.createdAt) + undoMs)
            return { ok: false, reason: "too_late" };
        // Claim first, so two taps on Undo can't take it back twice.
        if (!(await store.markUndone(id)))
            return { ok: false, reason: "not_done" };
        try {
            await tool.undo(action.args, action.result);
            return { ok: true };
        }
        catch (error) {
            await save(id, "done", action.result);
            return { ok: false, reason: error instanceof Error ? error.message : String(error) };
        }
    }
    /** One person's cards waiting for a yes, newest first: what your approvals screen lists. */
    async function waiting(owner) {
        if (!store.waiting)
            throw new Error("This store can't list waiting cards: add waiting() to it.");
        return store.waiting(owner, now());
    }
    return { turn, approve, deny, undo, waiting };
}
