/** JSON with object keys sorted at every level, so equal arguments give equal text. */
export declare function canonicalJson(value: unknown): string;
/** SHA-256 (hex) of the arguments' canonical JSON. Web Crypto: works in Workers and Node. */
export declare function argsHash(args: Record<string, unknown>): Promise<string>;
