import { describe, expect, test } from "bun:test"
import { progress } from "../gui/progress.js"

const session = {
  modelId: "next",
  usageProviderId: "example",
  usageModelId: "large",
  usage: { input: 100000, output: 5000, reasoning: 1000, cacheRead: 90000, cacheWrite: 4000 },
}
const caps = [
  { providerID: "other", modelID: "large", input: 500000 },
  { providerID: "example", modelID: "large", input: 470588 },
]
const config = (compaction) => ({ type: "document", info: { compaction } })

describe("Desktop 2.6 compaction meter", () => {
  test("uses the last step's provider, capped input and all token counts", () => {
    expect(progress(session, caps, [])).toEqual({ used: 200000, point: 400000, share: 0.5 })
  })

  test("uses the raised input window, excluding the output allowance and compaction reserve", () => {
    const raised = [{ providerID: "example", modelID: "large", input: 500000 }]
    const current = { ...session, usage: { ...session.usage, input: 112500 } }
    expect(progress(current, raised, [])).toEqual({ used: 212500, point: 425000, share: 0.5 })
  })

  test("combines config documents in order and stops filling at the compaction point", () => {
    const entries = [config({ auto: false, buffer: "60%" }), { type: "source" }, config({ auto: true })]
    expect(progress(session, caps, entries)).toEqual({ used: 200000, point: 188235, share: 1 })
    expect(progress(session, caps, [...entries, config({ auto: false })])).toBeUndefined()
  })

  test("waits for usage, a matching model and the location's config", () => {
    expect(progress({}, caps, [])).toBeUndefined()
    expect(progress(session, [caps[0]], [])).toBeUndefined()
    expect(progress(session, [], [])).toBeUndefined()
    expect(progress({ ...session, usageModelId: "native" }, caps, [])).toBeUndefined()
    expect(progress(session, undefined, [])).toBeUndefined()
    expect(progress(session, caps, undefined)).toBeUndefined()
  })
})
