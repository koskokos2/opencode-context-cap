# opencode-context-cap

An OpenCode plugin that starts automatic compaction at a fixed context size instead of near the end of a model's window.

Models with a 1M-token window would otherwise run until roughly 850k tokens before OpenCode compacts. Long prompts cost more, are slower, and tend to recall worse, so this plugin compacts at 400k by default. It applies the rule to every available model, so a model released tomorrow is covered without editing any config.

## What it does

For each model, the plugin lowers `limit.input` so that OpenCode's default compaction trigger (the input window minus 15%) lands on the target:

- A model with a single price compacts at `target` (400k by default).
- A model whose price rises past a context size, such as OpenAI models that charge more above 272k, compacts `tierMargin` below that step (260k by default). The step is read from the model catalog's pricing.
- A model whose window already compacts before the target is left alone.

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

Restart the OpenCode background service so it loads the plugin. The plugin has no runtime dependencies.

## Options

| Option       | Default   | Meaning                                                                                    |
| ------------ | --------- | ------------------------------------------------------------------------------------------ |
| `target`     | `400000`  | Context size, in tokens, at which compaction starts.                                       |
| `tierMargin` | `12000`   | Distance kept below a model's first context price step, for one large tool output's room. |

## Things to know

- Leave `compaction.buffer` unset. The plugin's numbers assume OpenCode's default 15% reserve; a buffer replaces it, and compaction then happens elsewhere.
- A per-model `limit` in your config is applied after plugins, so it still wins for that model. Use it for exceptions.
- The context meter shows the capped window, so a 1M model reads as about 470k.
- OpenCode starts writing a background summary up to 60k tokens before the compaction point.

## Development

```sh
bun install
bun test
bun run typecheck
```
