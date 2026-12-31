# Viewing and editing an owned item

Implemented for review, November 4, 2026. Deployment is separate.

Opening a copy gives its record the browser's content area. Collection navigation
remains on desktop; phone uses the same reading order. Saved observations are
readable before editing, including values hidden from new-entry preferences.
Catalog artwork remains identified separately from photos of the physical copy.

The page starts with the photo, the name and the place, so it answers what this
is and where it lives before anything else. **Move**, or **Choose a place** when
the copy has none, opens the location choices beside it. **Add photo** opens the
photo form. **More** holds copy edit history, movement history, catalog matching,
artwork source and record information. Each still loads only when it did before:
opening More reads nothing by itself. Closing a panel keeps a chosen photo or an
unfinished new location, and says so.

**Edit details** opens a focused editor. Labels, order, autocomplete, format choices
and custom controls reuse existing type definitions and owner preferences. Only
supported fields are editable; existing legacy title-less provisional copies keep
their API rules. Built-in type correction is a separate disclosure. Named custom
membership cannot be changed with that control. Barcode, reviewed provider
suggestions and optional catalog-cover behavior use the existing implementation.

**Save changes** uses the existing details endpoint and revision checks. Confirmed
success returns to reading with Changes saved. Cancel asks before discarding a
dirty draft. Back from the editor retains the mounted draft and offers Continue editing.
Back from the item preserves search, filters, pagination, selection and scroll;
replacing an item still checks its unsaved/uncertain guard. Drafts are page-local,
not refresh-safe or offline storage.

Storage selection still saves immediately and confirms its destination. Photo
uploads remain separately labeled writes. Neither is bundled into the details
payload. While the details draft is being edited, those operations are hidden;
storage is disabled when returning to read with dirty details.
Physical-copy identity, ownership, catalog relationships and history remain
authoritative; no checklist qualification is implied by editing observations.

## Notes

Implemented for review, December 27, 2026 (RAT-25). Notes have their own form and
their own save, separate from Edit details, location, catalog match, checklist
match and photos. **Save notes** sends only the note and the two revisions the
page loaded. Blank text means no note. The limit is 10,000 characters, as in Add
an item. Clearing a note is refused when the copy has no title, catalog match or
photo.

One editor is open at a time. While Notes is open, Edit details, the location and
the catalog match wait; while an Edit details draft is kept, Notes waits. A
conflict or an unconfirmed save follows the recovery path below. It adds the
draft note beside the saved note after Inspect saved details. Copy edit history
lists each note change; entries for other edits say nothing about notes.

## Leaving with unsaved changes

Implemented for review, December 27, 2026 (RAT-25). This covers the RelicRat link,
Sign out, reload, closing the tab and links that leave the app.

- A save on the copy page that is running or needs review comes first: details,
  note, location, photo or catalog match. The RelicRat link and Sign out say once
  that a save needs review and do not leave, whatever else is unfinished. Reload
  and closing the tab use the browser's own warning.
- With only drafts, on the copy page, in [Add an item](item-intake.md#leaving-with-an-unfinished-item)
  or both, one question covers all of them. Staying keeps every draft.
- An answer covers that one exit. If signing out fails, or the collector presses
  something else first, the warnings apply again.
- Opening the RelicRat link in another tab does not ask.
- Browser or Android Back (RAT-31) closes the edit form first. With unsaved changes
  it asks one question, and the draft is kept until another copy is opened or
  RelicRat is closed or reloaded. A save that is running or needs review refuses
  Back. See [ADR 0015](decisions/0015-screen-history.md).

## Recovery

This section covers both editors.

A conflicting or unconfirmed save locks further writes and keeps the draft.
Inspect saved details performs a read into a separate comparison; it does not
replace the draft, infer success, or retry. Reload copy explicitly warns before
discarding the local draft. A known custom-definition rejection allows reloading
field controls while keeping entered values for review under the new revision.

The November 4 editing change added no API route, schema migration, dependency
or theme capability. The approved synthetic concept is historical design evidence under
`docs/design/proposals/item-edit-2026-11-04/`, not the actual application's fixture
or a source of configuration. See the harness guide for executed checks and limits.
