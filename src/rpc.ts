import type { Rpc } from "@opencode/plugin/rpc"
import type { Override, Plan, Settings } from "./cap.ts"
import { MIN_CEILING } from "./cap.ts"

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

const nullableCeiling = { anyOf: [{ type: "integer", minimum: MIN_CEILING }, { type: "null" }] }
const nullableTokens = { anyOf: [{ type: "integer", minimum: 0 }, { type: "null" }] }
const override = {
  anyOf: [{ type: "integer", minimum: MIN_CEILING }, { type: "string", enum: ["off"] }, { type: "null" }],
}

export const ContextCap = {
  id: "context-cap",
  methods: {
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
