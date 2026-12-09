import { createEffect, createMemo, createSignal, For, on, Show } from "solid-js"
import { Plugin, SettingsPage, Style } from "@opencode/plugin/gui"
import { MIN_CEILING, type Changes, type Override } from "./cap.ts"
import { ContextCap, type CapRow, type CapState } from "./rpc.ts"
import { formatTokens, parseOverride, parseTokens } from "./tokens.ts"

const css = `
.context-cap-control { display: flex; align-items: center; gap: 6px; }
.context-cap-field { width: 96px; }
.context-cap-search { width: 200px; }
`

export default Plugin.define({
  setup(ctx) {
    ctx.add(Style, css)
    ctx.add(SettingsPage, {
      id: "context-cap",
      title: "Context cap",
      icon: "sliders",
      entries: [
        {
          id: "context-cap-target",
          title: "Compaction point",
          description: "Context size at which automatic compaction starts",
          keywords: "context compaction compact cap limit window tokens target",
        },
        {
          id: "context-cap-margin",
          title: "Price step margin",
          description: "Distance kept below a model's long-context price step",
          keywords: "price tier step margin long context cost",
        },
        {
          id: "context-cap-models",
          title: "Per-model compaction",
          description: "See and override where each model compacts",
          keywords: "model override compaction cap off window",
        },
      ],
      render: () => <Page ctx={ctx} />,
    })
  },
})

type Context = Parameters<Plugin.Setup>[0]

function Page(props: { ctx: Context }) {
  const ui = props.ctx.ui
  const server = () =>
    props.ctx.servers
      .list()
      .map((id) => props.ctx.servers.get(id))
      .find((ref) => ref?.builtin)
  const [state, setState] = createSignal<CapState>()
  const [error, setError] = createSignal<string>()
  const [busy, setBusy] = createSignal(false)
  const [query, setQuery] = createSignal("")
  const [all, setAll] = createSignal(false)

  const call = async (run: (rpc: ReturnType<typeof rpcOf>) => Promise<unknown>) => {
    const ref = server()
    if (!ref) return setError("The desktop app's own server isn't connected yet.")
    setBusy(true)
    try {
      setState((await run(rpcOf(ref.client))) as CapState)
      setError(undefined)
    } catch (cause) {
      setError(`The context-cap server plugin didn't answer: ${describeError(cause)}`)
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
    <ui.SettingsLayout
      title="Context cap"
      description="Where opencode starts automatic compaction for each model. Values accept 400k, 1.2m or 400000; leave a field empty to use the default."
    >
      <Show when={error()}>{(message) => <ui.SettingsSection>{<ui.SettingsRow title={message()} />}</ui.SettingsSection>}</Show>
      <Show when={state()}>
        {(current) => (
          <>
            <ui.SettingsSection
              title="Defaults"
              footer={<span>Saved in {current().file}. Edits there apply without a restart.</span>}
            >
              <ui.SettingsRow
                id="context-cap-target"
                title="Compaction point"
                description={`Compact once the context reaches this size. From your config: ${formatTokens(current().configured.target)}.`}
              >
                <TokenField
                  ui={ui}
                  label="Compaction point"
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
                title="Price step margin"
                description={`For models that charge more past a context size, compact this far below that size. From your config: ${formatTokens(current().configured.tierMargin)}.`}
              >
                <TokenField
                  ui={ui}
                  label="Price step margin"
                  value={current().saved.tierMargin}
                  placeholder={formatTokens(current().configured.tierMargin)}
                  parse={parseTokens}
                  disabled={busy()}
                  onSave={(tierMargin) => save({ tierMargin })}
                />
              </ui.SettingsRow>
            </ui.SettingsSection>
            <ui.SettingsSection
              title="Models"
              footer={<span>Type a compaction point to override a model, or off to leave it at opencode's default.</span>}
            >
              <ui.SettingsRow
                id="context-cap-models"
                title="Find a model"
                description={all() ? "Showing every model." : "Showing models the plugin caps or you override."}
              >
                <div class="context-cap-control">
                  <ui.TextInput
                    class="context-cap-search"
                    type="search"
                    label="Find a model"
                    placeholder="Name or provider"
                    value={query()}
                    onInput={setQuery}
                  />
                  <ui.Switch label="Show all models" checked={all()} onChange={setAll} />
                </div>
              </ui.SettingsRow>
              <For each={rows()} fallback={<ui.SettingsRow title="No models match." />}>
                {(row) => (
                  <ui.SettingsRow title={row.name} description={describe(row)}>
                    <TokenField
                      ui={ui}
                      label={`Compaction point for ${row.name}`}
                      value={row.override}
                      placeholder={row.ceiling ? formatTokens(row.ceiling) : "—"}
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
  ui: Context["ui"]
  label: string
  value: T | undefined
  placeholder: string
  parse: (text: string) => T | undefined
  disabled: boolean
  onSave: (value: T | null) => void
}) {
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
      <props.ui.TextInput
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
        <props.ui.Button size="small" variant="ghost-muted" disabled={props.disabled} onClick={() => props.onSave(null)}>
          Reset
        </props.ui.Button>
      </Show>
    </div>
  )
}

function describe(row: CapRow) {
  const window = row.window ? `window ${formatTokens(row.window)}` : "window unknown"
  const head = `${row.providerID} · ${window}`
  const native = formatTokens(row.native)
  const at = formatTokens(row.ceiling)
  switch (row.reason) {
    case "target":
      return `${head} · compacts at ${at} instead of ${native}`
    case "tier":
      return `${head} · compacts at ${at}, below the ${formatTokens(row.tier ?? 0)} price step, instead of ${native}`
    case "override":
      return `${head} · compacts at ${at}, your override`
    case "off":
      return `${head} · cap off, compacts at ${at}`
    case "model":
      return row.override === undefined
        ? `${head} · compacts at ${at}, already below the cap`
        : `${head} · compacts at ${at}: the override is past the model's own compaction point`
    case "unknown":
      return `${head} · opencode doesn't compact it automatically`
  }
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
