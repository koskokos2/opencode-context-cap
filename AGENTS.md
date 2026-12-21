# Repository guidelines

## Headless Desktop testing (OpenCode 2.6 / Rune)

For GUI changes, run `bun run build:gui`, `bun run typecheck` and `bun test`, then exercise the changed UI in the native Desktop binary. Its built-in harness can render offscreen, dump the element tree and replay input. See `packages/desktop/README.md` and `packages/desktop/apps/desktop/scripts/` in the OpenCode checkout.

From this repository's root on macOS, with `opencode` as a sibling checkout:

```sh
app=/Applications/OpenCode.app/Contents/MacOS/OpenCode
out=$(mktemp -d)
fixture="$PWD/../opencode/packages/desktop/apps/desktop/assets/fixture.json"
cat > "$out/events.json" <<'JSON'
{"events":[{"t":0.1,"type":"key","name":",","cmd":true},{"t":0.7,"type":"tap","key":"settings-nav-context-cap.context-cap"}]}
JSON
RUNE_DIRS_ROOT="$out/rune" "$app" --fixture "$fixture" --scene session \
  --plugin-dir "$PWD/gui" --script "$out/events.json" --at 2 \
  --size 1200x900 --scale 1 --snap "$out/ui.png" --tree "$out/ui.json"
```

- Inspect the PNG and JSON. Prefer element keys from `--tree` over coordinates. The offline fixture should show **Context cap**, its meter switch and a disconnected-server message. `--plugin-dir` loads trusted local GUI code for this launch without prompting.
- For settings, RPC or meter behavior, replace `--fixture "$fixture" --scene session` with `--live --server "$url" --realtime`. Start an isolated loopback server with the matching bundled `opencode-cli serve --hostname 127.0.0.1 --port 0`, temporary `HOME` and XDG directories, and this checkout's absolute path in its temporary global `plugins` list. Use the URL it prints. Keep test settings separate from the user's files and stop the server afterward.
- For header checks, omit `--script` and pass `--session "$id"` for an isolated session with measured usage. Check that the square is hidden for native limits and `off`, and appears for an effective fallback or lower override. Verify saves via RPC or the temporary settings file.
- Desktop 2.5 uses the separate SolidJS bundle in `dist/`. Rune cannot verify that GUI. Report which versions and flows you actually exercised.
