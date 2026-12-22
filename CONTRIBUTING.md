# Contributing

Thanks for considering a contribution to Mattermost Unread Counts.

## Ground rules

- Keep the plugin **webapp-only**: no server binary, no external network requests, no telemetry, no stored credentials, and no admin API calls. The client must use only the signed-in user's own same-origin API endpoints.
- Preserve the version guard and native read semantics. The plugin targets Mattermost Team Edition **12.2.0** with `CollapsedThreads=always_on` and intentionally does nothing on other versions until those hooks and payloads are re-audited.
- Do not add real chat data, screenshots of real conversations, usernames, emails, tokens, hostnames, or private infrastructure details to code, tests, issues, or pull requests. Use synthetic fixtures only.
- Keep the build deterministic and dependency-free unless a dependency is clearly necessary and license-compatible (MIT-compatible). Explain any new dependency in the pull request.

## Development

Requirements:

- Node.js 18 or newer (tested with Node 26.12.1)
- Python 3.9 or newer (tested with Python 3.14.9)
- No npm packages or third-party Python packages are required.

Run the build and tests:

```bash
python3 scripts/build.py
node tests/test_model.js
node tests/test_plugin.js
```

The build writes `dist/plugin/`, `dist/mattermost-unread-counts-0.1.0.tar.gz`, and `dist/SHA256SUMS`. Building twice from identical sources must produce the same tarball SHA-256.

## Pull requests

1. Describe the user-visible behavior change and any affected Mattermost internals.
2. Add or update tests for the pure model (`tests/test_model.js`) or the webapp harness (`tests/test_plugin.js`).
3. Note any compatibility or privacy impact. Compatibility claims must name the exact Mattermost version you verified.
4. Keep commits focused and use clear messages.

By submitting a contribution you agree that it is licensed under the MIT License in `LICENSE`, and that you have the right to submit it. No separate CLA is required.

## Reporting security issues

Do not open a public issue for a vulnerability. Follow `SECURITY.md`.
