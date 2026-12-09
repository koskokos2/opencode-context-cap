import type { Plugin } from "@opencode/plugin"
import { applyChanges, effective, plan, readSettings, type Changes, type Saved } from "./cap.ts"
import { ContextCap, type CapRow, type CapState } from "./rpc.ts"
import { loadSettings, saveSettings, settingsPath, watchSettings } from "./settings.ts"

const plugin: Plugin.Plugin = {
  id: "context-cap",
  setup: async (ctx) => {
    const configured = readSettings(ctx.options)
    const file = settingsPath(ctx.options.file)
    let saved: Saved = await loadSettings(file)
    let models: CapRow[] = []

    await ctx.model.transform((editor) => {
      const settings = effective(configured, saved)
      models = editor.list().flatMap((model) => {
        const override = saved.models?.[model.providerID]?.[model.id]
        const result = plan(model, settings, override)
        if (result.input !== undefined)
          editor.update(model.providerID, model.id, (draft) => {
            draft.limit.input = result.input
          })
        if (!model.enabled) return []
        return [
          {
            ...result,
            providerID: model.providerID,
            modelID: model.id,
            name: model.name,
            ...(override !== undefined && { override }),
          },
        ]
      })
    })

    // opencode runs a copy of this plugin per open directory; the file is how a change made in one reaches the rest.
    const stopWatching = await watchSettings(file, () => {
      void loadSettings(file).then((next) => {
        saved = next
        return ctx.model.reload()
      })
    })

    const state = (): CapState => ({
      file,
      configured,
      saved: {
        ...(saved.target !== undefined && { target: saved.target }),
        ...(saved.tierMargin !== undefined && { tierMargin: saved.tierMargin }),
      },
      models,
    })

    const registration = await ctx.rpc.register(ContextCap, {
      state: async () => state(),
      save: async (input) => {
        saved = applyChanges(saved, input as Changes)
        await saveSettings(file, saved)
        await ctx.model.reload()
        return state()
      },
    })

    return async () => {
      stopWatching()
      await registration.dispose()
    }
  },
}

export default plugin
