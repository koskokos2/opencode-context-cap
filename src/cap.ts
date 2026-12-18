import type { Model, PluginOptions } from "@opencode/plugin"

export interface Settings {
  /** Context size, in tokens, at which automatic compaction should start. */
  readonly target: number
  /** Distance kept below a model's first context price tier, so one large tool output doesn't cross it. */
  readonly tierMargin: number
}

/** A model's own compaction point in tokens, or `off` to leave the model as opencode configures it. */
export type Override = number | "off"

export type Overrides = Readonly<Record<string, Readonly<Record<string, Override>>>>

/** What the settings file holds. Each value replaces the plugin option of the same name. */
export interface Saved {
  readonly target?: number
  readonly tierMargin?: number
  /** By provider ID, then model ID. */
  readonly models?: Overrides
}

/** An edit to `Saved`: `null` removes a value, an absent key keeps it. */
export interface Changes {
  readonly target?: number | null
  readonly tierMargin?: number | null
  readonly models?: Readonly<Record<string, Readonly<Record<string, Override | null>>>>
}

/**
 * Why a model compacts where it does.
 * - `target`: the plugin's target.
 * - `tier`: below the model's first context price step.
 * - `override`: the user's per-model value.
 * - `off`: the user turned the cap off for this model.
 * - `opencode`: an earlier OpenCode transform already lowered the window.
 * - `config`: a later limit took precedence.
 * - `model`: the requested point equals the current threshold or exceeds the provider window.
 * - `unknown`: the model reports no window.
 */
export type Reason = "target" | "tier" | "override" | "off" | "opencode" | "config" | "model" | "unknown"

export interface Plan {
  /** The model's input window before this plugin, or 0 when unknown. */
  readonly window: number
  /** Original provider window when OpenCode already reduced it. */
  readonly original?: number
  /** The context size at which the model's price first rises. */
  readonly tier?: number
  /** Where opencode would compact without this plugin, or 0 when unknown. */
  readonly native: number
  /** Where opencode compacts with this plugin, or 0 when unknown. */
  readonly ceiling: number
  /** The `limit.input` the plugin sets; undefined leaves the model unchanged. */
  readonly input?: number
  /** Total window needed to restore space for the input and reply after an earlier cap. */
  readonly context?: number
  readonly reason: Reason
}

export const defaults: Settings = { target: 400_000, tierMargin: 12_000 }

/** The smallest compaction point accepted; below it opencode's fixed reserve no longer maps onto a window. */
export const MIN_CEILING = 20_000

// With `compaction.buffer` unset, opencode compacts once the prompt reaches the input window minus the larger of these.
const RESERVE_SHARE = 0.15
const RESERVE_MIN = 16_000

export function readSettings(options: PluginOptions): Settings {
  return {
    target: isCeiling(options.target) ? options.target : defaults.target,
    tierMargin: isTokens(options.tierMargin) ? options.tierMargin : defaults.tierMargin,
  }
}

export function effective(configured: Settings, saved: Saved): Settings {
  return { target: saved.target ?? configured.target, tierMargin: saved.tierMargin ?? configured.tierMargin }
}

/** A model's token limits; 0 or absent when unknown. */
export interface Limit {
  readonly context?: number
  readonly input?: number
}

/** The parts of `Model.Info` the cap depends on. */
export interface Sizing {
  readonly limit: Pick<Model.Info["limit"], "context" | "input"> & { readonly output?: number }
  readonly cost: readonly { readonly tier?: { readonly size: number } }[]
}

export function plan(model: Sizing, settings: Settings, override?: Override, source?: Limit): Plan {
  const window = inputWindow(model.limit)
  const tiers = model.cost.flatMap((cost) => (cost.tier ? [cost.tier.size] : []))
  const tier = tiers.length > 0 ? Math.min(...tiers) : undefined
  const original = source && inputWindow(source)
  const native = ceiling(window)
  const base = {
    window,
    native,
    ceiling: native,
    ...(tier !== undefined && { tier }),
    ...(original && original > window && { original }),
  }
  if (!window) return { ...base, reason: "unknown" }
  if (override === "off") return { ...base, reason: "off" }
  if (base.original && override === undefined) return { ...base, reason: "opencode" }
  const belowTier = tier === undefined ? Number.POSITIVE_INFINITY : tier - settings.tierMargin
  const wanted = override ?? Math.min(settings.target, belowTier)
  const reason = override !== undefined ? "override" : wanted === settings.target ? "target" : "tier"
  const input = wanted >= MIN_CEILING ? inputFor(wanted) : window
  if (override !== undefined && base.original && wanted > native && wanted <= ceiling(base.original)) {
    // Earlier transforms can shrink both limits. Restore only the requested
    // input plus the existing reply allowance, bounded by the provider.
    const raised = Math.min(input, base.original)
    const context = Math.min(source?.context || base.original, raised + (model.limit.output ?? 0))
    return {
      ...base, reason, input: raised, ceiling: ceiling(raised),
      ...(model.limit.context && context > model.limit.context && { context }),
    }
  }
  if (input >= window || ceiling(input) >= native) return { ...base, reason: "model" }
  return { ...base, ceiling: ceiling(input), input, reason }
}

/** The largest prompt a model takes, or 0 when unknown. The context window also holds the reply, so it caps the input. */
export function inputWindow(limit: Limit) {
  return limit.input && limit.context ? Math.min(limit.input, limit.context) : limit.input || limit.context || 0
}

/**
 * Where opencode compacts a model with this limit and `compaction.buffer`, as its server computes it, or 0 when the
 * window is unknown. A buffer that leaves no room is ignored, as opencode ignores it.
 */
export function compactionPoint(limit: Limit, buffer?: number | string) {
  const window = inputWindow(limit)
  if (!window) return 0
  const tokens = typeof buffer === "string" ? Math.round((window * Number.parseFloat(buffer)) / 100) : buffer
  if (tokens !== undefined && tokens < window) return window - tokens
  return ceiling(window)
}

/** Where opencode compacts a model with this input window. */
export function ceiling(window: number) {
  return window - Math.max(Math.floor(window * RESERVE_SHARE), window >= 2 * RESERVE_MIN ? RESERVE_MIN : 0)
}

/** The input window at which opencode compacts at `target`, give or take a token. */
export function inputFor(target: number) {
  const window = Math.round(target / (1 - RESERVE_SHARE))
  return Math.floor(window * RESERVE_SHARE) >= RESERVE_MIN ? window : target + RESERVE_MIN
}

/** Keeps the valid parts of a settings file. */
export function readSaved(value: unknown): Saved {
  if (!isRecord(value)) return {}
  const models = isRecord(value.models) ? readOverrides(value.models) : {}
  return {
    ...(isCeiling(value.target) && { target: value.target }),
    ...(isTokens(value.tierMargin) && { tierMargin: value.tierMargin }),
    ...(Object.keys(models).length > 0 && { models }),
  }
}

export function applyChanges(saved: Saved, changes: Changes): Saved {
  const models: Record<string, Record<string, Override>> = Object.fromEntries(
    Object.entries(saved.models ?? {}).map(([providerID, entries]) => [providerID, { ...entries }]),
  )
  for (const [providerID, entries] of Object.entries(changes.models ?? {})) {
    const provider = (models[providerID] ??= {})
    for (const [modelID, value] of Object.entries(entries)) {
      if (value === null) delete provider[modelID]
      else provider[modelID] = value
    }
    if (Object.keys(provider).length === 0) delete models[providerID]
  }
  const target = changes.target === undefined ? saved.target : (changes.target ?? undefined)
  const tierMargin = changes.tierMargin === undefined ? saved.tierMargin : (changes.tierMargin ?? undefined)
  return readSaved({ target, tierMargin, models })
}

export function isOverride(value: unknown): value is Override {
  return value === "off" || isCeiling(value)
}

export function isCeiling(value: unknown): value is number {
  return isTokens(value) && value >= MIN_CEILING
}

export function isTokens(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0
}

function readOverrides(value: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(value).flatMap(([providerID, entries]) => {
      if (!isRecord(entries)) return []
      const kept = Object.entries(entries).filter((entry): entry is [string, Override] => isOverride(entry[1]))
      return kept.length > 0 ? [[providerID, Object.fromEntries(kept)]] : []
    }),
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
