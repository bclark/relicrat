import { useEffect, useRef, type FormEvent } from 'react';

export const NOTE_LIMIT = 10_000;
// Imported notes can hold Windows line breaks; a text box always reports plain ones.
export const noteText = (value: string | null | undefined) => (value || '').replace(/\r\n?/g, '\n').trim();

type Props = {
  note: string | null; draft: string | null; change: (value: string) => void;
  open: () => void; cancel: () => void; save: (event: FormEvent) => void;
  locked: boolean; saving: boolean; review: boolean; detailsDraft: boolean;
  error: string; notice: string;
};

/** One copy's note and its own small editor. The copy page holds the draft so leaving can protect it. */
export default function CopyNotes({ note, draft, change, open, cancel, save, locked, saving, review, detailsDraft, error, notice }: Props) {
  const saved = noteText(note), dirty = draft !== null && noteText(draft) !== saved;
  // Closing the editor returns focus to its button, once a finished save has enabled that button again.
  const openButton = useRef<HTMLButtonElement>(null), wasOpen = useRef(false);
  useEffect(() => {
    if (draft !== null) wasOpen.current = true;
    else if (wasOpen.current && !locked) { wasOpen.current = false; openButton.current?.focus(); }
  }, [draft === null, locked]);
  return <section className="item-section" aria-labelledby="copy-notes-title"><h3 id="copy-notes-title">Notes</h3>
    {draft === null ? <>
      {saved ? <p className="copy-notes">{note}</p> : <p className="copy-notes">No note yet.</p>}
      <button type="button" ref={openButton} disabled={locked || detailsDraft} aria-describedby={detailsDraft ? 'copy-notes-blocked' : undefined} onClick={open}>{saved ? 'Edit notes' : 'Add a note'}</button>
      {detailsDraft && <p className="hint" id="copy-notes-blocked">Save or cancel your unsaved details first.</p>}
    </> : <form aria-label="Edit notes" className="copy-notes-form" onSubmit={save}>
      <label htmlFor="copy-note">Notes about this copy</label>
      {/* Read-only rather than disabled, so an unsaved draft can still be selected and copied. */}
      <textarea id="copy-note" rows={8} maxLength={NOTE_LIMIT} readOnly={locked} value={draft} aria-describedby="copy-note-help" onChange={event => change(event.target.value)} />
      <p className="hint" id="copy-note-help">Up to 10,000 characters. Leave it empty for no note.</p>
      {review ? <p className="error" role="alert">Your draft is still here. Check what was saved before trying again.</p>
        : error ? <p className="error" role="alert">{error}</p>
        : dirty && !saving && <p className="hint">Unsaved changes to this note.</p>}
      <div className="edit-actions">
        <button className="primary" type="submit" disabled={locked || !dirty}>{saving ? 'Saving…' : 'Save notes'}</button>
        <button type="button" disabled={locked} onClick={cancel}>Cancel</button>
      </div>
    </form>}
    <p className="notice" role="status">{notice}</p>
  </section>;
}

const INLINE = 80;

/** What one history entry recorded about the note. Long or multi-line notes stay closed until asked for. */
export function NoteChange({ before, after }: { before: string; after: string }) {
  const from = noteText(before) || 'No note', to = noteText(after) || 'No note';
  if ([from, to].every(text => text.length <= INLINE && !text.includes('\n'))) return <small>Note: {from} to {to}</small>;
  return <details className="note-change"><summary>Show the note before and after</summary>
    <dl><dt>Before</dt><dd className="copy-notes">{from}</dd><dt>After</dt><dd className="copy-notes">{to}</dd></dl>
  </details>;
}
export const noteChangeLabel = (before: string, after: string) => !noteText(before) ? 'Note added' : !noteText(after) ? 'Note removed' : 'Note changed';
