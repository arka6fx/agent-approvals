/** JSON with object keys sorted at every level, so equal arguments give equal text. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value, ""))
}

function sortKeys(value: unknown, key: string): unknown {
  // As JSON.stringify does: a Date, a URL or your own class says what it is with toJSON.
  const toJSON = (value as { toJSON?: unknown } | null | undefined)?.toJSON
  if (typeof toJSON === "function") return sortKeys(toJSON.call(value, key), key)
  if (Array.isArray(value)) return value.map((item, i) => sortKeys(item, String(i)))
  if (value && typeof value === "object") {
    // No prototype, so an argument named "__proto__" stays an ordinary key and is hashed.
    const out: Record<string, unknown> = Object.create(null)
    for (const name of Object.keys(value).sort()) {
      out[name] = sortKeys((value as Record<string, unknown>)[name], name)
    }
    return out
  }
  return value
}

/** SHA-256 (hex) of a value's canonical JSON. Web Crypto: works in Workers and Node. */
export async function argsHash(args: Record<string, unknown>): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalJson(args))
  const digest = await crypto.subtle.digest("SHA-256", bytes)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("")
}
