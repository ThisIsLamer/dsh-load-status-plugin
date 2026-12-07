# dsh-server-metrics

**[English](README.md)** · [Русский](README.ru.md)

A [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) plugin (Web profile): server load metrics in the sidebar footer — in the slim row above the **More** button.

![Screenshot: metrics in the sidebar and a tooltip](docs/screenshot.en.svg)

> The npm package name is `dsh-server-metrics`; the repository is `ThisIsLamer/dsh-load-status-plugin`.

Three compact meters stretched across the full row width, each an icon, a thin progress bar, and a percentage:

- **CPU** — processor load (the busy share of core counters between polls);
- **RAM** — memory in use (from `/proc/meminfo`, accounting for reclaimable cache);
- **Disk** — filesystem usage of the configured directory (default `/workspace`).

Hovering a meter (or tapping it on a touch screen) shows the details bubble: cores, GB used/total, and the watched path.

On phones and short viewports the strip switches to a compact 16 px line (bars and percentages only below 640 px of height), so it takes almost no room from the session list. It always sits in normal flow — it never overlaps the list or the **More** button.

The bar and icon are colored by load: green below 60%, orange below 85%, red at 85% and above. Hovering shows a tooltip with details (cores, GB used/total, watched path). Readings refresh every 5 seconds; a failed poll keeps the last values instead of blinking. The metrics never interfere with native controls: the More button and the reconnect indicator keep their own row, unshifted.

## Installation

The plugin installs like a normal npm package — from a git repository or an npm registry.

### Through the harness CLI (recommended)

```sh
dsh plugin --profile web add github:ThisIsLamer/dsh-load-status-plugin
# or the full URL:
dsh plugin --profile web add https://github.com/ThisIsLamer/dsh-load-status-plugin.git
```

The CLI records the dependency in the profile, appends the bundle to `dsh.profile.bundles`, and reloads the composition (with live HMR — no restart). Refresh the browser page (F5) and the metrics row appears in the sidebar.

### Through the Web UI

Open **Plugins → Installed**, enter the install spec (`github:ThisIsLamer/dsh-load-status-plugin` or the git URL), and confirm the installation.

### Manually with pnpm

```sh
cd "$DSH_HOME/profiles/web"
pnpm add github:ThisIsLamer/dsh-load-status-plugin
```

then append `"dsh-server-metrics"` to the `dsh.profile.bundles` array in the profile's `package.json` and restart the harness (or touch `package.json` with HMR enabled).

### From an npm registry

If the package is published to a registry:

```sh
dsh plugin --profile web add dsh-server-metrics
```

## Configuration

Optional, in the profile's `cordis.patch.yml`:

```yaml
- id: server-metrics
  name: dsh-server-metrics
  config:
    diskPath: /workspace   # directory whose filesystem the Disk meter reports
```

## Requirements

- DeepSeek Harness with the Web profile (dsh-base + dsh-web-app);
- Node.js ≥ 18.15 (`fs.statfs`);
- no other bundle markers needed — only `dsh-server-metrics`.

## Development and tests

```sh
pnpm install
pnpm test
```

- `test/load.mjs` — loads the host half into a real Cordis Context and checks the metrics route against the actual machine;
- `test/smoke.mjs` — renders the browser half with a miniature React: three meters, tooltips, repaint, rail mode, failure tolerance.

Structure: `index.js` is the host half (the `GET /api/server-metrics/state` route), `client.js` is the browser half (the `sidebar.footer.action` slot).

## License

MIT
