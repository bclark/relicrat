---
version: 1
slug: "csv-import"
primary_target: "apps/web/app/csv-import.tsx"
related_targets: ["apps/web/app/inventory-client.tsx"]
---

# CSV import

Mode: Operate. Extend the incumbent inventory UI with native file/select/checkbox
controls, semantic headings, the existing ruled setup section and theme tokens.
This is a bounded intake task, not a branding redesign.

Import CSV, under Collection tools and imports, opens the import panel: choose →
preview → acknowledge → import.
Preview is read-only. Counts and first ten examples precede confirmation. Make
retained fields, mapping, duplicate limitations and blocked errors explicit.
Preserve intake drafts and list filters. Do not silently retry uncertain writes;
a new preview can recognize an already-completed exact file. History and retained
source rows are paginated, private, escaped text with explicit copy links.

RAT-21 / F17, F22 (2026-12-27), implemented for review: Import is its own panel,
like Add an item. It hides the browser, item detail and phone home, and Back to
collection returns to them as they were. The panel stays mounted when closed, so a
chosen file, preview, decisions, a confirm still being sent and an unclear confirm
are all there on return and nothing is sent again. A list refresh from an import
waits while copies are being selected or a move is under review behind the panel.
The choose step says that storage labels do not place copies. Phone home no longer
has its own import shortcut; More leads to Collection tools and Import CSV. RAT-34
(2026-12-29) put Back to collection in the top bar as the Back arrow, with its rules.

Check desktop/mobile fit, keyboard labels and status announcements, plus real
synthetic volume, duplicate-file prevention and ambiguous-write recovery.
