import { createEffect, createMemo, createSignal, For, on, Show } from "solid-js"
import { Schema } from "effect"
import { Plugin, SettingsPage, Slot, Store, Style } from "@opencode/plugin/gui"
import { MIN_CEILING, type Changes, type Override } from "./cap.ts"
import css from "./gui.css?inline"
import { CompactionMeter } from "./meter.tsx"
import { ContextCap, type CapRow, type CapState } from "./rpc.ts"
import { formatPoint, formatTokens, parseOverride, parseTokens } from "./tokens.ts"

const Prefs = Schema.Struct({ meter: Schema.Boolean })

export default Plugin.define({
  stores: { prefs: Store.global(Prefs, { meter: true }) },
  i18n: {
    en: {
      title: "Context cap",
      description:
        "Where OpenCode starts automatic compaction for each model. Values accept 400k, 1.2m or 400000; leave a field empty to use the default.",
      keywords: "context compaction compact cap limit window tokens",
      unavailable: "OpenCode Desktop's own server isn't connected yet.",
      failed: "The Context cap server plugin didn't answer: {{message}}",
      reset: "Reset",
      "defaults.section": "Defaults",
      "defaults.footer": "Saved in {{file}}. Edits there apply without a restart.",
      target: "Compaction point",
      "target.description": "Fallback for models without an OpenCode cap. Default: {{value}}.",
      "target.search": "Context size at which automatic compaction starts.",
      margin: "Price step margin",
      "margin.description":
        "Keep the fallback this far below the first price increase. Default: {{value}}.",
      "margin.search": "Distance kept below a model's long-context price step.",
      "models.section": "Models",
      "models.footer": "Type a compaction point to override a model, or off to leave it at OpenCode's default.",
      "models.find": "Find a model",
      "models.findPlaceholder": "Name or provider",
      "models.search": "See and override where each model compacts.",
      "models.all": "Show all models",
      "models.showingAll": "Showing every model.",
      "models.showingCapped": "Showing models the plugin caps or you override.",
      "models.none": "No models match.",
      "model.label": "Compaction point for {{model}}",
      "model.window": "window {{window}}",
      "model.reduced": "OpenCode: {{original}} → {{window}}",
      "model.windowUnknown": "window unknown",
      "reason.target": "Context cap: {{at}} instead of {{native}}",
      "reason.opencode": "compacts at {{at}}",
      "reason.config": "another limit takes precedence, compacts at {{at}}",
      "reason.tier": "compacts at {{at}}, below the {{tier}} price step, instead of {{native}}",
      "reason.override": "your override: {{at}} instead of {{native}}",
      "reason.off": "cap off, compacts at {{at}}",
      "reason.model": "compacts at {{at}}, model default",
      "reason.modelOverride": "compacts at {{at}}, override matches the current limit or exceeds the provider maximum",
      "reason.unknown": "OpenCode doesn't compact it automatically",
      "header.section": "Session header",
      meter: "Compaction meter",
      "meter.description":
        "Show progress toward compaction when Context cap changes the model’s limit.",
      "meter.search": "Show progress toward automatic compaction in the session header.",
      "meter.tooltip": "{{used}} of {{point}} before compaction ({{percent}}%)",
    },
  },
  setup(ctx) {
    ctx.add(Style, css)
    const prefs = ctx.stores.prefs
    ctx.add(Slot, {
      at: "session.header",
      // Right after the app's context usage button.
      order: 11,
      render: (input) => (
        <Show when={prefs.value.meter}>
          <CompactionMeter ctx={ctx} session={input.session} />
        </Show>
      ),
    })
    ctx.add(SettingsPage, {
      id: "context-cap",
      icon: "sliders",
      get title() {
        return ctx.t("title")
      },
      get entries() {
        return [
          { id: "context-cap", title: ctx.t("title"), description: ctx.t("description"), keywords: ctx.t("keywords") },
          { id: "context-cap-target", title: ctx.t("target"), description: ctx.t("target.search") },
          { id: "context-cap-margin", title: ctx.t("margin"), description: ctx.t("margin.search") },
          { id: "context-cap-models", title: ctx.t("models.find"), description: ctx.t("models.search") },
          { id: "context-cap-meter", title: ctx.t("meter"), description: ctx.t("meter.search") },
        ]
      },
      render: () => (
        <Page
          ctx={ctx}
          meter={prefs.value.meter}
          onMeter={(meter) => prefs.update((draft) => void (draft.meter = meter))}
        />
      ),
    })
  },
})

type Context = Parameters<Plugin.Setup>[0]

function Page(props: { ctx: Context; meter: boolean; onMeter: (meter: boolean) => void }) {
  const ui = props.ctx.ui
  const t = props.ctx.t
  const server = () =>
    props.ctx.servers
      .list()
      .map((id) => props.ctx.servers.get(id))
      .find((ref) => ref?.builtin)
  const [state, setState] = createSignal<CapState>()
  const [error, setError] = createSignal<string>()
  const [busy, setBusy] = createSignal(false)
  const [query, setQuery] = createSignal("")
  const [all, setAll] = createSignal(true)

  const call = async (run: (rpc: ReturnType<typeof rpcOf>) => Promise<unknown>) => {
    const ref = server()
    if (!ref) return setError(t("unavailable"))
    setBusy(true)
    try {
      setState((await run(rpcOf(ref.client))) as CapState)
      setError(undefined)
    } catch (cause) {
      setError(t("failed", { message: describeError(cause) }))
    } finally {
      setBusy(false)
    }
  }
  const save = (changes: Changes) => call((rpc) => rpc.save(changes))

  createEffect(on(server, (ref) => ref && void call((rpc) => rpc.state({}))))

  const rows = createMemo(() => {
    const words = query().trim().toLowerCase().split(/\s+/).filter(Boolean)
    return (state()?.models ?? [])
      .filter((row) => all() || row.input !== undefined || row.override !== undefined)
      .filter((row) => {
        const text = `${row.name} ${row.providerID} ${row.modelID}`.toLowerCase()
        return words.every((word) => text.includes(word))
      })
      .sort((a, b) => a.providerID.localeCompare(b.providerID) || a.name.localeCompare(b.name))
  })

  return (
    <ui.SettingsLayout title={t("title")} description={t("description")}>
      <Show when={error()}>
        {(message) => (
          <ui.SettingsSection>
            <ui.SettingsRow title={message()} />
          </ui.SettingsSection>
        )}
      </Show>
      <ui.SettingsSection title={t("header.section")}>
        <ui.SettingsRow id="context-cap-meter" title={t("meter")} description={t("meter.description")}>
          <ui.Switch label={t("meter")} hideLabel checked={props.meter} onChange={props.onMeter} />
        </ui.SettingsRow>
      </ui.SettingsSection>
      <Show when={state()}>
        {(current) => (
          <>
            <ui.SettingsSection
              title={t("defaults.section")}
              footer={<span>{t("defaults.footer", { file: current().file })}</span>}
            >
              <ui.SettingsRow
                id="context-cap-target"
                title={t("target")}
                description={t("target.description", { value: formatTokens(current().configured.target) })}
              >
                <TokenField
                  ctx={props.ctx}
                  label={t("target")}
                  value={current().saved.target}
                  placeholder={formatTokens(current().configured.target)}
                  parse={(text) => {
                    const tokens = parseTokens(text)
                    return tokens !== undefined && tokens >= MIN_CEILING ? tokens : undefined
                  }}
                  disabled={busy()}
                  onSave={(target) => save({ target })}
                />
              </ui.SettingsRow>
              <ui.SettingsRow
                id="context-cap-margin"
                title={t("margin")}
                description={t("margin.description", { value: formatTokens(current().configured.tierMargin) })}
              >
                <TokenField
                  ctx={props.ctx}
                  label={t("margin")}
                  value={current().saved.tierMargin}
                  placeholder={formatTokens(current().configured.tierMargin)}
                  parse={parseTokens}
                  disabled={busy()}
                  onSave={(tierMargin) => save({ tierMargin })}
                />
              </ui.SettingsRow>
            </ui.SettingsSection>
            <ui.SettingsSection title={t("models.section")} footer={<span>{t("models.footer")}</span>}>
              <ui.SettingsRow
                id="context-cap-models"
                title={t("models.find")}
                description={t("models.search")}
              >
                <ui.TextInput
                  class="context-cap-search"
                  type="search"
                  label={t("models.find")}
                  placeholder={t("models.findPlaceholder")}
                  value={query()}
                  onInput={setQuery}
                />
              </ui.SettingsRow>
              <ui.SettingsRow
                title={t("models.all")}
                description={all() ? t("models.showingAll") : t("models.showingCapped")}
              >
                <ui.Switch label={t("models.all")} hideLabel checked={all()} onChange={setAll} />
              </ui.SettingsRow>
              <For each={rows()} fallback={<ui.SettingsRow title={t("models.none")} />}>
                {(row) => (
                  <ui.SettingsRow title={row.name} description={describe(t, row)}>
                    <TokenField
                      ctx={props.ctx}
                      label={t("model.label", { model: row.name })}
                      value={row.override}
                      placeholder={row.ceiling ? formatPoint(row.ceiling) : "—"}
                      parse={parseOverride}
                      disabled={busy() || row.reason === "unknown"}
                      onSave={(value) => save({ models: { [row.providerID]: { [row.modelID]: value } } })}
                    />
                  </ui.SettingsRow>
                )}
              </For>
            </ui.SettingsSection>
          </>
        )}
      </Show>
    </ui.SettingsLayout>
  )
}

/** A token field that saves on Enter, with a reset button while it holds a saved value. */
function TokenField<T extends Override>(props: {
  ctx: Context
  label: string
  value: T | undefined
  placeholder: string
  parse: (text: string) => T | undefined
  disabled: boolean
  onSave: (value: T | null) => void
}) {
  const ui = props.ctx.ui
  const [draft, setDraft] = createSignal(show(props.value))
  createEffect(on(() => props.value, (value) => setDraft(show(value)), { defer: true }))
  const invalid = () => draft().trim() !== "" && props.parse(draft()) === undefined
  const submit = (text: string) => {
    const value = text.trim() === "" ? null : props.parse(text)
    if (value === undefined || value === (props.value ?? null)) return
    props.onSave(value)
  }
  return (
    <div class="context-cap-control">
      <ui.TextInput
        class="context-cap-field"
        label={props.label}
        placeholder={props.placeholder}
        value={draft()}
        invalid={invalid()}
        disabled={props.disabled}
        onInput={setDraft}
        onSubmit={submit}
      />
      <Show when={props.value !== undefined}>
        <ui.Button size="small" variant="ghost-muted" disabled={props.disabled} onClick={() => props.onSave(null)}>
          {props.ctx.t("reset")}
        </ui.Button>
      </Show>
    </div>
  )
}

function describe(t: Context["t"], row: CapRow) {
  const window = row.original && row.reason !== "config"
    ? t("model.reduced", { original: formatTokens(row.original), window: formatTokens(row.window) })
    : row.window ? t("model.window", { window: formatTokens(row.window) }) : t("model.windowUnknown")
  const values = {
    at: formatPoint(row.ceiling),
    native: formatPoint(row.native),
    tier: formatTokens(row.tier ?? 0),
  }
  const reason =
    row.reason === "model" && row.override !== undefined ? "reason.modelOverride" : `reason.${row.reason}`
  return `${row.providerID} · ${window} · ${t(reason, values)}`
}

function show(value: Override | undefined) {
  if (value === undefined) return ""
  return value === "off" ? "off" : formatTokens(value)
}

function rpcOf(client: NonNullable<ReturnType<Context["servers"]["get"]>>["client"]) {
  return client.rpc(ContextCap)
}

function describeError(cause: unknown) {
  if (typeof cause === "object" && cause !== null && "message" in cause && typeof cause.message === "string")
    return cause.message
  return String(cause)
}
