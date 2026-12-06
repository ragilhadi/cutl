# Cutl Browser Extension Privacy Practices

The Cutl extension is designed to collect nothing. This document also serves
as the disclosure basis for a Chrome Web Store listing draft.

## What the extension reads

- **Active tab URL** — read with the `activeTab` permission only when the
  extension popup is invoked. Page content is never read or stored.
- **Its own settings** — server origin, default TTL, optional bearer token.

## What leaves the device

- The URL you explicitly submit (active tab prefill or typed) plus the
  optional custom code, TTL, and your configured bearer token are sent
  **only** to the server origin you configured, only when you press
  "Shorten URL". No request is sent merely by opening the popup.
- Requests use `credentials: "omit"` and `redirect: "error"`, so cookies and
  bearer tokens never follow redirects to another host.
- Nothing is sent to Cutl's infrastructure beyond the server you selected.

## What stays on the device

- Settings persist in `chrome.storage.local`.
- The optional bearer token defaults to `chrome.storage.session` (cleared
  when the browser closes). Only the explicit "Remember token on this device"
  opt-in writes it to `chrome.storage.local`, which is **not encrypted
  secret storage**. `chrome.storage.sync` is never used.
- No URL history, clipboard data, request results, or analytics of any kind
  are stored after the popup closes.

## What is never done

- No browsing-history collection, no background processing, no content
  scripts, no remote code, no analytics or tracking, no data sale or sharing.
- No host access to sites beyond the specific API server origin the user
  authorized (requested only on explicit user action).

## Server-side retention

Shortened destinations and the link metadata live on the selected Cutl
server until the link expires (5 minutes to 30 days) or the operator revokes
it. Operators must disclose their own retention and privacy practices.

## Permission justifications (store submission draft)

| Permission | Justification |
|---|---|
| `activeTab` | Pre-fill the shortening form with the URL of the page the user invoked the extension on, only on explicit invocation. |
| `storage` | Remember the configured server origin, default TTL, and optional locally-stored token. |
| `host_permissions: https://cutl.my.id/*` | The default public Cutl API host, required for out-of-the-box functionality. |
| `optional_host_permissions` | HTTPS wildcard + loopback HTTP patterns declared so users can authorize their **own** self-hosted Cutl server at runtime. Not requested at install. |

## Manual review checklist

1. Load unpacked `apps/extension/dist` in Firefox-style and Chromium-style browsers.
2. Verify no network request fires by merely opening the popup (DevTools).
3. Verify requests go only to the configured origin and fail closed on redirect.
4. Verify permission prompt appears only when authorizing a custom host.
