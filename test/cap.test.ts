import { describe, expect, test } from "bun:test"
import { applyChanges, ceiling, compactionPoint, defaults, inputFor, plan, readSaved, readSettings, type Sizing } from "../src/cap.ts"

const flat = (context: number, input?: number): Sizing => ({ limit: { context, input }, cost: [{}] })

const tiered = (context: number, input: number, ...tiers: number[]): Sizing => ({
  limit: { context, input },
  cost: [{}, ...tiers.map((size) => ({ tier: { size } }))],
})

describe("plan", () => {
  test("caps a 1M model with flat pricing so it compacts at the target", () => {
    expect(plan(flat(1_000_000), defaults)).toStrictEqual({
      window: 1_000_000,
      native: 850_000,
      ceiling: 400_000,
      input: 470_588,
      reason: "target",
    })
    expect(plan(flat(1_048_576), defaults).input).toBe(470_588)
  })

  test("caps a tiered model below its first context price tier", () => {
    const result = plan(tiered(1_050_000, 922_000, 272_000), defaults)
    expect(result).toMatchObject({ window: 922_000, tier: 272_000, ceiling: 260_000, input: 305_882, reason: "tier" })
  })

  test("uses the lowest tier when a model has several", () => {
    expect(plan(tiered(1_050_000, 922_000, 500_000, 200_000), defaults)).toMatchObject({
      tier: 200_000,
      ceiling: 188_000,
      input: 221_176,
    })
  })

  test("leaves models whose window already compacts before the target", () => {
    expect(plan(flat(200_000), defaults)).not.toHaveProperty("input")
    expect(plan(flat(200_000), defaults)).toMatchObject({ ceiling: 170_000, reason: "model" })
    expect(plan(flat(470_588), defaults).input).toBeUndefined()
    expect(plan(flat(1_000_000, 400_000), defaults).input).toBeUndefined()
    expect(plan(flat(1_000_000, 900_000), defaults).input).toBe(470_588)
  })

  test("leaves models with no known window", () => {
    expect(plan(flat(0), defaults)).toEqual({ window: 0, tier: undefined, native: 0, ceiling: 0, reason: "unknown" })
  })

  test("applies a per-model override, even above the target", () => {
    expect(plan(flat(1_000_000), defaults, 600_000)).toMatchObject({ ceiling: 600_000, reason: "override" })
    expect(plan(tiered(1_050_000, 922_000, 272_000), defaults, 300_000)).toMatchObject({
      ceiling: 300_000,
      reason: "override",
    })
  })

  test("leaves a model alone when its cap is off or the override is past its window", () => {
    expect(plan(flat(1_000_000), defaults, "off")).not.toHaveProperty("input")
    expect(plan(flat(1_000_000), defaults, "off")).toMatchObject({ ceiling: 850_000, reason: "off" })
    expect(plan(flat(200_000), defaults, 300_000)).toMatchObject({ ceiling: 170_000, reason: "model" })
  })
})

describe("inputFor", () => {
  test("lands opencode's compaction point on the target, small or large", () => {
    for (const target of [20_000, 50_000, 90_000, 91_000, 188_000, 260_000, 400_000, 777_777])
      expect(Math.abs(ceiling(inputFor(target)) - target)).toBeLessThanOrEqual(1)
  })
})

describe("readSettings", () => {
  test("falls back to defaults for missing or invalid options", () => {
    expect(readSettings({})).toEqual(defaults)
    expect(readSettings({ target: "400k", tierMargin: -1 })).toEqual(defaults)
    expect(readSettings({ target: 0 })).toEqual(defaults)
  })

  test("accepts integer token counts", () => {
    expect(readSettings({ target: 300_000, tierMargin: 0 })).toEqual({ target: 300_000, tierMargin: 0 })
  })
})

describe("readSaved", () => {
  test("keeps valid values and drops the rest", () => {
    expect(
      readSaved({
        target: 300_000,
        tierMargin: "12k",
        models: { openai: { "gpt-6.2-sol": 250_000, "gpt-6.2-astra": "off", broken: 5, other: "on" }, empty: {} },
      }),
    ).toEqual({ target: 300_000, models: { openai: { "gpt-6.2-sol": 250_000, "gpt-6.2-astra": "off" } } })
    expect(readSaved([])).toEqual({})
    expect(readSaved(null)).toEqual({})
  })
})

describe("applyChanges", () => {
  const saved = { target: 300_000, models: { openai: { "gpt-6.2-sol": 250_000 } } }

  test("sets, keeps and removes values", () => {
    expect(applyChanges(saved, { tierMargin: 8_000, models: { anthropic: { "claude-opus-5-5": "off" } } })).toEqual({
      target: 300_000,
      tierMargin: 8_000,
      models: { openai: { "gpt-6.2-sol": 250_000 }, anthropic: { "claude-opus-5-5": "off" } },
    })
    expect(applyChanges(saved, { target: null, models: { openai: { "gpt-6.2-sol": null } } })).toEqual({})
  })

  test("does not change the settings it was given", () => {
    applyChanges(saved, { models: { openai: { "gpt-6.2-sol": null } } })
    expect(saved.models.openai["gpt-6.2-sol"]).toBe(250_000)
  })
})

describe("compactionPoint", () => {
  test("keeps opencode's default reserve without a buffer", () => {
    expect(compactionPoint({ context: 1_000_000, input: 470_588 })).toBe(400_000)
    expect(compactionPoint({ context: 200_000 })).toBe(170_000)
  })

  test("applies a percentage or token buffer to the input window", () => {
    expect(compactionPoint({ context: 1_000_000 }, "50%")).toBe(500_000)
    expect(compactionPoint({ context: 1_000_000, input: 600_000 }, 100_000)).toBe(500_000)
  })

  test("ignores a buffer that leaves no room", () => {
    expect(compactionPoint({ context: 200_000 }, 500_000)).toBe(170_000)
  })

  test("is 0 when the window is unknown", () => {
    expect(compactionPoint({ context: 0 })).toBe(0)
  })
})
