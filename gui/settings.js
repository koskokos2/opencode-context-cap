const ui = require("@opencode/ui")
const { compactionPoint, formatPoint, formatTokens, parseTokens, parseOverride, MIN_CEILING } = require("./shared")
const { compaction } = require("./progress")

const entries = [
  { id: "target", title: "Compaction point", keywords: "context window limit tokens" },
  { id: "tierMargin", title: "Price step margin" },
  { id: "meter", title: "Compaction meter", keywords: "session header" },
  { id: "models", title: "Find a model", keywords: "provider override" },
]

/**
 * @param {WindowContext} ctx
 * @param {ServerService} server
 * @param {StoreValue<boolean>} meter
 */
function register(ctx, server, meter, config) {
  const changed = ctx.CreateSignal()
  const search = ctx.CreateEditor("")
  const fields = new Map()
  let state
  let busy = false
  let error = ""
  let all = true
  let stale = true

  // The settings file belongs to Desktop's own server, even on a remote tab.
  async function call(method, input) {
    if (busy) return
    busy = true
    changed.Fire()
    try {
      const res = await server.RpcAsync("context-cap", method, input, { server: "local" })
      if (!res.ok || !res.json?.output) {
        error = res.error || `Server returned HTTP ${res.status}`
        return
      }
      state = res.json.output
      error = ""
    } catch (cause) {
      error = String(cause)
    } finally {
      busy = false
      changed.Fire()
    }
  }

  function invalidate() {
    stale = true
    changed.Fire()
  }
  server.OnEvent("model.updated", { server: "local" }).Connect(invalidate)
  server.OnEvent("plugin.updated", { server: "local" }).Connect(invalidate)

  function control(view, id, value, placeholder, save, disabled = false) {
    let field = fields.get(id)
    if (!field) {
      const editor = ctx.CreateEditor("")
      editor.Changed.Connect(() => changed.Fire())
      field = { editor, value: null }
      fields.set(id, field)
    }
    const editor = field.editor
    if (field.value !== value) {
      field.value = value
      editor.SetText(value == null ? "" : String(value))
    }
    const parse = (text) => {
      if (text.trim() === "") return null
      if (id === "tierMargin") return parseTokens(text)
      if (id !== "target") return parseOverride(text)
      const tokens = parseTokens(text)
      return tokens >= MIN_CEILING ? tokens : undefined
    }
    const controls = [
      ui.field({
        key: `cap-${id}`,
        editor,
        w: 112,
        placeholder,
        invalid: parse(editor.Text()) === undefined,
        disabled: busy || disabled,
        onSubmit: view.Handler((event) => {
          const next = parse(event.text)
          if (next !== undefined && next !== (value ?? null)) return save(next)
        }),
      }),
    ]
    if (value != null) {
      controls.push(ui.button({
        text: "Reset", size: "small", variant: "ghost", disabled: busy,
        onPress: view.Handler(() => save(null)),
      }))
    }
    return ui.row({ align: "center", gap: 4 }, controls)
  }

  function page(view, version, policy) {
    const sections = [
      ui.settingsList({ key: "header", title: "Session header" }, [
        ui.settingsRow({
          id: "meter", title: "Compaction meter",
          description: "Show progress toward compaction when Context cap changes the model’s limit.",
        }, ui.switch({
          checked: meter.Get(),
          onChange: view.Handler((event) => meter.Set(event.checked)),
        })),
      ]),
    ]
    if (error) {
      sections.push(ui.settingsRow({
        id: "error", title: "Couldn’t reach the Context cap plugin", description: error,
      }, ui.button({ text: "Retry", disabled: busy, onPress: view.Handler(invalidate) })))
    }
    if (!state) {
      if (!error) sections.push(ui.text("Loading models…", { color: "text-weak" }))
      return ui.col({ w: "full", gap: 16 }, sections)
    }
    const configured = state.configured
    if (!policy.auto || policy.buffer != null) {
      sections.push(ui.text(policy.auto
        ? `OpenCode’s ${policy.buffer} buffer changes the compaction points shown below.`
        : "Automatic compaction is disabled in OpenCode.", { color: "text-weak" }))
    }
    sections.push(ui.settingsList({ key: "defaults", title: "Defaults" }, [
      ui.settingsRow({
        id: "target", title: "Compaction point",
        description: `Fallback for models without an OpenCode cap. Default: ${formatTokens(configured.target)}.`,
      }, control(view, "target", state.saved.target, formatTokens(configured.target), (target) =>
        call("save", { target }))),
      ui.settingsRow({
        id: "tierMargin", title: "Price step margin",
        description: `Keep the fallback this far below the first price increase. Default: ${formatTokens(configured.tierMargin)}.`,
      }, control(view, "tierMargin", state.saved.tierMargin, formatTokens(configured.tierMargin), (tierMargin) =>
        call("save", { tierMargin }))),
    ]))
    sections.push(ui.text(`Saved in ${state.file}`, { color: "text-weak", size: 12 }))
    sections.push(ui.settingsList({ key: "models", title: "Models" }, [
      ui.settingsRow({
        id: "models", title: "Find a model", description: "Set an earlier or later compaction point, or “off” for OpenCode’s limit. Larger windows may cost more.",
      }, ui.field({ key: "search", editor: search, placeholder: "Name or provider", w: 180, clearable: !!search.Text() })),
      ui.settingsRow({
        id: "all", title: "Show all models", description: "Turn off to see only Context cap changes and your overrides.",
      }, ui.switch({
        checked: all,
        onChange: view.Handler((event) => {
          all = event.checked
          changed.Fire()
        }),
      })),
    ]))

    const words = search.Text().trim().toLowerCase().split(/\s+/)
    const rows = state.models.filter((row) => {
      if (!all && row.input == null && row.override == null) return false
      const text = `${row.name} ${row.providerID} ${row.modelID}`.toLowerCase()
      return words.every((word) => text.includes(word))
    }).sort((a, b) => a.providerID.localeCompare(b.providerID) || a.name.localeCompare(b.name))
    const key = (i) => `${rows[i].providerID}/${rows[i].modelID}`
    if (!rows.length) sections.push(ui.text("No models match.", { color: "text-weak" }))
    else sections.push(ui.virtualList({
      w: "full", count: rows.length, estimatedRowHeight: 64, scrollY: false, version, rowKey: key,
      renderRow(i) {
        const row = rows[i]
        const save = (value) => call("save", { models: { [row.providerID]: { [row.modelID]: value } } })
        const point = compactionPoint({ input: row.input ?? row.window }, policy.buffer)
        const placeholder = policy.auto && point ? formatPoint(point) : "—"
        return ui.settingsRow(
          { id: key(i), title: row.name, description: describe(row, policy, point) },
          control(view, key(i), row.override, placeholder, save, row.reason === "unknown"),
        )
      },
    }))
    return ui.col({ w: "full", gap: 16 }, sections)
  }

  ctx.AddSettingsPage({
    id: "context-cap",
    title: "Context cap",
    description: "Use 400k, 1.2m or 400000. Press Enter to save. Clear a field to reset it. Minimum compaction point: 20k.",
    entries,
    render(view) {
      if (stale && !busy) {
        stale = false
        task.defer(() => call("state", {}))
      }
      const target = fields.get("target")?.editor.Version()
      const margin = fields.get("tierMargin")?.editor.Version()
      const entries = server.Resource("/api/config", config.Version(), false, { server: "local" })
      const version = `${changed.Version()}:${search.Version()}:${meter.Version()}:${target}:${margin}:${entries.generation}`
      return view.Memo("settings", version, () => page(view, version, compaction(entries.json ?? [])))
    },
  })
}

function describe(row, policy, point) {
  const at = formatPoint(point)
  const native = formatPoint(compactionPoint({ input: row.window }, policy.buffer))
  const window = row.window ? formatTokens(row.window) : "unknown"
  const limit = row.original && row.reason !== "config"
    ? `OpenCode: ${formatTokens(row.original)} → ${window}`
    : `${window} window`
  const prefix = `${row.providerID} · ${limit}`
  if (!policy.auto) return `${prefix} · automatic compaction disabled`
  if (row.reason === "opencode") return `${prefix} · compacts at ${at}`
  if (row.reason === "config") return `${prefix} · another limit takes precedence, compacts at ${at}`
  if (row.reason === "unknown") return `${prefix} · no automatic compaction`
  if (row.reason === "off") return `${prefix} · cap off, compacts at ${at}`
  if (row.reason === "override") return `${prefix} · your override: ${at} instead of ${native}`
  if (row.reason === "model") {
    const reason = row.override == null ? "model default"
      : row.override === row.native ? "matches OpenCode’s limit"
      : `override exceeds the provider maximum (${formatPoint(compactionPoint({ input: row.original ?? row.window }))})`
    return `${prefix} · compacts at ${at}, ${reason}`
  }
  const tier = row.reason === "tier" ? ` · price step: ${formatTokens(row.tier)}` : ""
  return `${prefix} · Context cap: ${at} instead of ${native}${tier}`
}

module.exports = { register }
