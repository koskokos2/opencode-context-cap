import { describe, expect, test } from "bun:test"
import { formatPoint, formatTokens, parseOverride, parseTokens } from "../src/tokens.ts"

describe("formatTokens", () => {
  test("preserves exact compaction points in the model list", () => {
    expect(formatPoint(367_200)).toBe("367.2k")
    expect(formatPoint(425_000)).toBe("425k")
    expect(formatPoint(231_200)).toBe("231.2k")
  })

  test("shortens to k and M", () => {
    expect(formatTokens(950)).toBe("950")
    expect(formatTokens(470_588)).toBe("471k")
    expect(formatTokens(1_000_000)).toBe("1M")
    expect(formatTokens(1_048_576)).toBe("1.05M")
  })
})

describe("parseTokens", () => {
  test("reads plain, separated and suffixed counts", () => {
    expect(parseTokens("400000")).toBe(400_000)
    expect(parseTokens("400_000")).toBe(400_000)
    expect(parseTokens(" 400K ")).toBe(400_000)
    expect(parseTokens("1.2m")).toBe(1_200_000)
  })

  test("rejects anything else", () => {
    expect(parseTokens("")).toBeUndefined()
    expect(parseTokens("-5")).toBeUndefined()
    expect(parseTokens("lots")).toBeUndefined()
  })
})

describe("parseOverride", () => {
  test("reads off and compaction points at or above the minimum", () => {
    expect(parseOverride("OFF")).toBe("off")
    expect(parseOverride("300k")).toBe(300_000)
    expect(parseOverride("10k")).toBeUndefined()
  })
})
