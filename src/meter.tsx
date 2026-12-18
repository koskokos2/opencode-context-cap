import { createEffect, createMemo, createSignal, onCleanup, Show } from "solid-js"
import { lastAssistantWithUsage } from "@opencode/client/solid"
import type { MountedSession, Plugin } from "@opencode/plugin/gui"
import { compactionPoint } from "./cap.ts"
import { ContextCap, type MeterCap } from "./rpc.ts"
import { formatPoint, formatTokens } from "./tokens.ts"

const SIZE = 16
// The app's context usage ring draws a 1.5 stroke in a 14-unit box shown at 16px; the same weight here.
const STROKE = (1.5 * SIZE) / 14
// The inner edge of the outline. The fill is drawn under the outline, which covers its corners.
const INSET = STROKE
const INNER = SIZE - 2 * INSET

/** How far the session's context is toward where automatic compaction starts, or undefined when it never starts. */
export function compactionProgress(session: () => MountedSession) {
  const [caps, setCaps] = createSignal<MeterCap[]>([])
  // The app's own context meter loads these lists too; a header that renders first loads them itself.
  createEffect(() => {
    if (!session().server.connected) return
    const [data, ref] = [session().server.data, location(session())]
    if (!data.location.model.list(ref)) void data.location.model.sync(ref).catch(() => undefined)
    if (!data.location.config.list(ref)) void data.location.config.sync(ref).catch(() => undefined)
  })

  createEffect(() => {
    setCaps([])
    const { server } = session()
    const ref = location(session())
    if (!server.connected || !server.data.location.model.list(ref)) return
    let active = true
    onCleanup(() => {
      active = false
    })
    void server.client.rpc(ContextCap)
      .meter({}, { location: ref })
      .then((result) => {
        if (active) setCaps((result as { caps: MeterCap[] }).caps)
      })
      .catch(() => undefined)
  })

  return createMemo(() => {
    const { id } = session()
    if (!id) return
    const [data, ref] = [session().server.data, location(session())]
    const message = lastAssistantWithUsage(
      data.session.message.list(id),
      data.session.get(id)?.revert?.messageID,
    )
    if (!message) return
    const model = last(
      data.location.model.list(ref) ?? [],
      (item) => item.providerID === message.model.providerID && item.id === message.model.id,
    )
    if (!model) return
    const cap = caps().find((item) => item.providerID === model.providerID && item.modelID === model.id)
    if (!cap || cap.input !== model.limit.input) return
    const config = data.location.config.list(ref)
    if (!config) return
    const settings = config.flatMap((entry) =>
      entry.type === "document" && entry.info.compaction ? [entry.info.compaction] : [],
    )
    // Later config files override earlier ones, field by field.
    if (last(settings, (item) => item.auto !== undefined)?.auto === false) return
    const point = compactionPoint(model.limit, last(settings, (item) => item.buffer !== undefined)?.buffer)
    if (!point) return
    const tokens = message.tokens
    const used = tokens.input + tokens.output + tokens.reasoning + tokens.cache.read + tokens.cache.write
    return { used, point, share: Math.min(1, used / point) }
  })
}

function last<T>(items: readonly T[], match: (item: T) => boolean) {
  for (let index = items.length - 1; index >= 0; index--) if (match(items[index]!)) return items[index]
}

function location(session: MountedSession) {
  return session.directory ? { directory: session.directory } : undefined
}

/** An empty square that fills from the bottom as the session nears its compaction point. */
export function CompactionMeter(props: { ctx: Parameters<Plugin.Setup>[0]; session: MountedSession }) {
  const ui = props.ctx.ui
  const progress = compactionProgress(() => props.session)

  return (
    <Show when={progress()}>
      {(current) => {
        const label = () =>
          props.ctx.t("meter.tooltip", {
            used: formatTokens(current().used),
            point: formatPoint(current().point),
            percent: Math.round(current().share * 100),
          })
        const height = () => INNER * current().share
        return (
          <ui.Tooltip value={label()} placement="bottom">
            <span class="context-cap-meter" tabindex="0" role="img" aria-label={label()}>
              <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} fill="none" aria-hidden="true">
                <rect
                  class="context-cap-meter-fill"
                  x={INSET}
                  y={SIZE - INSET - height()}
                  width={INNER}
                  height={height()}
                />
                <rect
                  class="context-cap-meter-outline"
                  x={STROKE / 2}
                  y={STROKE / 2}
                  width={SIZE - STROKE}
                  height={SIZE - STROKE}
                  rx={3}
                  stroke-width={STROKE}
                />
              </svg>
            </span>
          </ui.Tooltip>
        )
      }}
    </Show>
  )
}
