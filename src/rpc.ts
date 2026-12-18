import type { Rpc } from "@opencode/plugin/rpc"
import type { Override, Plan, Settings } from "./cap.ts"
import { ceiling, inputWindow, MIN_CEILING, type Limit } from "./cap.ts"

export interface CapRow extends Plan {
  readonly providerID: string
  readonly modelID: string
  readonly name: string
  readonly override?: Override
}

export interface CapState {
  /** The settings file the page edits. */
  readonly file: string
  /** The plugin options from the opencode config, with defaults filled in. */
  readonly configured: Settings
  /** What the settings file sets, which replaces `configured`. */
  readonly saved: Partial<Settings>
  readonly models: readonly CapRow[]
}

export interface MeterCap {
  readonly providerID: string
  readonly modelID: string
  readonly input: number
}

/** Compare our plan with the final chat catalog, after per-model config overrides. */
export function activeRows(
  plans: readonly CapRow[],
  catalog: readonly { providerID: string; id: string; limit: Limit }[],
): CapRow[] {
  const windows = new Map(catalog.map((model) => [`${model.providerID}\0${model.id}`, inputWindow(model.limit)]))
  return plans.flatMap((row) => {
    const window = windows.get(`${row.providerID}\0${row.modelID}`)
    if (window === undefined) return []
    if (window === (row.input ?? row.window)) return [row]
    const { input, context, ...rest } = row
    return [{ ...rest, window, ceiling: ceiling(window), reason: "config" as const }]
  })
}

export function meterCaps(rows: readonly CapRow[]): MeterCap[] {
  return rows.flatMap(({ providerID, modelID, input }) => input ? [{ providerID, modelID, input }] : [])
}

const nullableCeiling = { anyOf: [{ type: "integer", minimum: MIN_CEILING }, { type: "null" }] }
const nullableTokens = { anyOf: [{ type: "integer", minimum: 0 }, { type: "null" }] }
const override = {
  anyOf: [{ type: "integer", minimum: MIN_CEILING }, { type: "string", enum: ["off"] }, { type: "null" }],
}

export const ContextCap = {
  id: "context-cap",
  methods: {
    meter: {
      input: { type: "object", properties: {}, additionalProperties: false },
      output: { type: "object" },
    },
    state: {
      input: { type: "object", properties: {}, additionalProperties: false },
      output: { type: "object" },
    },
    save: {
      input: {
        type: "object",
        properties: {
          target: nullableCeiling,
          tierMargin: nullableTokens,
          models: {
            type: "object",
            additionalProperties: { type: "object", additionalProperties: override },
          },
        },
        additionalProperties: false,
      },
      output: { type: "object" },
    },
  },
  events: {},
} satisfies Rpc.PortableDefinition
