/** How much an action can change. Everything above "read" needs a yes, unless reversible. */
export type Risk = "write" | "send" | "delete" | "pay";
/** What the person sees on the approval card. */
export type ActionCard = {
    /** The tool's name, e.g. "send_email". */
    tool: string;
    /** A short line: "Send an email to sam@example.com". */
    title: string;
    /** Optional detail shown under the title (the email body, the event time...). */
    detail?: string;
    risk: Risk;
    /** The exact arguments the tool will run with once approved. */
    args: Record<string, unknown>;
};
export type PendingStatus = "pending" | "approved" | "denied" | "done" | "failed" | "expired" | "undone";
/**
 * How much runs without a card. "ask": nothing does (your standing rules aside).
 * "reversible" (the default): writes with an `undo`. "writes": every write.
 * In all three, what reaches other people needs a rule, and deletes and payments ask.
 */
export type Level = "ask" | "reversible" | "writes";
/**
 * A person's standing yes to one tool, kept by your app. For anything that reaches people,
 * `to` must list every one of them. Such a rule stops applying once the turn has read
 * outside content, unless `afterOutside` is true: those words could then shape what is
 * sent to the people it names.
 */
export type Rule = {
    tool: string;
    to?: string[];
    afterOutside?: boolean;
};
/** On what grounds an action ran: the person's yes on its card, or without asking. */
export type Via = "yes" | "reversible" | "level" | "rule";
export type PendingAction = ActionCard & {
    id: string;
    /** Who the action belongs to: only they can approve it. */
    owner: string;
    status: PendingStatus;
    /** SHA-256 over the tool, risk, title, detail and args, fixed when the card is made. */
    argsHash: string;
    createdAt: number;
    expiresAt: number;
    via?: Via;
    /**
     * Who this reaches that isn't on the known list the app supplied, to show on the card.
     * Absent when there's nothing to point out, and when no list was supplied.
     */
    unknownTargets?: string[];
    /** When it ran. The undo window starts here. */
    ranAt?: number;
    /** The tool's result (or error text) once it ran. */
    result?: unknown;
};
/** A tool the gate can run. `undo` makes it eligible to run at once with an Undo button. */
export type Tool<A = Record<string, unknown>, R = unknown> = {
    risk: Risk;
    run: (args: A) => Promise<R>;
    /**
     * The people or places these arguments reach (email addresses, channel ids), for tools
     * that reach any. Rules match these strings exactly, so normalise them.
     */
    targets?: (args: A) => string[];
    /** Takes back what `run` did, given its args and result. Only for truly reversible actions. */
    undo?: (args: A, result: R) => Promise<void>;
};
export type Tools = Record<string, Tool<any, any>>;
