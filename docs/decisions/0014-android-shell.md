# 0014 — A thin Android shell around the owner's own server

Status: Accepted for a first Android app (2026-12-27). Not released yet.

## Context

Owners reach RelicRat from a phone through a browser. They asked for an app they
can install. The web app already covers the whole phone journey, and the API
accepts a session only through the web app's cookie translation
([ADR 0002](0002-single-owner-access.md)).

## Decision

`apps/android` is a small Kotlin app with one activity and one Android `WebView`.
It shows the web app from the server address the owner enters. It holds **no
domain logic**: no copy, catalog, storage or import rules, no API client, no
offline data. It supplies only what a browser would supply: the address, the
session cookie store, file and camera access, saving, printing, dialogs, Back and
error screens. Only pages from the configured origin open inside it, also after a
redirect.

**Why in this repository.** The [overview](../architecture/overview.md) lets
native clients live elsewhere. That suits clients with their own screens and API
contract. This shell has neither: its behavior is defined by the web app's file
inputs, downloads, camera use and cookies, so both change and get tested together.
A native client with its own screens can still have its own repository.

**Why WebView and not a Trusted Web Activity.** A Trusted Web Activity ties an app
to named websites, checked through a file each site publishes and the app's
signing certificate. RelicRat has no shared website. Every owner has a different,
usually private address that is unknown when the app is built. Without that check
the page would show a browser bar and use the browser's own cookies.

## Consequences

- Web changes that use a new browser capability (another kind of download, a
  popup, a permission) need a check in the app. `apps/android/README.md` lists
  the tests.
- WebView has no `window.print()` and cannot save `blob:` links. One small script
  passes those two requests to the app, from the main frame of the configured
  origin only. No general JavaScript interface is exposed.
- Direct requests from a page to other origins are refused too. There is one limit:
  Android asks the app about the first address of an image, script or `fetch`, not
  about later ones. If the owner's own server redirects such a request to another
  origin, WebView follows it. A redirected page is still stopped. Closing this gap
  in the app would mean relaying all of the site's traffic, which could break
  uploads and downloads, so the owner's server is trusted here.
- Before the site opens, the app checks that WebView has `AbortSignal.timeout`,
  `AbortSignal.any` and the two features the script needs. The site uses the first
  for signing in and the second for barcode and title lookups. Together they mean
  about version 116. The app checks the functions, not the number, so it accepts
  every WebView that works. If the site starts to depend on something newer, extend
  this check. An outdated phone gets a screen that asks for an update, and Android
  10 stays supported.
- HTTPS is required, except for `127.0.0.1` and `localhost`, which the documented
  USB setup uses. The app never continues past a certificate error.
- The app targets Android 16 (API 36). Targeting API 37 blocks home-network
  addresses until the owner grants another permission. That needs its own
  decision before the target is raised.
- Signing keys stay outside the repository. This decision covers building and
  testing, not publishing.
