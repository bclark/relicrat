---
version: 1
slug: "grouped-collection"
primary_target: "apps/web/app/grouped-collection.tsx"
related_targets: ["apps/web/app/inventory-client.tsx", "apps/web/app/storage-filter.tsx", "apps/web/app/collection-rows.tsx"]
---

# Grouped collection browsing

Mode: Operate. Preserve the incumbent inventory typography, theme tokens, ruled
rows and native labeled controls. Extend the collection pane rather than creating
a new dashboard or replacing branding.

Default type counts lead into series/artist groups with full-result counts.
Expanding one group exposes physical-copy rows and its own pager. Keep the
individual view, search and separate storage selector. Unknown fields are named
explicitly. Expose group loading, empty, error, selected and retry states. Keep
read scopes independent and cancel obsolete reads. Draft intake and detail forms
remain outside the browsing lifecycle.

Check the full copy workflow, then a generated large collection, phone fit,
independent group/member paging, missing artists, storage scope, stale reads and
unsaved drafts. Source values are text, not markup or catalog identity.

RAT-19 / F03, F04, F20, F21 (2026-12-27), implemented for review: desktop
controls follow Add an item, search, storage, then Browse view in DOM, keyboard
and visual order. Sort appears only for individual copies. List/Covers remains
available for grouped member rows. It is hidden at the collection-type group
index, which always uses the list layout; a Covers choice returns with the next
screen that offers it. Sort
is retained across grouped browsing but never enters group queries. Phone filter
counts include active storage and visible sorting only. Phone search retains its
full placeholder and a visible label naming the searchable fields. Every phone
list row, including custom and bulk-selection rows, shows a wrapping place or
Unassigned below its title; unknown placed names retain Location assigned.
Desktop rows and Covers retain their location presentation. No save, API, theme,
breakpoint, dependency or migration changes.

RAT-36 (2026-12-31), implemented for review: on phones this replaces the closed
groups, the Filters panel, the visible pager and the 44px photos described above.
Items appear under inline headings in one growing list, with chips and one Options
sheet. Wide windows keep the closed groups and the toolbar, and gain Grouped by
place, 72px photos and the new place labels. The rules are under Phone lists in
DESIGN.md.
