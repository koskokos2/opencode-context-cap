import { afterEach, describe, expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { loadSettings, saveSettings, watchSettings } from "../src/settings.ts"

const folders: string[] = []
const folder = async () => {
  const path = await mkdtemp(join(tmpdir(), "context-cap-"))
  folders.push(path)
  return path
}

afterEach(async () => {
  await Promise.all(folders.splice(0).map((path) => rm(path, { recursive: true, force: true })))
})

describe("settings file", () => {
  test("round-trips saved settings", async () => {
    const file = join(await folder(), "nested", "context-cap.json")
    const saved = { target: 300_000, models: { openai: { "gpt-6.2-sol": "off" as const } } }
    await saveSettings(file, saved)
    expect(await loadSettings(file)).toEqual(saved)
  })

  test("reads a missing or malformed file as no settings", async () => {
    const dir = await folder()
    expect(await loadSettings(join(dir, "missing.json"))).toEqual({})
    await writeFile(join(dir, "broken.json"), "{ not json")
    expect(await loadSettings(join(dir, "broken.json"))).toEqual({})
  })

  test("reports a save to the watched file", async () => {
    const file = join(await folder(), "context-cap.json")
    const changed = Promise.withResolvers<void>()
    const stop = await watchSettings(file, () => changed.resolve())
    await saveSettings(file, { target: 300_000 })
    await changed.promise
    stop()
  })
})
