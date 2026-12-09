import type { Model, PluginOptions } from "@opencode/plugin"

export interface Settings {
  /** Context size, in tokens, at which automatic compaction should start. */
  readonly target: number
  /** Distance kept below a model's first context price tier, so one large tool output doesn't cross it. */
  readonly tierMargin: number
}

export const defaults: Settings = { target: 400_000, tierMargin: 12_000 }

// With `compaction.buffer` unset, opencode compacts once the prompt reaches the input window minus this share.
const RESERVE_SHARE = 0.15

export function readSettings(options: PluginOptions): Settings {
  return {
    target: isTokens(options.target) && options.target > 0 ? options.target : defaults.target,
    tierMargin: isTokens(options.tierMargin) ? options.tierMargin : defaults.tierMargin,
  }
}

/**
 * The `limit.input` that makes opencode compact at the target, or at `tierMargin` below the model's first context
 * price tier when that comes sooner. Undefined when the model's own window already compacts earlier.
 */
export function inputCap(model: Pick<Model.Info, "limit" | "cost">, settings: Settings) {
  const window =
    model.limit.input && model.limit.context
      ? Math.min(model.limit.input, model.limit.context)
      : model.limit.input || model.limit.context
  const tier = Math.min(...model.cost.flatMap((cost) => (cost.tier ? [cost.tier.size] : [])))
  const target = Math.min(settings.target, tier - settings.tierMargin)
  if (!window || target <= 0) return undefined
  const input = Math.round(target / (1 - RESERVE_SHARE))
  return input < window ? input : undefined
}

function isTokens(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0
}
