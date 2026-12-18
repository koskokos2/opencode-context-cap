# Context cap

Context cap keeps OpenCode's built-in limits by default, adds a fallback for large windows, and lets you move compaction earlier or later for individual models.

An uncapped 1M-token window would run until roughly 850k tokens before OpenCode compacts. Context cap brings that down to 400k by default. If OpenCode already reduced the window, its limit wins even when the fallback is lower.

Open **Settings → Context cap** in OpenCode Desktop to see where each model compacts and to override it.

On Desktop 2.6, a second context ring appears in the session header **only when Context cap changes the limit**. It fills as the session approaches compaction and is green in the default themes. Hover for the token count and threshold. Models using OpenCode's defaults keep just the native context ring.

## Install

**OpenCode 2.6:** With the [OpenCode V2 CLI](https://opencode.ai/docs/#cli), run:

```sh
opencode plugin add github:koskokos2/opencode-context-cap#main
```

OpenCode installs the plugin from GitHub and adds it to your global config. There's no build step. Approve **Context cap** in Desktop when prompted. The [GUI](https://opencode.ai/docs/build/plugins/gui) needs `server-write` to read and save settings through the plugin's RPC. You can enable or reload it under **Settings → Extensions → Plugins**.

Keep the plugin in your global config, `~/.config/opencode/opencode.json(c)`. OpenCode Desktop reads its settings page only from there.

If you're switching from a local checkout, remove its path from `plugins` in your global config before running the command.

Because the command follows `main`, OpenCode checks for a new version on startup and every 24 hours, then installs and reloads it. If an update fails to load, the previous version keeps running. Installed without `#main`? Then it stays on that version until you run `opencode plugin update`. To get automatic updates, run `opencode plugin remove github:koskokos2/opencode-context-cap` and add it again with the command above.

### OpenCode 2.5

Desktop 2.5 requires a SolidJS bundle and 2.6 requires a Psychoscript manifest at the same package export. The server cap works on both versions. **For the current features on Desktop 2.5**, use the `dist` directory of a [local checkout](#development).

To stay on the previous version instead, replace `#main` in your existing plugin entry with `#91087514c8aec4c58732184de370d1255bcb113a`, or for a fresh install run:

```sh
opencode plugin add github:koskokos2/opencode-context-cap#91087514c8aec4c58732184de370d1255bcb113a
```

That revision predates automatic detection of built-in caps and the conditional meter. Switch back to `#main` when upgrading to 2.6. Both versions use the same `context-cap.json`.

## How it works

The plugin compares each provider's original input window with the window after OpenCode's earlier model transforms. If the window shrank, the plugin skips both the fallback and the price margin. This works across providers and also respects earlier third-party caps. If a built-in cap is disabled or doesn't apply, the fallback takes over.

With OpenCode's default reserve, these are typical compaction points:

| Model | Compacts at |
| --- | --- |
| Claude with OpenCode's 432k window | 367.2k |
| [ChatGPT](https://opencode.ai/docs/providers#context-limits) with a 272k or 500k input limit | 231.2k or 425k |
| Uncapped 1M model with flat pricing | The fallback, 400k by default. |
| Uncapped model with a price step at 272k | The earlier of the fallback and the price step minus the margin (12k by default), so 260k. |
| A window that already compacts before the target | OpenCode's default. The plugin leaves it alone. |
| Per-model override | The requested point, up to the provider's original input window minus the reserve. `off` restores OpenCode's default and hides the compaction meter. |

## Settings

**Settings → Context cap** lists available chat models and where each compacts. For example, **OpenCode: 922k → 500k** shows the original and reduced input windows. Turn off **Show all models** to see just the models the plugin changes or you override.

- Change the fallback compaction point or the price step margin for models without an existing cap. Leave a field empty to use the value from your config.
- Type a compaction point next to a model to override it, or `off` to leave that model at OpenCode's default. Press Enter to save, or **Reset** to go back to the automatic value.
- For example, enter `425k` on Astra to raise the default 231.2k threshold. With the default 15% buffer this needs 500k input tokens and a 628k total window including 128k for output. Larger requests can use more of your plan or cross a price tier. A previously saved higher override can now take effect.
- Only an explicit model override can raise an earlier cap. If the provider's original window is unknown or too small, the existing limit stays in effect. A later limit in OpenCode's configuration still takes precedence.
- Values accept `400k`, `1.2m` or `400000`. A compaction point must be at least 20k.
- Switch off **Compaction meter** to hide the extra ring from the session header.

Changes apply at once, without a restart.

The page saves to `~/.config/opencode/context-cap.json`, or under `$XDG_CONFIG_HOME` when it's set. You can edit the file by hand, and the plugin picks up the change without a restart. Values in it replace the plugin options:

```json
{
  "target": 350000,
  "models": {
    "openai": { "gpt-6.2-sol": 300000, "gpt-6.2-astra": "off" }
  }
}
```

Models are keyed by provider ID, then model ID, as `opencode models` lists them (`provider/model`).

### Options

To set defaults in your config instead, replace the plugin's entry in `plugins` with an object:

```jsonc
{
  "plugins": [
    {
      "package": "github:koskokos2/opencode-context-cap#main",
      "options": { "target": 400000, "tierMargin": 12000 },
    },
  ],
}
```

| Option | Default | Meaning |
| --- | --- | --- |
| `target` | `400000` | Context size, in tokens, at which compaction starts. At least 20000. |
| `tierMargin` | `12000` | Distance kept below a model's first context price step. |
| `file` | `~/.config/opencode/context-cap.json` | The settings file the settings page edits. |

## Limitations

- Targets are converted to `limit.input` using OpenCode's default reserve. A custom `compaction.buffer` shifts the actual threshold. The meter uses the session's buffer and hides when automatic compaction is disabled. Desktop 2.6 settings use the local server's config; individual projects can differ.
- A per-model `limit` in your OpenCode config is applied after plugins. If it changes the effective window, the settings page reports that another limit took precedence and the compaction meter stays hidden.
- Desktop 2.6.4's native ring measures against `limit.context`. The Context panel shows the input window and marks the compaction point. The compaction ring measures progress to that point. For example, at 212.5k tokens with a 425k threshold and a 628k total window, the native ring is 34% full and the compaction ring is 50% full.
- OpenCode starts writing a background summary up to 60k tokens before the compaction point.
- Price protection requires catalog pricing and applies only to the fallback. A built-in cap can be above a price step, including for some direct OpenAI API models. Set a lower per-model override if needed.

## Development

For a local checkout, use the repository's absolute path on 2.6 or its `dist` directory on 2.5. Put just one of those paths in `plugins` in your global `opencode.json(c)`. Use [Bun](https://bun.sh/) 1.4.5 to install dependencies and build:

```sh
bun install
bun test
bun run typecheck
bun run build:gui
```

Desktop 2.6 loads `gui/plugin.toml` and the CommonJS files in `gui/` directly. `bun run build:gui` regenerates `gui/shared.js` from the shared token and compaction helpers and rebuilds the 2.5 bundle `dist/gui-experimental.cjs`. Commit both generated files when they change. Don't add a `build`, `prepare`, `prepack` or install-lifecycle script: npm runs those when installing from Git, and that step fails under `opencode plugin add`.
