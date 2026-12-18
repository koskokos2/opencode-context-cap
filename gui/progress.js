const { compactionPoint } = require("./shared")

function compaction(entries) {
  let auto = true
  let buffer
  for (const entry of entries) {
    if (entry.type !== "document" || !entry.info.compaction) continue
    auto = entry.info.compaction.auto ?? auto
    buffer = entry.info.compaction.buffer ?? buffer
  }
  return { auto, buffer }
}

/**
 * Use the model of the last measured step, even after the user switches models.
 * @param {Session} session
 * @param {{providerID:string, modelID:string, input:number}[]} caps
 */
function progress(session, caps, entries) {
  const u = session.usage
  if (!u || !caps || !entries) return
  const cap = caps.find((row) => row.providerID === session.usageProviderId && row.modelID === session.usageModelId)
  if (!cap) return
  const { auto, buffer } = compaction(entries)
  if (!auto) return

  const point = compactionPoint({ input: cap.input }, buffer)
  if (!point) return
  const used = u.input + u.output + u.reasoning + u.cacheRead + u.cacheWrite
  return { used, point, share: Math.min(1, used / point) }
}

module.exports = { compaction, progress }
