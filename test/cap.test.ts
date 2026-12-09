import { describe, expect, test } from "bun:test"
import { defaults, inputCap, readSettings } from "../src/cap.ts"

const flat = (context: number, input?: number) => ({
  limit: { context, input, output: 128_000 },
  cost: [{ input: 4, output: 20, cache: { read: 0.2, write: 5 } }],
})

const tiered = (context: number, input: number, tier: number) => ({
  limit: { context, input, output: 128_000 },
  cost: [
    { input: 2, output: 10, cache: { read: 0.1, write: 2.5 } },
    { tier: { type: "context" as const, size: tier }, input: 4, output: 15, cache: { read: 0.2, write: 5 } },
  ],
})

describe("inputCap", () => {
  test("caps a 1M model with flat pricing so it compacts at the target", () => {
    expect(inputCap(flat(1_000_000), defaults)).toBe(470_588)
    expect(inputCap(flat(1_048_576), defaults)).toBe(470_588)
  })

  test("caps a tiered model below its first context price tier", () => {
    expect(inputCap(tiered(1_050_000, 922_000, 272_000), defaults)).toBe(305_882)
  })

  test("uses the lowest tier when a model has several", () => {
    const model = tiered(1_050_000, 922_000, 500_000)
    model.cost.push({ tier: { type: "context", size: 200_000 }, input: 3, output: 12, cache: { read: 0.1, write: 3 } })
    expect(inputCap(model, defaults)).toBe(221_176)
  })

  test("leaves models whose window already compacts before the target", () => {
    expect(inputCap(flat(200_000), defaults)).toBeUndefined()
    expect(inputCap(flat(470_588), defaults)).toBeUndefined()
  })

  test("leaves models with no known window", () => {
    expect(inputCap(flat(0), defaults)).toBeUndefined()
  })

  test("reads the input limit when it is below the context window", () => {
    expect(inputCap(flat(1_000_000, 400_000), defaults)).toBeUndefined()
    expect(inputCap(flat(1_000_000, 900_000), defaults)).toBe(470_588)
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
