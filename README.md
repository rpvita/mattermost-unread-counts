# Mattermost Unread Counts

A small, webapp-only Mattermost plugin that adds a neutral grey numeric count of unread messages next to every channel and DM in the sidebar, plus an aggregate unread-reply count on the native **Threads** item. Mattermost's native blue mention badge is left untouched.

- Plugin ID: `io.github.rpvita.unreadcounts`
- Version: `0.1.0`
- Server compatibility: Mattermost Team Edition **12.2.0** with `CollapsedThreads=always_on` (pinned; see [Compatibility](#compatibility))
- License: MIT

## Features

- **Grey total unread count per channel and DM** in the sidebar, next to the channel name.
  - Counts unread incoming root messages using Mattermost's native collapsed-thread (CRT) read state (`messageCounts.root - myMembers.msg_count_root`).
  - Adds unread replies in **followed or participated collapsed threads** for that channel, taken from the current user's own unread-threads API response.
  - **Direct messages count too**, including messages from bots and other users. Your own posts are excluded because they come from native unread state.
- **Aggregate Threads count**: the native **Threads** sidebar item shows the total number of unread replies across your followed unread threads (all teams), not just the number of threads.
- **Native blue mention badge remains separate.** The grey badge is a total unread count; the blue Mattermost mention badge continues to show mentions/priority notifications as configured by the server and your preferences. The two badges can overlap; the grey badge does not replace, hide, or merge with the native badge.
- **Muted channels keep native behavior**: when a channel is muted for mentions (`mark_unread: "mention"`), the grey numeric count is hidden for that channel while the native mention badge continues to work. Deleted channels are hidden.
- **Event-driven, zero polling**: the plugin does one initial refresh and then updates from Mattermost's own Redux state and websocket events (`thread_updated`, `thread_read_changed`, `thread_follow_changed`, `multiple_channels_viewed`), plus reconnect refresh. It runs no interval timers or polling loop and makes no external network requests.
- **Per-user local toggle**: **Main menu → Toggle unread message counts** turns all grey counts and the Threads count on or off for that browser (`localStorage` key `unreadCounts.enabled`, default on). No server admin action is needed.
- **Read-only and current-user scoped**: the plugin only reads the signed-in user's own unread state and same-origin endpoints. It makes no admin calls, stores no credentials, and contains no telemetry.

## Compatibility

This release is intentionally strict about versions:

| Item | Requirement |
| --- | --- |
| Mattermost server | Team Edition **12.2.0** only |
| Collapsed threads | `CollapsedThreads=always_on` (or `true`) |
| Plugin type | Webapp-only; no server executable |
| Runtime APIs | Same-origin v4 endpoints available in 12.2.0 |

The plugin's version guard checks the client config at runtime. If `Version` is not exactly `12.2.0`, or collapsed threads are disabled, the plugin renders no counts and performs no thread fetch. It makes **no claims** for other Mattermost server versions, other clients, or other configurations; those combinations have not been verified. The plugin relies on Mattermost 12.2.0 internal webapp registration hooks (`registerSidebarChannelLinkLabelComponent` and `registerGlobalComponent`); see [Upgrade notes](#upgrade-notes).

### Stock Mattermost 12.2.0 issue #40803 (unrelated to this plugin)

Mattermost's stock 12.2.0 webapp can show a blank white screen with React error #185 ("Maximum update depth exceeded") when a burst of user/status WebSocket events arrives while a thread reply editor is open with the formatting toolbar visible. This is tracked upstream as [mattermost/mattermost#40803](https://github.com/mattermost/mattermost/issues/40803); it reproduces with this plugin disabled and is not caused by the plugin. No official fix was present in 12.2.0 or 12.2.1 at the time of verification (upstream PR #40811 was still open).

Workaround without server changes: hide the formatting toolbar in the composer(s) you use — click the formatting icon in the reply/editor toolbar (or press `Ctrl+Alt+T` on Windows/Linux, `Cmd+Alt+T` on macOS). The web app saves category `advanced_text_editor` preferences `comment` (thread reply), `post` (channel composer), and `edit` (edit composer) as `true`. Typing and sending messages still work; only the formatting buttons are hidden. Re-enable the toolbar once an upstream fix is available. The plugin's unread badges work whether the formatting toolbar is shown or hidden.

## Prerequisites

- Mattermost Team Edition 12.2.0 with collapsed threads enabled (`CollapsedThreads=always_on`).
- Administrator access to upload and enable plugins, or `mmctl` access to the server.
- Plugin uploads enabled temporarily for installation if your server has `PluginSettings.EnableUploads` set to `false` (common default).
- If `PluginSettings.RequirePluginSignature` is enabled, the server will reject unsigned community builds; install only on servers where your administrative policy permits unsigned plugins, or sign the plugin yourself.

## Install

Download the release asset `mattermost-unread-counts-0.1.0.tar.gz` and verify its checksum against the published `SHA256SUMS`:

```bash
sha256sum -c SHA256SUMS
```

### Option A: System Console

1. Sign in as a System Administrator.
2. Go to **System Console → Plugins → Plugin Management**.
3. If plugin uploads are disabled, enable **Enable plugin uploads** temporarily.
4. Under **Upload Plugin**, choose `mattermost-unread-counts-0.1.0.tar.gz` and upload it.
5. Enable **Mattermost Unread Counts** in the plugin list.
6. If you changed **Enable plugin uploads**, switch it back to its previous value.
7. Reload the web app. Grey numeric counts appear next to channels and DMs, and the Threads item shows the unread reply total.

### Option B: mmctl

```bash
mmctl --local plugin add /path/to/mattermost-unread-counts-0.1.0.tar.gz
mmctl --local plugin enable io.github.rpvita.unreadcounts
mmctl --local plugin list
```

If uploads are disabled on the server, enable them for the install window and restore the previous value afterwards:

```bash
mmctl --local config set PluginSettings.EnableUploads true
mmctl --local plugin add /path/to/mattermost-unread-counts-0.1.0.tar.gz
mmctl --local plugin enable io.github.rpvita.unreadcounts
mmctl --local config set PluginSettings.EnableUploads false
```

Verify that `io.github.rpvita.unreadcounts` is listed as active. No server restart, new process, or database migration is required.

## Use and toggle

- Grey numbers beside channels and DMs show the total unread message count for that channel.
- The grey number beside **Threads** shows total unread replies in your followed unread threads.
- The native blue mention badge is unchanged and remains the authoritative mention/priority indicator.
- To disable all plugin counts for your browser: **Main menu → Toggle unread message counts**. The setting is local to that browser and persists in `localStorage` (`unreadCounts.enabled`, `1` = on, `0` = off).
- Opening a channel clears root unread counts and mentions through normal Mattermost read semantics; followed-thread unread replies remain until the thread is read. Reading a thread (on any device) clears that thread's unread replies.

## Disable, rollback, and uninstall

1. **Per-user off (immediate, no reload):** Main menu → **Toggle unread message counts**.
2. **Admin soft disable (reversible):**

   ```bash
   mmctl --local plugin disable io.github.rpvita.unreadcounts
   ```

   The plugin becomes inactive. Already-open browser tabs may keep the rendered badges until a reload or reconnect; after reload the plugin is gone. Re-enable with:

   ```bash
   mmctl --local plugin enable io.github.rpvita.unreadcounts
   ```

   Then reload the web app.
3. **Uninstall:**

   ```bash
   mmctl --local plugin disable io.github.rpvita.unreadcounts
   mmctl --local plugin delete io.github.rpvita.unreadcounts
   ```

   In Mattermost 12.2.0, `plugin delete` can leave the client bundle directory for the plugin on the server. If you need to remove that residual directory, delete the `io.github.rpvita.unreadcounts` directory from the server's client-plugins storage (for a container deployment, typically the Mattermost client-plugins volume). Reload the web app afterwards. No database schema or configuration is changed by the plugin itself.

## Build from source

Requirements (no third-party packages are needed; only Python and Node standard libraries are used):

- Python 3.9+ (tested with Python 3.14.9)
- Node.js 18+ (tested with Node 26.12.1)

There are no npm or pip dependencies to install, so there is no lockfile and no supply-chain dependency tree. The build script and tests use only the Python standard library and Node built-ins.

```bash
python3 scripts/build.py
node tests/test_model.js
node tests/test_plugin.js
```

The build writes:

- `dist/plugin/` — the unpacked plugin bundle (`plugin.json`, `assets/icon.svg`, `webapp/dist/main.js`)
- `dist/mattermost-unread-counts-0.1.0.tar.gz` — the installable plugin archive
- `dist/SHA256SUMS` — SHA-256 of the archive

The archive is reproducible: entries are sorted, fixed file metadata (mode, owner, timestamps) is used, and gzip is written with a zero timestamp. Building twice from identical sources produces the same SHA-256.

## Tests

The test suite runs offline with Node built-ins and synthetic data only (no server, no network, no credentials):

- `node tests/test_model.js` — pure model tests: version/config guard, native CRT root unread formula, additive thread replies by channel, mute/delete/disable behavior, fail-closed fallback on incomplete thread fetch, event reducer updates (upsert, read change, follow removal, clear all), normalizer idempotence, user/team-scoped thread URL construction, and site sub-path handling.
- `node tests/test_plugin.js` — webapp harness in a VM sandbox with synthetic DOM, Redux store, registry, and fetch stubs: bundle syntax and registration, no literal remote URLs or admin/auth terms in the runtime bundle, hook/toggle/websocket/reconnect registration, per-channel label rendering and toggle behavior, version-guard no-op, current-user/team path plus `before` pagination, websocket read updates, Threads badge injection/removal, and graceful degradation when the threads request fails.

Run both after any change and after building.

## Architecture

- `src/model.js` — pure, DOM-free model: normalization of thread records, reducer for thread state, per-channel unread calculation (`root unread + followed-thread unread replies`), aggregate totals, version/config guard, and URL helpers.
- `src/plugin.js` — webapp entry point: reads Mattermost's `window.React` / `window.ReactRedux`, registers the plugin, binds the native Redux store, registers the sidebar label component, global Threads enhancer, main-menu toggle, websocket event handlers, and reconnect handler.
- `scripts/build.py` — deterministic bundler: concatenates `src/model.js` and `src/plugin.js` into `webapp/dist/main.js`, writes the manifest, icon, tarball, and checksum.
- `tests/` — offline tests for the model and the webapp harness.

### Data flow

1. **Root unread counts** come from Mattermost's existing client Redux state: `entities.channels.messageCounts[channelId].root` minus `entities.channels.myMembers[channelId].msg_count_root`, with native mute and deleted-channel handling. Nothing extra is fetched for roots.
2. **Followed-thread unread replies** are fetched read-only from the current user's own endpoint:
   `/api/v4/users/<current-user-id>/teams/<team-id>/threads?unread=true&extended=true&per_page=200`
   with pagination via `before=<last-thread-id>`. The response is normalized to per-thread unread reply/mention counts and aggregated per channel and globally.
3. **Live updates** come from websocket events already delivered by Mattermost (`thread_updated`, `thread_read_changed`, `thread_follow_changed`, `multiple_channels_viewed`), native Redux channel read changes, and a reconnect refresh. No polling is used.

### Privacy and network behavior

- All requests are `GET`, same-origin, and use the existing session cookie (`credentials: 'same-origin'`).
- The plugin only calls the signed-in user's own user/team threads endpoint; it does not request other users' data, admin endpoints, or configuration endpoints.
- The runtime bundle contains no external URLs, no telemetry/analytics, no `Bearer`/token handling, and no credential storage. The only persisted value is the local toggle.
- There is no server executable and therefore no new process or network listener.

## Native semantics and known limitations

- **Followed/participated threads only.** Mattermost's unread-threads API (`/users/<me>/teams/<team>/threads?unread=true&extended=true`) returns only threads the current user follows or has participated in. Replies in collapsed threads that the user never followed or participated in are not exposed by that native API and are not counted. Reconstructing those would require reading channel post streams and reimplementing read state; this plugin deliberately does not do that.
- **Native read semantics are preserved.** Viewing a channel clears root unread counts and mentions through Mattermost's own read logic. Unread replies in followed threads remain until the thread itself is read. Reading a thread on another device is reflected through Mattermost's websocket events / refresh.
- **Mentions are separate.** The grey badge counts unread messages/replies; the native blue mention badge is rendered by Mattermost and is not modified. The same message can contribute to both indicators.
- **Pagination cap.** Thread pagination uses 200 items per page and stops after 100 pages (20,000 unread threads). If a fetch is incomplete, fails, or hits the cap, the plugin fails closed: per-channel badges fall back to root-only counts and the Threads aggregate is hidden rather than showing a partial number. The condition is logged to the browser console.
- **Internal webapp hooks.** `registerSidebarChannelLinkLabelComponent` and `registerGlobalComponent` are internal Mattermost webapp APIs in 12.2.0 and may change without notice. That is why the plugin is pinned to exactly 12.2.0 and no-ops elsewhere.
- **Threads aggregate meaning.** The Threads number is the sum of `unread_replies` over the current user's unread followed threads across teams (not the count of threads). DM threads are included when they appear in the user's unread threads.
- **Disable latency.** Admin `plugin disable` does not necessarily remove already-rendered DOM in an open tab; a reload or reconnect is required. The user-local toggle is immediate.
- **Browser only, 12.2.0 only.** The webapp was verified against Mattermost Team Edition 12.2.0 in a desktop-width and narrow (390 px) layout. Other clients and server versions are not verified.
- **No server-side component.** There is no server hook, no admin setting, no database table, and no server-side network call.

### Upgrade notes

Before upgrading Mattermost (for example to a later 12.2.x, 12.3.x, or newer major version):

1. Re-audit the two internal webapp hooks, the websocket event names and payload fields, and the unread-threads API response shape on the target version.
2. Update `SUPPORTED_VERSION` in `src/model.js`, the manifest `min_server_version`, and the version checks in tests.
3. Rebuild, run the offline tests, and repeat live acceptance on a non-production instance before deploying.

Until that is done, the plugin intentionally does nothing on any other version.

## License

MIT. See `LICENSE`.

This is an original, independently written plugin. It bundles no third-party source code or libraries; React and Redux are provided at runtime by the Mattermost webapp and are not redistributed here. The build and test tooling uses only Python and Node standard libraries. See `CONTRIBUTING.md` for contribution terms and `SECURITY.md` for private vulnerability reporting.
