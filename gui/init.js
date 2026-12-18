const plugin = require("@opencode/plugin")
const ui = require("@opencode/ui")
const { formatPoint, formatTokens } = require("./shared")
const { progress } = require("./progress")
const settings = require("./settings")

module.exports = plugin.defineWindow((ctx) => {
  const server = ctx.GetService("Server")
  const sessions = ctx.GetService("Sessions")
  const meter = ctx.GetService("Store").Value("meter", true)
  const changed = ctx.CreateSignal()
  const config = ctx.CreateSignal()
  const locations = new Map()
  function invalidate() {
    locations.clear()
    changed.Fire()
  }
  for (const event of ["model.updated", "plugin.updated"]) {
    server.OnEvent(event, { server: "*" }).Connect(invalidate)
  }
  function refresh() {
    config.Fire()
    invalidate()
  }
  server.OnEvent("config.updated", { server: "*" }).Connect(refresh)
  server.Connected.Connect(refresh)

  // A catalog limit alone can't tell us whose cap it is. Ask once per location
  // and discard replies for locations invalidated while the request was running.
  function capsFor(session) {
    const options = { server: session.serverId, directory: session.directory || undefined }
    const key = JSON.stringify(options)
    if (!locations.has(key)) {
      const entry = { caps: [] }
      locations.set(key, entry)
      task.defer(async () => {
        try {
          const res = await server.RpcAsync("context-cap", "meter", {}, options)
          if (locations.get(key) !== entry || !res.ok || !Array.isArray(res.json?.output?.caps)) return
          entry.caps = res.json.output.caps
          changed.Fire()
        } catch {
          // A remote server may not have Context cap installed.
        }
      })
    }
    return locations.get(key).caps
  }

  settings.register(ctx, server, meter, config)
  ctx.AddSlot({
    id: "meter",
    at: "session.header",
    order: 11,
    render(_view, props) {
      if (!meter.Get() || !props.sessionId || props.active === false) return null
      const session = sessions.Get(props.sessionId)
      if (!session?.usage || !session.usageProviderId || !session.usageModelId) return null

      changed.Version()
      const caps = capsFor(session)
      if (!caps.length) return null
      const location = session.directory ? `?location%5Bdirectory%5D=${server.EncodeUri(session.directory)}` : ""
      const entries = server.Resource("/api/config" + location, config.Version(), false, { server: session.serverId })
      const current = progress(session, caps, entries.json)
      if (!current) return null
      const { used, point, share } = current
      const percentage = Math.round(share * 100)
      const label = `${formatTokens(used)} of ${formatPoint(point)} before compaction (${percentage}%)`
      // Keep the tooltip anchor below the slot root and let Rune redraw it on hover.
      return ui.tooltip({ key: "compaction-tip", side: "bottom", align: "end" }, [
        ui.row({
          key: "compaction-ring", role: "img", label, w: 24, h: 24, align: "center", justify: "center",
        }, [
          ui.progressCircle({
            size: 16, strokeWidth: 2, percentage, track: "border-strong", progress: "status-success",
          }),
        ]),
        ui.text(label, { size: 12 }),
      ])
    },
  })
})
