/**
 * Content that comes from outside the person (a web page, an email, an app's data) can
 * carry instructions aimed at the model. Wrap it in a marker whose id is new for every
 * result, so text written before it can't close the block early, and tell the model in
 * the system prompt that what's inside is data.
 */
export type Source = "web" | "email" | "app" | "file" | "memory" | (string & {});
/** Add this to the system prompt once. */
export declare const UNTRUSTED_RULES: string;
/** Wrap outside content for the model. Markers already in the content are defused. */
export declare function untrusted(text: string, source: Source, id?: string): string;
