# 0014 — Screen addresses and browser history

Status: Implemented for review from RAT-31, not deployed by this change.

The app made no history entries, so Back left it from every screen and a reload
returned to the first one. Each main screen now has an address and one history
entry. The app stays one page at `/`; `apps/web/lib/navigation.ts` holds the rules
and `lib/use-navigation.ts` connects them to the components.

## Addresses

An address is `/` with these parameters. An existing `/?location=<id>` link and a
printed QR label keep working.

| Screen | Address |
| --- | --- |
| Phone home, or all items on a wide window | `/` |
| A list or search results | `?screen=items`, with `collection`, `import`, `storage`, `searched=1` |
| An open group | the list address with `group` |
| An item | `?item=<id>` |
| Locations, one location, Unassigned copies | `?screen=locations`, `?location=<id>`, `?screen=unassigned` |
| A contents check | `?screen=check&location=<id>` |
| Choosing items to move | `?screen=move`, with `location` for a chosen destination, or `storage` and `inside=1` when started on a location's page |
| Add an item | `?screen=add`, with `collection` and `location` |
| Import, Appearance | `?screen=import`, `?screen=appearance` |
| Manage collections | `?screen=manage`, with `part` |

List settings are `sort`, `view`, `show`, `page`, `groups`, `groupitems` and `places`.

- Addresses hold screen names, IDs and these settings only. Titles, notes, search
  words, group names and location names never go in one. `group` is a short code
  calculated from the group's name.
- Search words and the storage filter's label are in the entry's history state.
  They survive Back, Forward and a reload in the same tab. A copied address does
  not have them: it opens the unfiltered list and says so.
- Every address is parsed against fixed names and ID shapes, and sign-in rebuilds
  its destination from the parsed parts. No other address can pass through it.
- An address that cannot name a screen, and an ID that does not exist, show a
  message and a link home. An unreadable list setting falls back to its default.

## Entries

- Opening a screen adds an entry. Sorting, filtering, paging and new search words
  change the current one. Import steps, collection authoring steps and setup steps
  are one screen each.
- The address follows what is on screen. After each render the app reports its
  screen, and the module changes the entry to match.
- Menu, Filters, the scanner, Edit details, the move review and the location form
  each get an entry when they are opened by a tap. Back closes them first. Closing
  one with its own control removes its entry from the way back. If it opens a
  screen, that screen takes over the entry.
- An on-screen Back moves to the earlier entry it names. When there is none, as
  after opening an address directly, it changes the current entry instead.
- An item opened from a finished Add an item screen takes that screen's entry.
- First-time setup opens without a tap, so it has no entry. Browsers may skip
  entries that were added without one.

## Unsaved work

- Back and Forward ask one question when the visible screen has unsaved work. The
  question says whether the draft is kept until the app closes or is lost. The
  answer covers further presses until the collector does something else.
- Staying returns to the same entry, so the address and Forward stay right.
- A save that is running or unclear refuses Back and shows its own message.
  Nothing is sent again.
- After a refused Back the module waits until the presses stop, then makes one
  correction. Overlapping history moves make Chrome drop the page's running
  requests, which could cut off the very save that Back was refused for.
- On-screen Back controls keep asking nothing, because the draft is kept.
- Pressing Back past the app's first entry leaves the page. The browser's own
  warning covers that, as it did before.

## Why the History API directly

Next.js wraps `history.pushState` and `replaceState` on the page's history object,
follows them with a transition, and may write its own copy of an address over a
newer entry. Its `popstate` handler can also reload an entry it does not know.
There is only one page here, so the module calls the browser's own methods, keeps
the keys Next.js stored, and handles `popstate` first. No dependency is added.
When Next.js is upgraded, run `tests/screen-history.browser.mjs`.

## Android

The Android shell calls `goBack()` when `canGoBack()` is true and otherwise goes to
the background. These entries count for `canGoBack()`, so the rule needs no new
build of the shell. This was read from its code and not tried on a device.

## Rollback

Web only: no migration, API or stored data changes. Reverting the web app is
enough. Old addresses with `?location=` work in both versions; the older version
opens its first screen for the new ones.
