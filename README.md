# opencode-context-cap

An OpenCode plugin that starts automatic compaction at a fixed context size instead of near the end of a model's window.

Models with a 1M-token window would otherwise run until roughly 850k tokens before OpenCode compacts. Long prompts cost more, are slower, and tend to recall worse, so this plugin compacts at 400k by default. It applies the rule to every available model, so a model released tomorrow is covered without editing any config.

## What it does

For each model, the plugin lowers `limit.input` so that OpenCode's default compaction trigger (the input window minus 15%) lands on the target:

- A model with a single price compacts at `target` (400k by default).
- A model whose price rises past a context size, such as OpenAI models that charge more above 272k, compacts `tierMargin` below that step (260k by default). The step is read from the model catalog's pricing.
- A model whose window already compacts before the target is left alone.
- A model you override compacts where you say, or keeps OpenCode's default when you turn its cap off.

## Install

Add the plugin's folder to `plugins` in your OpenCode config:

```jsonc
{
  "plugins": ["/path/to/opencode-context-cap"],
}
```

Or with options:

```jsonc
{
  "plugins": [
    {
      "package": "/path/to/opencode-context-cap",
      "options": { "target": 400000, "tierMargin": 12000 },
    },
  ],
}
```

Restart the OpenCode background service so it loads the plugin. The server plugin has no runtime dependencies, and the desktop settings page ships prebuilt in `dist/`.

## Settings page

In the desktop app, Settings › Context cap shows where each model compacts and why: the plugin's target, a price step, your override, or the model's own window. It lists the models the plugin changes or you override; switch on Show all models to see the rest.

- Change the compaction point or the price step margin for every model. Leave a field empty to use the value from your config.
- Type a compaction point next to a model to override it, or `off` to leave that model at OpenCode's default. Press Enter to save, or Reset to go back to the automatic value.
- Values accept `400k`, `1.2m` or `400000`. A compaction point must be at least 20k.

Changes apply at once, without a restart.

## Settings file

The settings page writes `~/.config/opencode/context-cap.json` (under `$XDG_CONFIG_HOME` when set). You can edit it by hand; the plugin picks up changes without a restart. Values in it replace the plugin options:

```json
{
  "target": 350000,
  "models": {
    "openai": { "gpt-6.2-sol": 300000, "gpt-6.2-astra": "off" }
  }
}
```

Models are keyed by provider ID, then model ID, as `opencode models` lists them (`provider/model`). Set the `file` option to keep the file elsewhere.

## Options

| Option       | Default                               | Meaning                                                              |
| ------------ | ------------------------------------- | -------------------------------------------------------------------- |
| `target`     | `400000`                              | Context size, in tokens, at which compaction starts. At least 20000. |
| `tierMargin` | `12000`                               | Distance kept below a model's first context price step.              |
| `file`       | `~/.config/opencode/context-cap.json` | The settings file the settings page edits.                           |

## Things to know

- Leave `compaction.buffer` unset. The plugin's numbers assume OpenCode's default 15% reserve; a buffer replaces it, and compaction then happens elsewhere.
- A per-model `limit` in your OpenCode config is applied after plugins, so it still wins for that model. The settings page doesn't see it; use the page's override instead.
- The context meter shows the capped window, so a 1M model reads as about 470k.
- OpenCode starts writing a background summary up to 60k tokens before the compaction point.

## Development

```sh
bun install
bun test
bun run typecheck
bun run build
```

`bun run build` writes `dist/gui-experimental.cjs`, the settings page bundle. Commit it with GUI changes.
