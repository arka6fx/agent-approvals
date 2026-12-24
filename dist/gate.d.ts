import type { PendingStore } from "./store.ts";
import type { ActionCard, Level, PendingAction, Rule, Tools } from "./types.ts";
import { type Source } from "./untrusted.ts";
export type GateOptions = {
    store: PendingStore;
    tools: Tools;
    /** How long a card can wait for a yes. Default 24 hours. */
    ttlMs?: number;
    /** How long Undo works after an action runs. Default 24 hours. */
    undoMs?: number;
    /** False makes "ask" the default level, so reversible writes get a card too. Default true. */
    autoReversible?: boolean;
    now?: () => number;
    newId?: () => string;
    /** Told when the store couldn't save how a run went. The outcome you get back is still true. */
    onStoreError?: (error: unknown, id: string) => void;
};
/** What the model gets back from a gated call. */
export type CallOutcome = 
/** `repeated`: this exact card was already waiting, so no new one was made. */
{
    status: "waiting";
    id: string;
    message: string;
    repeated?: true;
} | {
    status: "done";
    id: string;
    result: unknown;
    undoUntil?: number;
} | {
    status: "failed";
    id: string;
    error: string;
    mayHaveRun?: true;
} | {
    status: "refused";
    message: string;
};
export type DecideOutcome = {
    status: "done";
    result: unknown;
    undoUntil?: number;
}
/** `mayHaveRun`: it timed out, so it may have worked. Check before trying again. */
 | {
    status: "failed";
    error: string;
    mayHaveRun?: true;
} | {
    status: "denied";
} | {
    status: "expired";
} | {
    status: "already_decided";
} | {
    status: "not_found";
} | {
    status: "changed";
};
/** One person's settings for one turn: from your own storage, never from the model. */
export type TurnOptions = {
    level?: Level;
    rules?: readonly Rule[];
    /**
     * The people and places this person already knows, as your tools' `targets` spell them.
     * A card names whoever it reaches that isn't listed. It never lets anything run.
     */
    known?: readonly string[];
};
export declare function createGate(options: GateOptions): {
    turn: (owner: string, settings?: TurnOptions) => {
        readonly sawOutside: boolean;
        /** Wrap outside content for the model, and remember the turn has read some. */
        untrusted(text: string, source: Source): string;
        markOutside(): void;
        /**
         * Ask for a yes, or run at once what the person's level or rules allow. A send runs
         * only on a rule naming its recipients; a delete or payment always asks.
         */
        call(asked: ActionCard): Promise<CallOutcome>;
    };
    approve: (id: string, owner: string) => Promise<DecideOutcome>;
    deny: (id: string, owner: string) => Promise<DecideOutcome>;
    undo: (id: string, owner: string) => Promise<{
        ok: boolean;
        reason?: string;
    }>;
    waiting: (owner: string) => Promise<PendingAction[]>;
};
