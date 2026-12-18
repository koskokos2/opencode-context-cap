import { describe, expect, test } from "bun:test"
import { applyChanges, ceiling, compactionPoint, defaults, inputFor, plan, readSaved, readSettings, type Sizing } from "../src/cap.ts"
import { activeRows, meterCaps } from "../src/rpc.ts"

const flat = (context: number, input?: number): Sizing => ({ limit: { context, input }, cost: [{}] })

const tiered = (context: number, input: number, ...tiers: number[]): Sizing => ({
  limit: { context, input },
  cost: [{}, ...tiers.map((size) => ({ tier: { size } }))],
})

describe("plan", () => {
  test("defers to earlier GPT and Claude caps even with a lower fallback or price step", () => {
    const settings = { ...defaults, target: 150_000 }
    for (const [model, source, point] of [
      [flat(400_000, 272_000), { context: 1_050_000, input: 922_000 }, 231_200],
      [tiered(628_000, 500_000, 272_000), { context: 1_050_000, input: 922_000 }, 425_000],
      [flat(432_000), { context: 1_000_000 }, 367_200],
    ] as const) {
      const result = plan(model, settings, undefined, source)
      expect(result).toMatchObject({ reason: "opencode", native: point, ceiling: point })
      expect(result.input).toBeUndefined()
    }
  })

  test("only an explicit per-model override can raise an existing cap", () => {
    const model = flat(628_000, 500_000)
    const source = { context: 1_050_000, input: 922_000 }
    expect(plan(model, defaults, 300_000, source)).toMatchObject({
      reason: "override", original: 922_000, window: 500_000, native: 425_000, ceiling: 300_000,
    })
    expect(plan(model, defaults, 600_000, source)).toMatchObject({
      reason: "override", original: 922_000, window: 500_000, ceiling: 600_000, input: 705_882,
    })
    for (const override of ["off", 425_000, 900_000] as const) {
      expect(plan(model, defaults, override, source).input).toBeUndefined()
    }
    expect(plan(model, defaults, undefined, model.limit).reason).toBe("target")
  })

  test("raising a reduced window restores room for the reply and updates the meter", () => {
    const model = { limit: { input: 272_000, context: 400_000, output: 128_000 }, cost: [] }
    const source = { input: 922_000, context: 1_050_000 }
    const raised = plan(model, defaults, 425_000, source)
    expect(raised).toMatchObject({
      window: 272_000, original: 922_000, input: 500_000, context: 628_000,
      native: 231_200, ceiling: 425_000, reason: "override",
    })
    const row = { ...raised, providerID: "example", modelID: "large", name: "Large" }
    const catalog = (context: number) => [{ providerID: "example", id: "large", limit: { input: 500_000, context } }]
    expect(meterCaps(activeRows([row], catalog(628_000)))).toEqual([
      { providerID: "example", modelID: "large", input: 500_000 },
    ])
    const overridden = activeRows([row], catalog(400_000))
    expect(overridden[0]).toMatchObject({ reason: "config", ceiling: 340_000 })
    expect(overridden[0]).not.toHaveProperty("context")
    expect(meterCaps(overridden)).toEqual([])
    expect(plan(model, defaults, 425_000)).not.toHaveProperty("input")
    expect(plan(model, defaults, 425_000, { context: 450_000, input: 922_000 })).not.toHaveProperty("input")
    expect(plan(model, defaults, 425_000, { context: 510_000 })).toMatchObject({ input: 500_000, context: 510_000 })
    expect(plan(model, defaults, 783_700, source)).toMatchObject({ input: 922_000, context: 1_050_000 })
    expect(plan(model, defaults, 783_701, source)).not.toHaveProperty("input")
    expect(plan(model, defaults, 200_000, source)).not.toHaveProperty("context")
    expect(plan(flat(1_050_000, 272_000), defaults, 425_000, source)).not.toHaveProperty("context")
  })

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

describe("active caps", () => {
  test("the meter only gets caps still in effect for the final chat catalog", () => {
    const large = flat(1_000_000)
    const base = { name: "Large", modelID: "large" }
    const plans = [
      { ...base, providerID: "fallback", ...plan(large, defaults) },
      { ...base, providerID: "config", ...plan(large, defaults) },
      { ...base, providerID: "hidden", ...plan(large, defaults) },
      { ...base, providerID: "native", ...plan(flat(432_000), defaults, undefined, large.limit) },
      { ...base, providerID: "custom", ...plan(flat(432_000), defaults, 250_000, large.limit) },
      { ...base, providerID: "off", ...plan(large, defaults, "off") },
    ]
    const rows = activeRows(plans, [
      { providerID: "fallback", id: "large", limit: { context: 1_000_000, input: 470_588 } },
      { providerID: "config", id: "large", limit: { context: 200_000, input: 470_588 } },
      { providerID: "native", id: "large", limit: { context: 432_000 } },
      { providerID: "custom", id: "large", limit: { context: 432_000, input: 294_118 } },
      { providerID: "off", id: "large", limit: large.limit },
    ])
    expect(rows).toHaveLength(5)
    expect(rows[1]).toMatchObject({ reason: "config", window: 200_000, ceiling: 170_000 })
    expect(meterCaps(rows)).toEqual([
      { providerID: "fallback", modelID: "large", input: 470_588 },
      { providerID: "custom", modelID: "large", input: 294_118 },
    ])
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
