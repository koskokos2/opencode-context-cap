import { expect, test } from "bun:test"
import { Host as electron } from "@opencode/plugin/host"
import { Host as rune } from "@opencode/plugin-rune/host"
import plugin from "../src/index.ts"
import { ContextCap } from "../src/rpc.ts"

const root = new URL("../", import.meta.url)

test("the package exports the OpenCode 2.6 manifest, server and RPC", async () => {
  const gui = import.meta.resolve("opencode-context-cap/gui-experimental")
  expect(gui).toBe(new URL("gui/plugin.toml", root).href)
  const manifest = Bun.TOML.parse(await Bun.file(new URL(gui)).text())
  expect(manifest).toMatchObject({ id: plugin.id, capabilities: ["server-write"] })
  expect(await Bun.file(new URL("gui/init.js", root)).exists()).toBe(true)
  expect(await rune.load(import.meta.resolve("opencode-context-cap"))).toMatchObject({ default: plugin })
  expect(await rune.load(import.meta.resolve("opencode-context-cap/rpc"))).toMatchObject({ ContextCap })
})

test("OpenCode 2.5 loads the same server and RPC alongside the Solid GUI in dist", async () => {
  expect(await Bun.file(new URL("dist/gui-experimental.cjs", root)).exists()).toBe(true)
  expect(await electron.load(new URL("dist/index.ts", root).href)).toMatchObject({ default: plugin })
  expect(await electron.load(new URL("dist/rpc.ts", root).href)).toMatchObject({ ContextCap })
  expect(await electron.load(import.meta.resolve("opencode-context-cap"))).toMatchObject({ default: plugin })
})
