import type { Override } from "./cap.ts"
import { isCeiling, isTokens } from "./cap.ts"

/** `470588` → `471k`, `1048576` → `1.05M`. */
export function formatTokens(tokens: number) {
  if (tokens >= 1_000_000) return `${trim((tokens / 1_000_000).toFixed(2))}M`
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}k`
  return String(tokens)
}

/** Keep the exact threshold visible, including the fractional k in e.g. 367.2k. */
export function formatPoint(tokens: number) {
  return tokens >= 1_000 ? `${tokens / 1_000}k` : String(tokens)
}

/** Reads `400k`, `1.2m`, `400000` or `400_000` as a token count; undefined when it isn't one. */
export function parseTokens(text: string) {
  const match = text
    .trim()
    .toLowerCase()
    .replace(/[_,\s]/g, "")
    .match(/^(\d+(?:\.\d+)?)([km]?)$/)
  if (!match) return undefined
  const scale = match[2] === "m" ? 1_000_000 : match[2] === "k" ? 1_000 : 1
  const tokens = Math.round(Number(match[1]) * scale)
  return isTokens(tokens) ? tokens : undefined
}

/** Reads a per-model override: a compaction point, or `off`. */
export function parseOverride(text: string): Override | undefined {
  if (text.trim().toLowerCase() === "off") return "off"
  const tokens = parseTokens(text)
  return isCeiling(tokens) ? tokens : undefined
}

function trim(fixed: string) {
  return fixed.replace(/\.?0+$/, "")
}
