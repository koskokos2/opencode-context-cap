# Context cap

An OpenCode plugin that starts automatic compaction at a fixed context size instead of near the end of a model's window.

Models with a 1M-token window would otherwise run until roughly 850k tokens before OpenCode compacts. Long prompts cost more, are slower, and tend to recall worse, so this plugin compacts at 400k by default. It applies the rule to every available model, so a model released tomorrow is covered without editing any config.

Open **Settings → Context cap** in OpenCode Desktop to see where each model compacts and to override it.

The session header gets a small square beside OpenCode's context usage. It fills from the bottom as the session approaches its compaction point, and is full when automatic compaction starts. Hover it to see the tokens used and where compaction starts.

## Install

With the [OpenCode V2 CLI](https://opencode.ai/docs/#cli), run:

```sh
opencode plugin add github:koskokos2/opencode-context-cap#main
```

OpenCode installs the plugin from GitHub and adds it to your global config. The desktop bundle is included, so there's no build step. Restart the OpenCode background service so it loads the plugin.

Keep the plugin in your global config, `~/.config/opencode/opencode.json(c)`. OpenCode Desktop reads its settings page only from there.

If you're switching from a local checkout, remove its path from `plugins` in your global config before running the command.

Because the command follows `main`, OpenCode checks for a new version on startup and every 24 hours, then installs and reloads it. If an update fails to load, the previous version keeps running. Installed without `#main`? Then it stays on that version until you run `opencode plugin update`. To get automatic updates, run `opencode plugin remove github:koskokos2/opencode-context-cap` and add it again with the command above.

## How it works

For each model, the plugin lowers `limit.input` so that OpenCode's default compaction trigger, the input window minus 15%, lands where it should:

| Model | Compacts at |
| --- | --- |
| A single price at every context size | The target, 400k by default. |
| A higher price past a context size, such as OpenAI models above 272k | The margin below that price step, 12k by default, so 260k. The step comes from the model catalog's pricing. |
| A window that already compacts before the target | OpenCode's default. The plugin leaves it alone. |
| Overridden on the settings page | Where you set it, or OpenCode's default when you turn its cap off. |

## Settings

**Settings → Context cap** lists the models the plugin changes or you override, with where each one compacts and why. Switch on **Show all models** to see the rest.

- Change the compaction point or the price step margin for every model. Leave a field empty to use the value from your config.
- Type a compaction point next to a model to override it, or `off` to leave that model at OpenCode's default. Press Enter to save, or **Reset** to go back to the automatic value.
- Values accept `400k`, `1.2m` or `400000`. A compaction point must be at least 20k.
- Switch off **Compaction meter** to hide the square from the session header.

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

- The numbers assume OpenCode's default 15% reserve. Leave `compaction.buffer` unset: a buffer replaces the reserve, and compaction then happens elsewhere.
- A per-model `limit` in your OpenCode config is applied after plugins, so it still wins for that model, and the settings page doesn't show it. Use the page's overrides instead.
- OpenCode's own context meter measures against the capped window, so a 1M model reads as about 470k and compaction starts at about 85%. The compaction meter measures against the compaction point instead.
- OpenCode starts writing a background summary up to 60k tokens before the compaction point.
- A model's price step is found only if its provider passes through the catalog's pricing. A provider that doesn't is capped at the target; override it on the settings page.

## Development

For a local checkout, add its absolute path to `plugins` in your global `opencode.json(c)` and use [Bun](https://bun.sh/) to install dependencies and build:

```sh
bun install
bun test
bun run typecheck
bun run build:gui
```

Rebuild `dist/gui-experimental.cjs` after GUI changes, and commit it. Don't add a `build`, `prepare`, `prepack` or install-lifecycle script: npm runs those when installing from Git, and that step fails under `opencode plugin add`.
