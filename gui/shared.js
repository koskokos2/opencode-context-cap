// src/cap.ts
var MIN_CEILING = 20000;
var RESERVE_SHARE = 0.15;
var RESERVE_MIN = 16000;
function inputWindow(limit) {
  return limit.input && limit.context ? Math.min(limit.input, limit.context) : limit.input || limit.context || 0;
}
function compactionPoint(limit, buffer) {
  const window = inputWindow(limit);
  if (!window)
    return 0;
  const tokens = typeof buffer === "string" ? Math.round(window * Number.parseFloat(buffer) / 100) : buffer;
  if (tokens !== undefined && tokens < window)
    return window - tokens;
  return ceiling(window);
}
function ceiling(window) {
  return window - Math.max(Math.floor(window * RESERVE_SHARE), window >= 2 * RESERVE_MIN ? RESERVE_MIN : 0);
}
function isCeiling(value) {
  return isTokens(value) && value >= MIN_CEILING;
}
function isTokens(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

// src/tokens.ts
function formatTokens(tokens) {
  if (tokens >= 1e6)
    return `${trim((tokens / 1e6).toFixed(2))}M`;
  if (tokens >= 1000)
    return `${Math.round(tokens / 1000)}k`;
  return String(tokens);
}
function formatPoint(tokens) {
  return tokens >= 1000 ? `${tokens / 1000}k` : String(tokens);
}
function parseTokens(text) {
  const match = text.trim().toLowerCase().replace(/[_,\s]/g, "").match(/^(\d+(?:\.\d+)?)([km]?)$/);
  if (!match)
    return;
  const scale = match[2] === "m" ? 1e6 : match[2] === "k" ? 1000 : 1;
  const tokens = Math.round(Number(match[1]) * scale);
  return isTokens(tokens) ? tokens : undefined;
}
function parseOverride(text) {
  if (text.trim().toLowerCase() === "off")
    return "off";
  const tokens = parseTokens(text);
  return isCeiling(tokens) ? tokens : undefined;
}
function trim(fixed) {
  return fixed.replace(/\.?0+$/, "");
}

// src/shared.ts
module.exports = { compactionPoint, MIN_CEILING, formatPoint, formatTokens, parseOverride, parseTokens };
