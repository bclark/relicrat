# Move several physical copies

From a collection, search result, import batch or location's copy list, choose
**Select copies to move**. This opens individual-copy selection on the current
page. Choose a destination, review each copy and its previous location, tick the
review confirmation and save. This is an explicit physical move, not a catalog
change or an import mapping.

A location page also offers **Move existing copies here**. It opens All items for
selection with that location already chosen as the destination, even when it is
beyond the first 100 choices. Copies already there are not listed while it stays
the destination. Review and confirmation are the same. Moving or cancelling returns
to the location.

Selection is limited to the visible page (currently 20 copies). Search, filter,
page and data refresh changes clear it. Grouped browsing switches to individual
copies for selection, starting at page one; selection from individual copies stays
on the page already shown. Opening a copy cancels selection. Leaving an existing edit
uses its existing unsaved-change guard; returning to an inspected copy after a
move loads its current location and history.

The review is one dialog. It sits in the page on wider screens and becomes a modal
sheet below 760px. Resizing or rotating keeps the selection, reviewed path and
confirmation. In the sheet, Escape or Change selection returns to the selection.
While a move is saving, or its outcome needs inspection, the dialog stays open.

The phone Back gesture has not been tested on a device. Chrome on Android should
treat it like Escape. On an iPhone, swiping back may leave the page, which loses the
selection. Use Change selection to go back safely. Nothing moves until the move
button is pressed.

## Atomic writes and retained history

`POST /api/v1/storage-locations/{destination_id}/move-copies` accepts
`{"expected_path":[{"id":"location UUID","name":"Room"}],"copies":[{"id":"copy UUID","expected_storage_revision":0}]}`.
`expected_path` is the complete reviewed destination path, outermost location
first and the destination last (one to 100 levels); it is required.
One to 100 distinct IDs are allowed at the API boundary; the UI selects one
visible page. Extra fields, duplicate IDs and invalid revisions are rejected.

The service locks selected copy rows in UUID order and validates every revision
and active ownership before staging any movement. A missing, archived, sold or
stale copy rejects the entire request with 409 and no partial move. A missing
destination returns 404. Choosing **Review move** reads the destination and its
ancestors again, so the path shown is the path submitted. After the copy locks,
the service takes shared row locks from the destination up to its root and
compares every ID and name. A rename or move of the destination or any ancestor
since review rejects the request with 409 and no movement, even when every copy
is already there. Those locks last until commit, so a concurrent path change
either is seen by the check or waits for the move. Existing single-copy edits serialize on the same locks.
Each changed copy uses the existing location-assignment service and gets its own
before/after movement event. UUID, catalog/release links, photos, details and
earlier history remain intact. Copies already at the destination add no event.

There is no automatic retry. A stale selection or destination requires reload and a new review.
A lost response may mean the transaction committed: inspect current locations
before another save. The UI blocks further confirmation until reload (or cancel
with a refresh). Concurrent duplicate requests cannot create duplicate movement
events because they carry the old revisions.

The web gateway accepts only POST on the fixed route. Owner authentication and
origin checks apply; read-only agent credentials cannot move copies. No migration,
new runtime dependency, pack ownership change or live deployment is included.

## Verification

`apps/api/tests/test_bulk_moves.py` runs on disposable PostgreSQL and covers
retained catalog/media/history, unchanged destinations, invalid selections,
stale/inactive/missing copies, overlapping batches, renamed or reparented
destinations and ancestors, and path changes concurrent with a move. The existing agent test
also denies the new write route.

`apps/web/tests/after-save.browser.mjs` covers Move existing copies here at 1440px
and 390px. `apps/web/tests/bulk-move.browser.mjs` uses synthetic data at desktop 1440px and
mobile 320px. It checks review before save, reopening the inspector, persistence
after reload, per-copy history, rejection after one external move, a fresh review
with one unchanged copy, and a committed request whose response is lost. It also
checks selection from page two of 45 copies, and rejection plus a fresh review
after a destination's ancestor is renamed or its parent changes. The review
layout is checked at 390, 800 and 1440px, including Escape and an unfinished save.
Synthetic review/conflict screenshots are retained as short-lived CI artifacts.
