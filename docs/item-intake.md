# Unified item intake

Status: implemented for review; not deployed. This replaces the quick-entry/review gate and the separate custom-copy creation form with one mounted entry task.

## Destination and identity

Opening Add an item from a selected collection fixes the destination and says **Add to Movies** (or the collection name), without a repeated picker. From All items, a bounded chooser includes built-in and named custom collections. The chooser reuses collection paging, off-page selection and failure recovery. The selected destination survives Back, including an unconfirmed save. Replacing a dirty draft requires explicit discard; uncertain writes cannot change destination. Drafts remain page-local, so a reload loses them once the collector accepts its leave warning.

From All items, Collection starts at **Choose a collection** unless finished setup chose a default that is still available. Skipped setup supplies no default. Title can be entered before choosing a collection; the first choice keeps that title without a discard prompt. Save item requires a collection and focuses its chooser if it is missing. Later settings reads cannot replace a collector's choice. Settings, types and custom fields that arrive while the collector is typing leave the field, cursor and text alone. While a custom collection's fields load, Collection and Title stay usable and only Save item waits. An optional field already used in this draft stays on screen even if late settings hide it. Opening Add an item still focuses its heading, unless the collector is already in the form. Add another item retains the last collection.

Back restores the mounted browse query, filters, page and scroll context. Starting intake hides rather than replaces a selected-copy editor, preserving its unsaved changes. View item after creation still uses the existing dirty-detail replacement guard. A saved custom collection definition never creates ownership; only the final Save item does.

## Configured fields and review

Collection precedes Title in visual and keyboard order for every collection. Title comes before barcode and other entry fields, including Album artist. Built-in labels, remaining field order, maximum lengths, controls, autocomplete choices, barcode formats and provider mappings come from the current type definitions. Existing owner field preferences remain in effect. Notes and edition are under More details; their relative configured ordering is retained within that optional group. Custom title/optional fields use the saved definition and existing typed controls, preserving unknown versus false/empty values. A named custom collection has no invented barcode/provider capability.

**Scan or type a barcode (optional)** starts closed immediately after Title. Opening it does not request the camera; Scan barcode does. Closing the section, leaving intake or changing collection stops the camera, including a late permission result. A scanner reading or error keeps the section open until reviewed or dismissed. Kept barcodes, existing-copy warnings, matches, provider errors and cover review appear outside it and stay visible when it closes. The edition uncertainty reminder stays visible with a kept barcode.

Scanning with a configured provider starts lookup immediately. Typed barcodes include an explicit format so eight-digit observations are not guessed. With no provider, retain the observation and permit manual entry. Lookup failures and no match do not block a title-only save. A failed barcode or title lookup says what failed, that nothing was saved and that the draft is still here. It never uses the words of an unconfirmed save, and only the collector can start it again. The web app gives up on a silent API after 30 seconds and says the lookup service did not answer. The browser gives up after 35, in case the web app itself does not answer. Hidden intake stops camera activity through the existing scanner lifecycle and aborts pending lookup requests.

Choosing a candidate fills blank draft fields only. Per-field suggestion choices can replace explicitly chosen values or restore prior text. Editing a field clears its suggestion choice. Candidate choice and field review do not create a catalog match or ownership. **View release on** the provider opens the reviewed match's source in a new tab. It appears once for every reviewed match that has a source, with or without a cover, and makes no request until it is opened. Catalog cover starts unchecked, is enabled only after its preview loads, and sends the registered provider/candidate ID with the final save. A failed preview clears that artwork choice and explains that the collector can save without it. Stored catalog artwork retains provenance separately from physical-copy photos.

## Save outcomes

Save item creates one physical object using the existing endpoint. A synchronous form guard and the shared save lock prevent a double submit. Confirmed success names the copy as the collection list does, for example **The Amazing Spider-Man #300 added.**, and says where it was saved and that it is unassigned and has no photos yet. **Add a photo of this copy** and **Place in a box or shelf** open the saved copy at its existing photo or Storage control, scrolled into view and focused. When no locations exist yet, Place in a box or shelf goes to Create a storage location instead. Neither opens the file chooser or camera, uploads or places anything by itself. View item opens the copy at its heading. Back from the copy returns to the collection for all three. Add another item keeps the collection. Photos, storage and checklist qualification remain separate reviewed operations.

## Adding from a location

A location page offers **Add a copy to {location name}**; the phone's + Add button there does the same. A location is not a collection, so the usual Collection rules apply. While the form is open it says the copy can be placed in that location after saving. After Save item the copy is still Unassigned, and **Place in {location name}** sends one ordinary location move with the copy's storage revision. It never runs by itself and can be skipped.

- Placed: the location's name is read again and the confirmation shows it. If that read fails or has not answered yet, it says the copy was placed without naming the location; the move is not repeated. Leaving, covering or replacing the confirmation ends the read. Photos are no longer mentioned, as one may have been added elsewhere. The location's list and count now include the copy.
- Refused, or the location is gone: the copy is read again. If it is still Unassigned, the screen says so and offers Place in a box or shelf. If it was placed elsewhere or cannot be read, Check this copy opens it.
- Unclear: a lost response or a 5xx says the place needs checking and offers Check this copy, not another try.
- Shown again after Appearance, Import or Manage collections covered it: the confirmation stops saying where the copy is or that it has no photos.

While the move is being saved, the RelicRat link stays on the confirmation, Sign out asks the collector to wait, and leaving the app triggers the browser's warning. Panels, width changes, drafts and unclear item saves keep the location. Going back to browsing or starting Add an item elsewhere, including Unassigned copies and the phone's opening screen, forgets it.

An unclear save has no confirmed outcome: a lost response, a 5xx, or a custom 409. Built-in and custom collections handle it the same way. The screen says **Saving needs confirmation. Inspect the collection before creating another copy.**, the fields stay locked and Save item stays disabled. Check collection opens the collection the item was being added to, clears search and storage filters, and lists individual copies newest first. Returning to Add an item, from any collection, shows the same draft and message. Clear inspected draft requires confirmation and is the only way to start another item in the same page session. Similar titles are not treated as proof of success, and saves are never resent.

While an Add an item save is in progress or unclear, and the open copy has no save of its own that is running or needs review, the RelicRat link does not reload the app: it returns to the saving form, or to the locked draft and its message. Sign out asks once, says which of the two applies and covers any other unsaved changes, such as an open copy's edits; if signing out fails, every leave warning applies again. Reload, closing the tab and links that leave the app trigger the browser's own leave warning, which stops as soon as the save is confirmed, clearly rejected, or its unclear draft is cleared. After an unclear save, Check collection, browsing, opening a copy and settings stay available. When the session has expired, requests that fail together ask to leave only once. If the collector stays, the draft is kept and nothing asks again until their next action is refused. Clicking into a text field and typing is not such an action, even when a refused read of suggestions follows.

## Leaving with an unfinished item

A draft is unfinished once it has any text, custom field, game contents, chosen match or barcode, including one half typed or scanned but not used yet. Choosing only a collection, or a cleared or just-saved form, never asks. Neither does a camera error by itself.

- A save on the open copy that is running or needs review comes before everything else here. The RelicRat link and Sign out then explain that and do not leave. See [leaving an open copy](item-editing.md#leaving-with-unsaved-changes).
- The RelicRat link and Sign out ask one question that says what is lost and what each choice does. It covers every other unsaved change too, such as an open copy's edits, so no second question follows. Opening the RelicRat link in another tab does not ask.
- Browser or Android Back to an earlier screen asks one question of its own. It says the draft is kept until RelicRat is closed or reloaded, because it is. A running or unclear save refuses Back and shows its message.
- Reload, closing the tab, Back out of the app and links that leave the app use the browser's own warning.
- Staying keeps the draft. After a click or tap, focus returns to the field being used; after a key press it stays on the control. If signing out fails, every warning applies again.
- A save that is running or unclear keeps its own behavior above and comes before an ordinary draft. While another save runs, leaving is refused as before.
- Back to the collection, browsing, panels, setup and opening a copy keep the draft and do not ask.

The draft is still held only by the open page. Nothing stores it.

A changed custom definition is rejected with 412 before anything is written, so it is a known rejection. The screen says the item was not saved and offers Reload field controls, keeping the draft. That request goes away once a recheck already under way brings the new fields. A recheck that fails after the item was saved is ignored. A checklist entry fills an empty title once per opening. A value whose field was removed is named, left out of the next save, and can be moved to Notes. A custom 409 means the save's identifier already belongs to a copy, so it does not prove that nothing was saved and stays unclear.

When preferences cannot load, explicit generic entry uses bounded local Other finds fields, without overwriting saved preferences. It does not invent lookup or custom-definition capabilities. Reload settings remains available.

## Implementation scope

`apps/web/app/item-intake.tsx` owns the task and draft. Collection navigation, observation inputs, custom controls and barcode camera handling are reused. `custom-collections.tsx` remains collection administration/export/history and routes item creation to the shared task. All writes use existing API contracts, transaction boundaries and constraints. No dependency, API, migration, native client or runtime plugin framework is added.

Verification and limitations are recorded in the harness guide and PR. The synthetic visual concept remains historical approval evidence under `docs/design/proposals/item-intake-2026-11-04/`; it is not a production screenshot or API test.
