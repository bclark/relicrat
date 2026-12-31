---
name: RelicRat inventory application
description: Current inventory workbench with the approved RelicRat factory appearance
colors:
  page: "#F7F3E9"
  paper: "#FFFFFF"
  ink: "#302B28"
  muted: "#595650"
  rule: "#C6C9C3"
  accent: "#823B3D"
  hover: "#823B3D"
  accent-text: "#FFFFFF"
  frame: "#29483E"
  frame-text: "#F7F3E9"
  soft: "#E8EEE9"
  error: "#8d2433"
  error-bg: "#fff1f2"
  success: "#302B28"
  focus: "#823B3D"
  control-border: "#595650"
  pressed: "#E8EEE9"
  selected-border: "#823B3D"
  error-border: "#8d2433"
  loading: "#E8EEE9"
  photo-bg: "#E8EEE9"
typography:
  headline:
    fontFamily: 'Archivo,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif'
    fontSize: "1.8rem"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-.035em"
  intake:
    fontFamily: 'Archivo,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif'
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "-.015em"
  title:
    fontFamily: 'Archivo,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif'
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "-.015em"
  body:
    fontFamily: 'system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif'
    fontSize: "16px"
    lineHeight: 1.5
  label:
    fontFamily: 'system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif'
    fontSize: ".9rem"
    fontWeight: 650
    lineHeight: 1.5
rounded:
  input: "6px"
  button: "6px"
  panel: "12px"
spacing:
  small: "12px"
  control: "16px"
  compact-panel: "20px"
  panel-block: "28px"
  section: "32px"
  workspace-gap: "28px"
  compact-workspace-gap: "26px"
  row-inline: "8px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-text}"
    rounded: "{rounded.button}"
    padding: "10px 24px"
  button-primary-hover:
    backgroundColor: "{colors.hover}"
    textColor: "{colors.accent-text}"
  button-secondary:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.button}"
    padding: "10px 16px"
  input:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.input}"
    padding: "10px 12px"
  quick-intake:
    backgroundColor: "{colors.paper}"
    padding: "24px"
  inventory-row-selected:
    backgroundColor: "{colors.soft}"
    textColor: "{colors.ink}"
    rounded: "{rounded.input}"
    padding: "4px 8px"
  inventory-brick:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    padding: "12px"
---

# Design System: RelicRat inventory application

## Overview

**Creative North Star: "The new-arrivals workbench"**

This is a record of the current inventory implementation, extracted from apps/web/app/globals.css, its React components and the bounded theme styles in apps/api/relicrat/theme_values.py. The new-arrivals workbench uses warm ivory, white surfaces, charcoal ink and restrained burgundy actions to make physical copies easy to record and find. Plain labeled controls and text-led records keep collection information prominent, without paper texture or faux-vintage controls.

The owner approved these factory theme values on 2026-10-31, including sans body/headings, balanced spacing, soft corners and comfortable density. The forest and light-gold After hours preset is the dark companion. Approval covers application theme values; brand-wide master specifications, proposed logos and mascot extensions remain separate decisions. The owner separately approved the collection journey on 2026-11-04: collection navigation, browsing and a read-first inspector. It supersedes the 2026-11-02 intake-rail composition and is implemented for review; see docs/collection-journey.md and docs/harness.md. On 2026-12-29 the owner approved the House Colours direction, the RelicRat lettering, the rat from the app icon, one new theme color called frame, and Archivo for headings. The app frame below implements that for review; nothing else was approved with it. Owners can explicitly preview and apply their own supported theme. This record describes the implementation for review, not deployment or production readiness.

The separate frozen progress report through PR #14 retains its own [historical design record](docs/design/project-dashboard.md) and [preserved sidecar](.impeccable/project-dashboard-design.json); it is not current application guidance. The original add-first and direct-build choices do not establish a standing build-path preference.

**Key Characteristics:**
- Archivo headings over system sans text for an Operate workflow.
- A forest frame that stays put: a top bar everywhere, and a bottom bar with five destinations on phones.
- Approved ivory, charcoal and burgundy factory palette with a forest/gold dark companion.
- Flat paper and ruled rows with one explicit selection. Phone lists run edge to edge.
- Visible save, loading, conflict and recovery states.
- Responsive reading order and keyboard focus.

## Colors

The factory light theme pairs warm neutral surfaces with one burgundy action accent. Frontmatter records its default primitives and role aliases. The portable [default theme](packages/themes/relicrat-default.json) and API preset source own the supported light/dark palettes; owner-selected themes can replace the nine bounded color roles.

### Primary
- **Burgundy action:** accent identifies primary saves, links and the caret; hover and focus alias the same accent. The primary hover adds an underline in the authenticated application. Accent-text supplies primary-button text and selection text.
- **Soft sage wash:** soft supports alternating list rows, hover surfaces, category selection, secondary pressed states, static loading skeletons and photo frames. Pressed, loading and photo-bg describe these uses of the same soft value. The selected copy uses soft fill, ink text and an inset one-pixel accent outline; selected-border aliases accent. Accent-text remains the contrasting primary-action text.

### Frame
- **Forest frame:** frame fills the top bar and marks the current destination in the phone's bottom bar. Text on it is frame-text, which the API chooses for at least 4.5:1 contrast; it is not a color role. Dark themes add a one-pixel accent line under the top bar, or under the search field where one is joined to the bar, and around the current mark, and that is the only gold on the frame. A theme saved or shared without a frame gets one by a fixed rule in [decision 0007](docs/decisions/0007-appearance.md).

### Secondary
- **Fixed error red:** error and error-bg retain the application's alert treatment; error-border aliases error. These values remain fixed across owner themes.
- **Confirmation ink:** success aliases ink. Save notices use ordinary readable text plus explicit status wording.

### Neutral
- **Warm ivory and white surfaces:** page holds the workspace; paper holds fields and secondary buttons.
- **Charcoal and quiet warm-gray ink:** ink carries authoritative copy; muted carries hints, metadata, placeholders and editable-field borders. Control-border aliases muted.
- **Subtle neutral rule:** rule separates sections and outlines secondary buttons and panels.

### Dark companion

After hours uses forest page/paper/soft surfaces with ivory primary text, pale secondary text and light-gold actions with forest button text. It uses the same sans fonts, balanced spacing, soft corners and comfortable density as the default. The runtime maps hover/focus to its accent and confirmation text to its ink, retaining the fixed error treatment. Sign-in and the printed-label page use the factory light colors, or the forest companion when the device is set to dark. The initial loading/failure fallback retains the light factory appearance; the saved owner theme loads after authentication and may briefly follow that fallback. Mode controls native browser surfaces and does not automatically follow the device.

**The Explicit State Rule.** Pair state colors with readable text and programmatic status; color alone does not establish a saved record.

## Typography

The factory theme sets headings in Archivo Bold and everything else in the operating-system sans stack. Archivo ships with the app and is used only by the sans heading choice; its source, version, checksum and license are in apps/web/app/fonts. It loads as an optional font: when it is not ready in time, that page keeps the system font instead of moving its text. Appearance offers bounded sans, serif and mono stacks for each role independently, and serif and mono headings use installed fonts. Nothing is requested from another host. Frontmatter records the current collection headline and intake heading; heading weights are browser-default bold. The current collection headline is 1.8rem across widths. The brand is the RelicRat lettering beside the rat, drawn as shapes, not type. The top bar title on phones is 1.125rem. Labels use .9rem and weight 650. Item titles in lists are 1.0625rem (17px); edition and location use .875rem. **Nothing is smaller than .875rem (14px)**, except the labels of the phone's bottom bar at .8125rem (13px). Buttons use 600. Notes use .95rem with preserved whitespace and a 65ch maximum. Pagination, category counts and copy metadata use tabular numerals.

## Layout

The collection main has an 1800px maximum width; the top bar lines up with it. Both keep 32px desktop gutters. A 200px collection navigation rail sits beside one flexible paper panel, with a 28px gap. Opening a copy replaces the browser with the inspector at every width; its browse context stays mounted. The browser has 24px padding. The inspector has 28px by 32px padding, a 960px maximum width while reading and 760px while editing. From 1100px a copy with photos places them in a column of up to 360px beside its name and place; narrower screens use one column with 240px photos. There, a long name or place takes height from the photo, down to 120px, so that Move stays on the first screen; the name and place are never cut off. On phones its controls are at least 48px high. Add an item and Import each take the browser's place beside the rail, with a 760px maximum width and 24px padding. Import keeps 16px padding on a phone. Appearance and Manage collections replace the rail too. Only one of these shows at a time. The trial notice follows the workspace. This composition is approved for the collection surface, not a mandatory future-screen template.

Below 1280px (max-width:1279px), the rail is 180px and the content gap 22px. Back restores the selected row and browse position, or focuses the browse heading when that row no longer exists. At 760px and below, Home opens first, and browsing or opening an item shows one panel at a time. Main gutters are 16px, with a 20px workspace top margin except on Home, the item page and Add an item. The frame changes at the same 760px. Appearance keeps its own 800px stacking breakpoint.

Phone lists run the full width of the screen, without the outer card or alternating stripes; wider windows keep the paper panel. At 760px and below, the item page, including editing, and Add an item also run the full width of the screen on the page colour, without an outer card, side border, rounded outer corners or outer margin. The item photo strip runs to both screen edges with square outer corners, and a further photo can run off the right edge. Text, fields and the View photo label keep a 16px side margin, plus the phone's safe area. Save and Cancel sit on that page colour. Cards inside the page that group something, such as the current location, stay. Wider windows keep the paper panel. List rows retain aligned Item, Edition and Location columns with a 64px minimum target at every width. A 72px contained photo or explicit no-art fallback sits beside the title, which always wraps in full, and one line of artist/format/publisher information. Every row says where the item lives. A named place reads as a box label: paper fill, a thin rule, a solid bar in the frame color (the accent in dark themes) and the whole name in bold ink. No place yet has a broken accent outline. Location assigned, for a place whose name could not be read, is plain muted text. Phone lists put the label under the title. Covers uses responsive columns with a 150px minimum and 16px gap; phone uses two columns. Cover images are contained at 140px height at every width. Missing imagery never installs invented inventory. Individual-copy type headings and counts describe only the current bounded page; configured server groups retain whole-filtered-group counts and paging. Search, place filtering and grouping remain server-backed. A place chosen as a filter includes everything inside it at any depth; a location's own page lists only what is directly there. Switching List/Covers, inspecting and Back preserve the current browse state. Custom navigation choices are paged independently and retain a visible off-page selection.

## Elevation & Depth

The surface is flat. Paper fills and one-pixel rules group content. Selected inventory rows use soft fill, ink text and a one-pixel inset accent outline on odd and even rows alike; there are no row or ambient card shadows. The mobile utility dropdown sits above content as a paper surface with a one-pixel rule and panel corners. Dense inventory rows change selection immediately without a color transition. Reduced-motion preferences remove the other 150ms button color transitions and the 180ms record opacity entrance (from .7 to 1).

## Shapes

The approved soft setting gives paper panels, including the wide browser and Add an item, a gentle 12px radius; fields, buttons, error boxes and photos use 6px. These values follow the owner-selected corner setting when applied. List rows are full-width and use the theme control radius; unboxed Bricks have square corners. Every control is at least 48px high with 8px between neighbors, on every screen and in every density; compact density tightens the space around them. List rows have a 64px minimum. Each screen has one filled button, for its main action. Textareas resize vertically with a 100px minimum. Photos preserve the whole image inside square frames using object-fit:contain.

## Components

### Forms and saves

Persistent labels precede fields. Add an item starts with Collection, then Title, followed by the closed Scan or type a barcode (optional) disclosure and the remaining entry fields. From All items, unfinished or skipped setup requires a collection choice; finished setup supplies an available default. A title entered before the first choice is kept, and later collection changes protect unfinished drafts. Explicit picker choices and drafts survive late settings reads and Back. Add another item keeps the collection. After a save, the confirmation uses the collection list name, says the copy is unassigned and has no photos yet, and offers Add a photo of this copy, Place in a box or shelf, View item and Add another item. The first two open the saved copy with its photo or Storage control in view and focused; they never open the file chooser or save anything. From a location page, Add an item to {location name} saves the copy first; Place in {location name} is then the one primary action, and an unclear answer leads to checking the copy instead of another try. Location names wrap in full inside these buttons. Opening the barcode disclosure never starts the camera. Camera tracks stop when the disclosure, intake or collection closes. Scanner readings and errors stay open until dismissed; kept barcodes, ownership warnings, matches and lookup errors remain visible outside the disclosure. Using a barcode focuses a non-submitting reading or result, so repeated Enter cannot save an item. A barcode does not confirm the edition. Scanning and catalog suggestions change only the draft; Save item creates ownership. Custom fields that cannot load offer reload before saving. The saved-copy barcode editor retains its separate review and Save changes action. Camera frames stay on the device. Controls retain theme density/corners, 48px minimum targets and the 760px phone boundary. Uploads accept JPEG, PNG or WebP up to 15 MiB, subject to API validation.

Saving locks conflicting actions and changes the primary label to Saving…. Drafts remain page-local and can be lost on reload. A new location becomes available after creation without moving the copy. Choosing it saves the move immediately; a nearby status announces progress and the confirmed destination. No POST is retried automatically. Unconfirmed writes and revision conflicts display explicit review/reload guidance and block subsequent saves until review.

### Register and selected record

Each list row or cover tile is a real button with aria-pressed. Selection uses soft fill, ink text and an accent outline. Albums, Comics, Movies, Other finds and custom collections retain configured identities and fields. List/Covers changes presentation without changing ownership, filters, group or page. Authenticated, lazy-loaded thumbnails and named locations come from the bounded API projection without per-row metadata requests. Catalog artwork is explicitly distinguished from photographs of the physical copy.

Move items here, under More on a location page, starts the same selection with that location chosen and leaves out copies already in it. Reviewing a move opens one dialog that holds the draft at every width. From 1000px the review sits beside a read-only list of the selected copies; from 760px it stands alone in the page; below 760px it is a modal bottom sheet. It names the destination path, summarizes From and To, lists each copy and requires the confirmation checkbox. In the sheet, Escape returns to the selection, except while a move is saving or its outcome needs inspection.

Opening a copy focuses its heading. The page reads photo, name, place, Edit details and Add photo, saved facts, notes, checklist match, then More, in the same visual, reading and keyboard order. Move is the one primary button while reading; it says Choose a place when the copy has none, beside Unassigned and This copy has no place yet. It opens the location choices and Create a storage location below itself, moves focus to them and saves nothing until a location is chosen. Add photo opens the file choice and Upload photo below itself. Closing either panel keeps what was entered and names it in one line. Several photos sit in one sideways-scrolling row with the next photo showing at the edge; a copy without photos gets one line, No photos yet. More holds copy edit history (including notes), movement history, catalog matching, artwork source and record information. A line beside closed More says when something inside failed or holds an unsaved catalog match; a save that needs review is always explained under the name. The heading uses the collection list name, including comic issue or album artist; the summary shows the remaining saved facts once, including populated fields hidden in intake settings. A saved custom-copy edition remains visible while its collection definition loads or cannot be read. Copy-record locations use their full known parent path, with a short code only for identical paths. Pending name reads say they are loading; failed name reads say they could not be loaded and offer Reload copy. Paths wrap even with unbroken names. Edit details reveals the existing configured editor; only a confirmed Save details returns to summary. Cancel requires explicit discard confirmation for a dirty editor. Back preserves the mounted selected record/editor; replacing it with another copy or newly saved copy checks for unsaved changes. Dirty edits lock location/catalog changes that could reset the form. Uncertain/conflicting writes require reload and review, and unsaved selected-copy changes receive a browser unload warning. Preservation is session-local; it does not imply offline synchronization. Notes always appear on the copy page, with No note yet. and Add a note when there is none. Edit notes opens a separate form in place with Save notes and Cancel. Only one of Notes and Edit details can be open or hold a draft; the other control is disabled beside a line saying why, and location and catalog matching wait too. An unclear or conflicting note save moves to the recovery panel at the top, which shows the draft beside the saved note after inspection; the draft stays selectable. Leaving with an unsaved draft asks one question, including Sign out and the brand link. Copy edit history names note changes in one line, and keeps long or multi-line notes closed until asked for. Photo, location, checklist and catalog operations remain independent, with secondary operations and histories behind native disclosures under More.

### Locations

Each place is one full-width button at least 48px high, 8px from its neighbours, with its whole name and the total of everything inside it at any depth: 36 items. It adds 2 directly here only when some items are placed directly and more are nested. A confirmed zero reads Empty; loading and failed counts say so instead. Unassigned is a row of the same kind. A location page runs name, path and total, then Check contents as its one primary button beside More, then nested places, then items. On a wide window More opens in the page like Filters; on a phone it is in the top bar. It holds Rename or move location, Print QR label, Add nested location and Move items here; Escape closes it and returns focus. With nothing nested, one line replaces that section so the first item stays on a phone's first screen. When every item is further in, the empty list says how many and points to the places above.

### Focus, feedback and loading

Interactive controls use a three-pixel focus outline offset by three pixels; the focused record heading uses a five-pixel offset. Scrolling to a focused control leaves room for both bars. A focus-revealed skip link leads to the visible screen's heading. Back restores browse focus and position. Confirmation text uses the theme ink and role=status; errors use role=alert with a bordered red-tinted box. Inventory loading combines announced text with aria-hidden static skeletons. Empty and failed search states give explicit next actions. An empty collection reads No items yet in grouped and individual views; a search or filter with no hits keeps its own no-match wording. Empty collection/search messages sit openly on the workspace with generous vertical space and no filled card. Read failures offer reload; no fabricated records appear as placeholders.

**The Separate Save Rule.** Make confirmed copy, photo and location saves distinguishable; choosing a location immediately saves a revision-checked move and confirms its destination beside the selector. Creating a location remains a separate save.

### Appearance and login

More opens Appearance or Manage collections as a panel in place of the workspace. The Appearance and collection setup components remain mounted when their editors close; entry drafts remain intact. While setup is unfinished and no copies are saved, opening the app shows Set up your collection with Skip for now. Manage collections offers the same two choices at the top until setup is saved or skipped. An unclear save stays open for review. Closing settings restores focus to More; leaving first-time setup focuses the inventory heading. Appearance is a paper panel up to 1188px wide with its own page heading. It shows its messages only while open: a message already seen is cleared on closing, and one that arrives while it is closed appears under the heading on return. Opened over Import or Manage collections, it closes back to them. Desktop keeps controls beside a labeled isolated preview; at 800px and below the sample follows the controls. Manual or imported edits invalidate the preview; explicit Apply persists appearance with its own revision. The theme changes supported presentation values, leaving inventory, layout and navigation intact. Error styling stays fixed. Sign-in shows the lettering and the rat above its existing form and follows the device's light or dark setting; it does not load the saved owner theme. Its drawings are part of the page and its font is a build file, so nothing else opens to a signed-out visitor.

### Interface wording

Write for the collector, about their collection. The screen says what happened and what to do next; the way the server works stays in the documentation.

- Leave out deployment status, database identifiers, revision numbers, raw status values and words such as configured, provisional, qualifying or operator.
- Tell copies apart by title, edition and place. Show a short code (`Copy a1b2c3d4`) only when two of them read the same on screen. The full identifier stays under Record information.
- After an unclear save, name the check to make: "Check what was saved before trying again." Saves are still never retried automatically; the screen does not need to explain that policy.
- Say item. Say copy only where two copies of one thing must be told apart. Older screens still say copy and change when they are next worked on.
- Say "on this page" only when there is more than one page. Never let a page count look like a total.
- Keep hints that change what a person would do, such as "Choosing a location saves it immediately." Drop hints that repeat the label or button beside them.
- Show Reload only after a failed read or a save that needs review. Submitting Search reads the collection again.
- Name the thing plainly: Appearance, Light or dark, No items yet. No slogans in headings, empty states or labels.
- The five destinations are Home, Items, Add, Places and More. The arrow in the top bar is always named Back. A screen title in the top bar is one to three words.
- Keep the honest limits: catalog artwork is not a photo of your copy, a barcode does not confirm the edition, and an identification is the owner's own.

### App frame

`app-frame.tsx` draws one frame for every signed-in screen. It uses today's screens and rules and adds no address of its own.

- **Five destinations.** Home, Items, Add, Places and More, each an icon with a visible label. At 760px and below they sit in a bottom bar; above it they sit in the top bar. The current one is marked with a filled shape and `aria-current`: `page` on its own screen, `true` on a record inside it. More opens a menu of Appearance, Manage collections, Collection tools and imports, and Sign out. A sign-out that fails says so in a small modal dialog above everything else, including a move review, at every width. Close, Escape or Back removes only that message. On a wide window Home and Items show the same list.
- **Top bar.** Home shows the rat and the RelicRat lettering, which links home. Other screens on a phone show Back, a short title, and a location's own More menu. A wide window shows Back beside the lettering.
- **One Back.** The arrow replaces every text Back link and leads where that link led, with its rules during a save. A contents check and choosing items to move had no such link: there the arrow does exactly what Close contents check and Cancel selection do.
- **Whole-screen tasks.** Add an item, a contents check and choosing items to move hide the bottom bar on phones and keep the top bar. The item page keeps both.
- **Guards.** A destination obeys the rules of the controls it replaced: at most one leave question, and only for work it would lose; no leaving during a running or unclear save; nothing opens after the session ended. Everything inside More except Sign out is a destination too, and so is Import CSV under Collection tools and imports. Sign out keeps its own questions. The four buttons are disabled while a save runs. Add stays usable during its own save and returns to it, as the RelicRat link does.
- **Nothing is covered.** Both bars are measured, and the page keeps that much clear at the end of a scroll, around focus and under menus, at any text size and inside the phone's system bars and cutouts. The bottom bar hides while an on-screen keyboard is open. When less than 280px of height is left, as on a sideways phone with its keyboard open, the top bar scrolls away with the page. When the keyboard closes or the phone turns and the bars cover the field in use or its label, the page moves just enough to show both. It stays still when nothing is covered or someone is scrolling.

### Home on phones

`home.tsx` draws Home at 760px and below. Wider windows keep the collection rail and the list.

- **Order.** Search, New arrivals, To sort out, Collections. The search field sits in the frame color under the top bar, and in dark themes the thin accent line goes below it. The keyboard's search key opens the ordinary search of all items; there is no button beside the field.
- **New arrivals.** The ten newest items as cards in a row that scrolls sideways; the page itself never does. Photos start on one line, and so do names, however long they are. Names wrap in full, except on late cards (below). When several cards have one name, a card also says its edition, its place or No place yet, and a short code if needed. An item without a photo says No photo, and catalog artwork is named under its card. See all opens Items, newest first.
- **To sort out.** Only things that need doing: items with no place yet, and up to three places whose contents check left something to look at, each opening that list or check. A fourth place adds See all places to look at. The section is left out only after both reads say there is nothing.
- **Collections.** Every collection that holds items, with its count and a small photo or its first letter. The count is part of the row's accessible name. Empty ones are in Manage collections, where every built-in collection has Browse collection. A collection opens whole, without an earlier search or place; the order and grouping chosen before go along. The chips of a list keep the order that is on screen, also after See all.
- **No items at all.** One sentence and Add an item, nothing else. Home says so only when new arrivals and collections have both answered with nothing; until then each part says what it is doing.
- **Reads.** Each part reads again whenever Home is shown and fails on its own with Try again. It keeps what it had until the answer comes, unless a list was read again or something was saved since. A failed count is never shown as zero or as nothing to do. Returning to the app does not read Home again, and a list behind Home reads nothing until it is shown.
- **Late answers.** A part's rows appear once every part above it has answered or failed, so a late answer never moves a control that is already there. After one second a slow part no longer holds back the rest. It then keeps a space sized for everything it may still say, and nothing moves when the answer comes. Late cards appear by themselves in the space of their placeholder: names stop after three lines, or two with a line below them, all photos in the row give way alike to the longest text there can be, and the button keeps the full name. Places wait behind Show places to look at, because their number and size cannot be known.

### Navigation

The collection navigation rail selects built-in or named custom collections, with bounded custom-choice paging and an off-page selection retained. Until setup is saved or skipped it lists Browse locations, All items, Other finds, any built-in collection that holds a saved copy, and custom collections. Browse locations and All items stay usable beside a loading status until the first count of saved copies settles. A count that fails or takes longer than two seconds lists every type. During a visit the list only grows, and a confirmed save lists its type at once. The Collection choice in Add an item always offers every type. At 760px and below Home takes its place; Back returns from the focused record to browsing. More reveals Appearance, collection settings and Sign out with an expanded state. Escape dismisses it and returns focus to More; outside pointer interaction and focus leaving it also dismiss it. Choosing settings closes the dropdown and focuses the editor heading. Import has one way in: Import CSV under Collection tools and imports, reached from More at every width. Import, Appearance and Manage collections cover the screen they were opened from. Every main screen has an address and one history entry; browser and Android Back first close an open menu, the Options sheet, scanner, edit form or review, then return to the earlier screen with its list, filters, page and scroll position, and on-screen Back controls lead to the same place. Browser and Android Back ask once about unsaved work and say whether each draft is kept or lost. A running or unclear save refuses browser and Android Back and explains why: for an item, a running save says to stay, and only one that needs review says to reload. On-screen Back controls either leave the save and its result in place for the collector's return, or are disabled while that screen's save runs. The rules are in [ADR 0015](docs/decisions/0015-screen-history.md). A covered screen stays mounted but hidden, so its drafts, reviews, search, page and scroll position are there on return, and focus goes back to the control that opened the panel. The skip link follows the visible panel, and crossing 760px keeps the panel open. Desktop browse controls follow Add an item, Find a copy, Storage location, then Browse view in visual and keyboard order. Sort copies appears only for Individual copies; its choice survives grouped browsing without affecting groups. List/Covers controls remain available for individual copies and grouped member rows; the collection-type group index hides them and always uses the list layout. Browse view also offers Grouped by place. Search results start as individual copies until a grouped view is chosen. On a wide window search has a visible label, explicit submit and conditional clear action, and pagination is a named navigation region with disabled end controls. A phone uses the list described next.

### Phone lists

At 760px and below, every list of items, and search results, starts with its items. Wide windows keep their toolbar and pages.

- **Above the items.** One Search field, joined to the top bar with the accent line of dark themes below both, as on Home, and one row of collection chips that scrolls sideways: All, then each collection that has matching items, with the count for the current search and place. The chosen chip is filled and has `aria-pressed`; it stays, with 0, when nothing in it matches. The keyboard's search key searches, so there is no Search button. One press on the cross clears the search. A location's list has no chips.
- **Options.** One button, pinned beside the chips, opens a bottom sheet with Sort by, Group by, Place, List or Covers, Select items to move, and Show checklist progress for a custom collection. Choices apply at once. The button shows how many settings are not the default, and Reset returns to them. Back, Escape, Done and a press outside close the sheet, and focus returns to the button. Nothing needs a long press.
- **Groups.** Items appear under headings in the page rather than in closed groups. Comics start grouped by series; other lists start ungrouped, and search results stay ungrouped unless that is chosen. Group by offers Nothing, the collection's own group (Series, Artist or Title) and Place. A heading shows the count of the whole group. It shows no number while that is unknown, never a zero or the number loaded so far, and a series, artist or title is never replaced by the name of a place. Pressing it shows only that group. Places with one name are told apart by the places around them, and by a short code if those match too. Items without a place come last, under No place yet.
- **Room.** At 412x915 the first screen shows at least six whole rows. Series, artists or titles with one or two items each are the exception: every heading takes 48px and 8px on both sides, so one item in each group leaves space for four whole rows and the title of the fifth. Six would need smaller targets or photos.
- **Growing.** More items load before the end comes into view. Show more items does the same by button, and focus moves to the first added item. The end says how many items there are. A failed read keeps what is shown, and says so with Try again just above the bottom bar.
- **Staying current.** Changes made in the app show at once. Changes made on another device show after the next check of everything loaded: on return to the app, unless the list was checked in the last 10 seconds, and when more items load a minute or more after the last check. Leaving a list and coming back checks it too. Nothing is checked while a list only stays open, so without any of these it keeps showing what it had. A check waits until no finger is on the page and it is not scrolling, then keeps the reader's rows where they are. A short message, The list changed and is up to date now, appears just above the bottom bar only when something did change. A failed check keeps the rows and offers Try again. The counts beside the headings and on the chips are kept the same way: a failed refresh leaves the last ones in place with an error and Try again, and loading more items tries the headings again. Counts of another search or place are never shown. The items chosen for a move and the numbered pages of wide windows are not checked this way; a move checks its own items when it is saved.
- **Choosing items to move** keeps the search, place and groups for the return, and shows 20 items to a page, because the destination is below the list. The rows that were on screen stay, but cannot be chosen, until that page has been read. If it cannot be read, they stay with Try again.
- **Nothing to show.** Nothing matches (a search or place), Nothing here yet (an empty collection) and a failed read are different messages. An empty collection offers no search, Options or selection.

## Do's and Don'ts

### Do:
- **Do** preserve visible labels, focus outlines and textual status alongside color.
- **Do** open every screen through `navigation.open`, `navigation.up` or `navigation.go`, so the frame keeps its guards.
- **Do** use contained photos of the physical copy as user data.
- **Do** keep copy/photo/catalog/location creation separate, save location choices immediately, and require explicit review after uncertain writes.

### Don't:
- **Don't** turn the historical progress report into app design guidance.
- **Don't** add a second Back control, a text Back link or a second filled button to a screen.
- **Don't** imply saved data, identity or production readiness through visual state alone.
- **Don't** treat factory-theme approval as approval for proposed logos, mascot extensions, layouts or brand-wide master specifications.
- **Don't** put development or trial notices on collector screens.
- **Don't** apply paper texture or faux-vintage controls across the product interface.
