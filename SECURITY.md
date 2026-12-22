# Security Policy

## Supported versions

| Plugin version | Mattermost version | Supported |
| --- | --- | --- |
| 0.1.0 | Team Edition 12.2.0 (`CollapsedThreads=always_on`) | Yes |

Other Mattermost versions and other clients are not supported by this release. The plugin no-ops unless the server version and collapsed-thread configuration match its guard.

## Design properties relevant to security

- The plugin is webapp-only. It ships no server executable and starts no process.
- Runtime requests are same-origin `GET` requests to the current user's own Mattermost endpoints (`/api/v4/users/<me>/teams/<team>/threads...`) using the existing session cookie.
- The plugin contains no external URLs at runtime, no telemetry, no analytics, no third-party scripts, and no credential storage.
- A per-browser toggle is stored in `localStorage` under `unreadCounts.enabled`.

## Reporting a vulnerability

Please report suspected vulnerabilities privately through GitHub Security Advisories for this repository: open the repository's **Security** tab and choose **Report a vulnerability**. Do not include secrets, tokens, or real user data in a report; redact or replace them with synthetic values. Please allow time for review before public disclosure.
