import type { Plugin } from "@opencode/plugin"
import { applyChanges, effective, plan, readSettings, type Changes, type Saved } from "./cap.ts"
import { activeRows, ContextCap, meterCaps, type CapRow, type CapState } from "./rpc.ts"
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
        // Provider definitions precede all model transforms, including OpenCode's own caps.
        const source = editor.provider.get(model.providerID)?.models.get(model.id)
        const result = plan(model, settings, override, source?.limit)
        if (result.input !== undefined)
          editor.update(model.providerID, model.id, (draft) => {
            draft.limit.input = result.input
            if (result.context !== undefined) draft.limit.context = result.context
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

    const rows = async () => {
      // A list read replays invalidated transforms before we inspect their plans.
      const catalog = await ctx.model.list()
      return activeRows(models, catalog.data)
    }
    const state = async (): Promise<CapState> => ({
      file,
      configured,
      saved: {
        ...(saved.target !== undefined && { target: saved.target }),
        ...(saved.tierMargin !== undefined && { tierMargin: saved.tierMargin }),
      },
      models: await rows(),
    })

    const registration = await ctx.rpc.register(ContextCap, {
      state,
      meter: async () => ({ caps: meterCaps(await rows()) }),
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
