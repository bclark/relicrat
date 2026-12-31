---
version: 1
slug: "locations"
primary_target: "apps/web/app/location-directory.tsx"
related_targets: ["apps/web/app/location-actions.tsx","apps/web/app/location-copy-counts.tsx","apps/web/app/open-audit-locations.tsx"]
---

# Locations

RAT-34, implemented for review on 2026-12-29. Places in the app frame opens the index.
The Back arrow in the top bar replaces All locations and the other Back links. On phones
a location's More menu sits in the top bar. On a contents check the arrow does the same
as Close contents check, and the bottom bar is hidden. Every control is at least 48px.

RAT-33, implemented for review on 2026-12-29. Every place shows the total of all
items inside it at any depth, for example 36 items, plus 2 directly here when both
matter. Empty means a confirmed zero. A location page shows the same total and runs
name and path, Check contents, nested places, then items. Rename or move location,
Print QR label, Add nested location and Move items here sit behind More. Rows are
full-width buttons at least 48px high with 8px gaps, and Unassigned is one of them.
Add location leads the index, and its empty message points there. The totals come
from the same single bounded read. These rules replace the direct-only counts, the
row and button layout and the copy wording in the older notes below.

RAT-20 / F13, implemented for review on 2026-12-27. Show complete wrapping
location names and counts of copies stored directly there. Nested copies are
counted only in their own location. Unassigned copies uses the same singular,
plural and No copies wording. Soft-deleted copies are excluded, matching the
location contents list; ownership states otherwise remain unchanged.

Counts use one bounded aggregate read per directory page, independently of the
location-name read. Loading and failed counts remain explicit, and failed counts
have their own read retry. Names remain usable while counts are unavailable.
Directory buttons retain the location name as their accessible name, with the
count in their accessible description, including when reused in place pickers.

Copies that need a look links to locations with missing or extra copies to
review. The number sums missing and extra copies still to review from every
saved contents check. A copy can be counted more than once across checks.
Count retries focus the directory heading or the Unassigned copies button;
failed reads hide the count hint. Phone counts sit below every location name,
and the Unassigned count stays plain text with space before Add location.
Existing location create/edit/nesting, paging, separate saves, theme tokens,
44px targets and the 760px phone breakpoint remain in place. No new assets,
dependencies, migration or deployment are included.

RAT-18 / F15, implemented for review on 2026-12-27. A location page replaces Add
an item with Add a copy to {location name}, and a line saying the copy is saved
first and placed second. Move existing copies here sits beside it. Both show at
every width, and long names wrap inside the button. Unassigned copies keeps the
ordinary Add an item. See [item intake](../../docs/item-intake.md) and
[bulk moves](../../docs/bulk-copy-moves.md).
