# 0015 — Screen addresses and browser history

Status: Implemented for review from RAT-31, not deployed by this change. RAT-34 added
the five destinations and the single Back arrow; both follow the rules below.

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
| An open group | the list address with `group`. On a phone it is a screen of its own, showing only that group |
| An item | `?item=<id>` |
| Locations, one location, Unassigned copies | `?screen=locations`, `?location=<id>`, `?screen=unassigned` |
| A contents check | `?screen=check&location=<id>` |
| Choosing items to move | `?screen=move`, with `location` for a chosen destination, or `storage` and `inside=1` when started on a location's page |
| Add an item | `?screen=add`, with `collection` and `location` |
| Import, Appearance | `?screen=import`, `?screen=appearance` |
| Manage collections | `?screen=manage`, with `part` |

List settings are `sort`, `view`, `show`, `page`, `groups`, `groupitems` and `places`.
`show` is `copies`, `groups` or `place`.

Phone lists grow instead of having pages (RAT-36), so they never write `page`,
`groups` or `groupitems`. An older address that has them opens the same list from its
start. `page` remains on wide windows and while choosing items to move. A growing list
keeps what it has loaded in memory, for the last eight lists, so that Back finds the same
position far down. A reload starts at the top with the same filters. A list shown again
this way is read again in full. [DESIGN.md](../../DESIGN.md) (Phone lists) says when else
that happens and how long a list can be out of date.

- Addresses hold screen names, IDs and these settings only. Titles, notes, search
  words, group names and location names never go in one. `group` is a short code
  calculated from the group's name.
- Search words and the storage filter's label are in neither the address nor the
  entry. They are in the tab's session storage under a key for this signed-in visit,
  and the entry holds only a number that finds them. They survive Back, Forward and a
  reload in the same tab. Sign-out, a 401 and the sign-in page remove the key, so
  entries from an earlier visit have nothing to read. They then open the unfiltered
  list and say so, as a copied address does.
- Session storage belongs to one tab. Signing out in one tab clears another tab's
  words when that tab next hears that its session ended.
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
- More, a location's own menu, the phone's Options sheet, the scanner, Edit details, the move review and the location form
  each get an entry when they are opened by a tap. Back closes them first. Closing
  one with its own control removes its entry from the way back. If it opens a
  screen, that screen takes over the entry.
- An on-screen Back moves to the earlier entry it names. When there is none, as
  after opening an address directly, it changes the current entry instead.
- Home, Items, Add, Places, and everything inside More except Sign out use
  `navigation.go`. It asks and refuses as `open` does,
  adds an entry for the screen, and does nothing when that screen is already showing.
- A phone's Home opens the items without a place and a place's contents check directly.
  Their on-screen Back then returns to Home. Opened from Places, they lead back there.
- An item opened from a finished Add an item screen takes that screen's entry.
- First-time setup opens without a tap, so it has no entry. Browsers may skip
  entries that were added without one.

## Unsaved work

- Back and Forward first look for a save that is running or unclear, on the visible
  screen and on any screen whose draft the step would replace. Only then may they ask.
- Back and Forward ask at most one question. It names the visible screen's unsaved work
  and each covered draft that the step would replace, and says for each whether it is
  kept until the app closes or is lost. The answer covers those drafts for further
  presses until the collector does something else.
- Staying returns to the same entry, so the address and Forward stay right.
- A save that is running or unclear refuses browser and Android Back and Forward, and
  explains itself. While an item's save runs the message says to stay. Only a save that
  needs review says to reload. Nothing is sent again.
- After a refused Back the module waits until the presses stop, then makes one
  correction. Overlapping history moves make Chrome drop the page's running
  requests, which could cut off the very save that Back was refused for.
- A destination, inside More or not, is held by a save that is running or unclear on the
  visible screen, so a panel never covers one. Back is still the way off such a screen
  wherever it is allowed.
- There is one on-screen Back control, the arrow in the top bar. On most screens it took
  over a text link, with its target and rules. A contents check and choosing items to
  move had no such link. There the arrow does what Close contents check and Cancel
  selection do, and it is disabled or refuses whenever they would.
- On-screen Back controls keep the rules they had before this change. They leave the
  visible draft or save as it is, without a question, or are disabled while that
  screen's save runs. A covered draft or save that the step would replace still asks
  or refuses.
- A location name typed for storage mapping, a location form and a move selection close
  when another list opens, so their questions say they are lost then. An item or a panel
  over the list keeps them.
- The failed sign-out message has an entry of its own above every other. If the screen
  under it changes, the message stays and its entry moves to the new screen.
- Opened sections inside a page, such as Move, Add photo and More, have no entry. What
  is typed in them counts as that page's unsaved work.

### Why the two kinds of Back differ during a save

An on-screen Back control goes to one known RelicRat screen. The screen it leaves stays
loaded: the request keeps running, and the result, or the lock on an unclear save, is
there on return. Leaving and returning is existing, tested behavior and loses nothing.

Browser and Android Back do not have that certainty. Presses can overlap, which can make
the browser drop running requests, and further presses can leave RelicRat, where the save
and its result are lost. They therefore stay on the screen until the save is settled.

### The limit: Back past the first entry

Each quick press uses up one earlier entry before the module can correct the position.
While RelicRat has an earlier entry for every press, a running save holds however fast
Back is pressed. When there are more presses than earlier entries, the browser reaches
the page before RelicRat and shows its own leave warning. Leaving there drops the save.
Appearance and Import have never had that warning, for a reload either, so there the
browser leaves without asking. This change does not add one.
For example, opening an item directly from the first screen of a wide window and then
its edit form gives two earlier entries, so three quick presses reach the warning. No
extra entry is added to catch this, because it would stop people from leaving the site.

## An ended session

- A kept screen reads nothing when it is shown again. Back, Forward, opening a kept item
  or panel, and returning to the tab therefore ask the API for the collection settings
  in the background. Quick presses share one request, and so do presses while a slow
  request is unanswered.
- The screen stays while the request runs. A failed request or a server error changes
  nothing. A 401 uses the existing expired-session handling: words are removed, sign-in
  opens, and the page is hidden while it loads.
- Once sign-in starts to load, after a 401 or Sign out, the app makes no step in history,
  because that would cancel the load and leave a hidden page. If Back cancels it, sign-in
  is opened again. A refused leave lifts this at once.
- If unsaved work makes the browser ask first and the collector stays, that screen stays
  so its text can be copied. No other screen opens until someone is signed in again.
- That rule is in `lib/navigation.ts`. Controls that go back use `navigation.up`. Every
  other control that shows another screen, list or record uses `navigation.open`, or
  `navigation.go` for a destination. When the session is over, all leave the screen as it is and check again, which offers
  sign-in or lifts the rule. A new control that opens a screen must use one of them.
- One exception: while an Add an item save is running or unclear, the RelicRat link and
  the Add destination return to that draft, as they do with a session. On a phone the
  link is on Home only, so Add is the way back from other screens. Staying is for rescuing unsaved work,
  and this draft may be behind another screen. The exception is part of `navigation.open`,
  which then shows only that draft as it was left. It cannot open a new form, a record, a
  list or a panel. An ordinary unsaved draft has no such link, with or without a session.
- Menus, forms and sections of the current screen still open and close.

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
build of the shell. RAT-34 tried it with the debug app on an Android
17 emulator: Back closed the keyboard, then the open menu, then asked one question about
an unfinished item, and otherwise returned to the earlier screen.

## Rollback

Web only: no migration, API or stored data changes. Reverting the web app is
enough. Old addresses with `?location=` work in both versions; the older version
opens its first screen for the new ones.
