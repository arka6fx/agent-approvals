/** JSON with object keys sorted at every level, so equal arguments give equal text. */
export function canonicalJson(value) {
    return JSON.stringify(sortKeys(value));
}
function sortKeys(value) {
    if (Array.isArray(value))
        return value.map(sortKeys);
    if (value && typeof value === "object" && !(value instanceof Date)) {
        const out = {};
        for (const key of Object.keys(value).sort()) {
            const item = value[key];
            if (item !== undefined)
                out[key] = sortKeys(item);
        }
        return out;
    }
    return value;
}
/** SHA-256 (hex) of the arguments' canonical JSON. Web Crypto: works in Workers and Node. */
export async function argsHash(args) {
    const bytes = new TextEncoder().encode(canonicalJson(args));
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
