---
version: 1
slug: intake-order
primary_target: apps/web/app/item-intake.tsx
related_targets: [apps/web/app/barcode-input.tsx, apps/web/app/barcode-scanner.tsx, apps/web/app/barcode-lookup.tsx]
---

# Collection, then Title, before optional barcode

2026-12-27: implemented for review, **not deployed**. RAT-17 supersedes the
2026-11-01 order recorded below. The old scanner-first arrangement contradicted
the title-first introduction and All items silently inherited Other before setup.
Collection now precedes Title in visual and keyboard order, including custom
collections and Albums. Only finished setup can supply an available default;
otherwise All items asks Choose a collection. The first choice preserves a title,
subsequent collection changes retain the existing discard protection, and Add
another item keeps the destination. See [item intake](../../docs/item-intake.md).

2026-12-27, RAT-18 / F08: implemented for review, **not deployed**. After saving,
the confirmation leads to the copy's existing photo and Storage controls. Adding
from a location page keeps this order and preselects no collection; a line above
Collection says where the copy can be placed after saving.

2026-12-27, RAT-28: implemented for review, **not deployed**. Leaving RelicRat
with an unfinished item asks once first. See
[item intake](../../docs/item-intake.md#leaving-with-an-unfinished-item).

The optional barcode disclosure follows Title and starts closed. Camera access
remains an explicit action, with cleanup on section, intake and collection close.
Scanner feedback keeps its disclosure open; retained readings, existing copies,
matches, lookup errors and cover choices stay outside it. Barcode uncertainty and
the final Save item ownership boundary remain visible. Saved-copy editing keeps
its existing behavior. No theme tokens, dependencies, API or migrations change.

## Historical order (superseded)

2026-11-01: implemented for review, **not deployed**. Mode: Operate; ordinary
extension of the existing Add a find form. The owner requested type selection
at the top with scanning below. Inherit [DESIGN.md](../../DESIGN.md), the
[sidecar](../design.json) and [shared brief](../../docs/design/README.md).

Order: What are you adding? → Scan barcode → configured entry fields → Save copy.
The existing BarcodeInput invocation now sits inside the existing form fieldset,
immediately after the native type selector. Selected type continues to configure
supported barcode formats and lookup; existing type-change draft confirmation,
keys, props, camera cleanup and focus behavior remain in force.

All scanner and lookup actions retain explicit `type="button"`. Scanning,
reviewing matches and filling fields only affect the draft; Save copy remains
the ownership boundary. The saved-copy editor caller is unchanged. This increment
introduces no CSS, asset, token, theme-schema, API or database changes.

Inspected [desktop](../review/type-first-desktop.png) and
[mobile](../review/type-first-mobile.png) captures show the requested order,
readable native controls, a retained synthetic draft and burgundy keyboard focus.
Desktop retains two columns; mobile retains one column without visible clipping.
These are implementation captures using synthetic data, not new design comps.

[Harness](../../docs/harness.md#type-before-barcode-2026-11-01) records production
build/typecheck, lint and 33 Node checks passing; four focused Chromium and four
WebKit scenarios passed with zero failures/skips. Reviewed intake source matched
the runtime; detector findings were `[]`. The independent finish review returned
**ship**, with no actionable findings. Evidence: `.harness-results/type-first/`.
The initial missing Playwright dependency link stopped runner startup only and
was corrected before complete passing runs. API/migration/backup suites were not
repeated; physical-phone testing, live-provider checks and deployment remain
separate. This documentation pass made no runtime or provider calls.
