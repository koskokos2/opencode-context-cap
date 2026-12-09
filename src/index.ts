import type { Plugin } from "@opencode/plugin"
import { inputCap, readSettings } from "./cap.ts"

const plugin: Plugin.Plugin = {
  id: "context-cap",
  setup: async (ctx) => {
    const settings = readSettings(ctx.options)
    await ctx.model.transform((editor) => {
      for (const model of editor.list()) {
        const input = inputCap(model, settings)
        if (input === undefined) continue
        editor.update(model.providerID, model.id, (draft) => {
          draft.limit.input = input
        })
      }
    })
  },
}

export default plugin
