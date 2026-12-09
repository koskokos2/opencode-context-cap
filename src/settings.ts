import { watch } from "node:fs"
import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { basename, dirname, join } from "node:path"
import { readSaved, type Saved } from "./cap.ts"

export function settingsPath(option: unknown) {
  if (typeof option === "string" && option) return option
  return join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "opencode", "context-cap.json")
}

/** Reads the settings file. A missing or unreadable file means no saved settings. */
export async function loadSettings(path: string): Promise<Saved> {
  const text = await readFile(path, "utf8").catch(() => undefined)
  if (text === undefined) return {}
  try {
    return readSaved(JSON.parse(text))
  } catch {
    return {}
  }
}

export async function saveSettings(path: string, saved: Saved) {
  await mkdir(dirname(path), { recursive: true })
  // Written aside and renamed, so a watcher never reads a half-written file.
  const temporary = `${path}.${process.pid}.tmp`
  await writeFile(temporary, `${JSON.stringify(saved, null, 2)}\n`)
  await rename(temporary, path)
}

/**
 * Calls `onChange` after the file is written, by this process or another. Watches the folder, since a rename replaces
 * the file a watch on the file itself would follow.
 */
export async function watchSettings(path: string, onChange: () => void) {
  await mkdir(dirname(path), { recursive: true })
  const name = basename(path)
  let timer: ReturnType<typeof setTimeout> | undefined
  const watcher = watch(dirname(path), (_event, file) => {
    if (file !== name) return
    clearTimeout(timer)
    timer = setTimeout(onChange, 100)
  })
  return () => {
    clearTimeout(timer)
    watcher.close()
  }
}
