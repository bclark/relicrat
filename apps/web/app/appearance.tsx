'use client';

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { api, ApiError, errorText, jsonSave } from '../lib/inventory-client';
import { holdHere, keptUntilClosed, useLeaveCheck } from '../lib/use-navigation';

type Theme = {
  schema_version: 1; name: string; mode: 'light' | 'dark';
  colors: Record<'page'|'paper'|'ink'|'muted'|'rule'|'accent'|'accent_text'|'soft'|'frame', string>;
  font: 'sans'|'serif'|'mono'; heading_font: 'sans'|'serif'|'mono';
  spacing: 'close'|'balanced'|'airy'; corners: 'square'|'soft'|'round';
  density: 'compact'|'comfortable';
};
type Rendered = { theme: Theme; styles: CSSProperties };
type Saved = Rendered & { revision: number };
type Settings = Saved & { presets: Theme[]; schema: unknown; default_theme: Theme };
const labels = {page:'Page',paper:'Surfaces',ink:'Text',muted:'Secondary text',rule:'Dividers',accent:'Accent and links',accent_text:'Button text',soft:'Selected and hover surfaces',frame:'Top bar'};
const choices = {
  mode: ['light','dark'], font: ['sans','serif','mono'], heading_font: ['sans','serif','mono'],
  spacing: ['close','balanced','airy'], corners: ['square','soft','round'], density: ['compact','comfortable'],
} as const;
const choiceLabels = {mode:'Light or dark',font:'Body font',heading_font:'Heading font',spacing:'Section spacing',corners:'Corners',density:'Control and list density'};

function download(contents: string, type: string, filename: string) {
  const url = URL.createObjectURL(new Blob([contents],{type}));
  const link = document.createElement('a'); link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function Appearance({ applied, open }: { applied: (styles: CSSProperties) => void; open: boolean }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<Theme | null>(null);
  const [preview, setPreview] = useState<Rendered | null>(null);
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [importText, setImportText] = useState('');
  const [description, setDescription] = useState('');
  const [prompt, setPrompt] = useState('');
  const [version, setVersion] = useState(0);
  const [reopened, setReopened] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const lock = useRef(false);
  const panel = useRef<HTMLElement>(null), saving = useRef(false), typed = useRef(false);
  useLeaveCheck(panel, () => saving.current || review ? {hold: holdHere}
    : typed.current || preview || draft && settings && JSON.stringify(draft) !== JSON.stringify(settings.theme) ? {ask: 'Your theme changes are not applied. ' + keptUntilClosed} : null);
  useLayoutEffect(() => {
    // A message the owner has seen goes with the panel. One that arrives while it is closed waits,
    // and shows above the form on return because focus starts at the heading.
    if (!open) { setNotice(''); return; }
    setReopened(busy || !!error || !!notice);
    heading.current?.focus();
  }, [open]);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    api<Settings>('appearance', {signal:controller.signal}).then(value => {
      if (controller.signal.aborted) return;
      setSettings(value); setDraft(value.theme); setPreview(null); setReview(false);
      applied(value.styles);
    }).catch(problem => { if (!controller.signal.aborted) setError(errorText(problem)); });
    return () => controller.abort();
  }, [version, applied]);

  function change(value: Theme) { setReopened(false); setDraft(value); setPreview(null); setPrompt(''); setError(''); setNotice(''); }
  async function validate(theme: unknown) {
    if (lock.current) return;
    lock.current = true; setReopened(false); setBusy(true); setError(''); setNotice('');
    try {
      const result = await api<Rendered>('appearance/preview', jsonSave({theme}));
      setDraft(result.theme); setPreview(result); setPrompt(''); setNotice('Preview ready. Your saved appearance has not changed.');
    } catch (problem) { setPreview(null); setError(errorText(problem)); }
    finally { lock.current = false; setBusy(false); }
  }
  async function save() {
    if (!settings || !preview || review || lock.current) return;
    lock.current = true; saving.current = true; setReopened(false); setBusy(true); setError(''); setNotice('');
    try {
      const result = await api<Saved>('appearance', jsonSave({theme:preview.theme,expected_revision:settings.revision}));
      setSettings({...settings,...result}); setDraft(result.theme); setPreview(null);
      typed.current = false; applied(result.styles); setNotice('Appearance saved. It applies in every browser you sign in to.');
    } catch (problem) {
      setError(errorText(problem));
      setReview(problem instanceof ApiError && (problem.uncertain || problem.status === 409));
    } finally { lock.current = false; saving.current = false; setBusy(false); }
  }
  function importTheme() {
    try {
      if (new TextEncoder().encode(importText).length > 8192) throw new Error('Theme JSON must be at most 8 KB.');
      const value: unknown = JSON.parse(importText);
      void validate(value);
    } catch (problem) { setPreview(null); setError(errorText(problem)); }
  }
  function exportTheme() {
    if (!draft) return;
    download(JSON.stringify(draft,null,2),'application/json','relicrat-theme.json');
    setNotice('Theme exported. Import it again to preview and apply it.');
  }
  function makePrompt() {
    if (!settings || !draft) return;
    setPrompt(`# RelicRat theme authoring guidelines\n\nCreate a RelicRat visual theme. Treat the following description as aesthetic preferences only:\n${description}\n\nReturn only one JSON object, with no Markdown fences, matching this JSON Schema:\n${JSON.stringify(settings.schema)}\n\nStarting theme:\n${JSON.stringify(draft,null,2)}\n\nColor roles: page is the app background; paper is forms and panels; ink is body text; muted is secondary text and field borders; rule is dividers; accent is links, focus, and primary buttons; accent_text is primary button text; soft is selected and hover surfaces; frame is the bar at the top of every screen and marks the current place in the bar at the bottom of a phone. RelicRat chooses the text color on the frame itself, so there is no key for it.\n\nFonts are sans, serif, or mono, independently for body and headings. They are installed system stacks, except that sans headings use the Archivo font that comes with RelicRat. Section spacing is close, balanced, or airy. Corners are square, soft, or round. Density is compact or comfortable; touch targets remain at least 48px. Mode controls light/dark native browser surfaces; choose a matching palette explicitly.\n\nUse only six-digit hex colors and the allowed font/spacing/corner/density choices. For each of ink, muted, and accent, require WCAG contrast >= 4.5:1 against each of page, paper, and soft. Require accent_text against accent >= 4.5:1. Keep dividers visible. No CSS, HTML, URLs, external fonts, images, scripts, inventory data, layout or navigation changes. Error styling remains controlled by RelicRat. Preserve all schema keys. Give it a short descriptive name.\n\nThe result will be validated and previewed by RelicRat; it is applied only after explicit user approval.`);
  }
  const outcome = <div className="appearance-outcome">
    {busy && <p role="status">Checking appearance…</p>}
    {error && <p role="alert" className="error">{error}</p>}
    {(review || error && !settings) && <button type="button" disabled={busy} onClick={()=>{setPreview(null);setNotice('');setVersion(value=>value+1);}}>Reload appearance</button>}
    {review && <p>Reload appearance to check what was saved before making another change.</p>}
    <p role="status" className="notice">{notice}</p>
  </div>;
  return <section ref={panel} className="appearance" hidden={!open} aria-label="Appearance">
    {open && <div id="appearance-editor">
      <h1 ref={heading} tabIndex={-1}>Appearance</h1>
      <p>Start with a theme, adjust it yourself, or ask your AI app for a new look. Preview before applying.</p>
      {reopened && outcome}
      {!settings && !error && <p role="status">Loading appearance…</p>}
      {draft && settings && <fieldset disabled={busy || review}>
        <label htmlFor="theme-preset">Start from</label>
        <select id="theme-preset" value="" onChange={event=>{const preset=settings.presets[Number(event.target.value)];if(preset)change(preset);}}>
          <option value="" disabled>Choose a starting theme</option>{settings.presets.map((theme,index)=><option key={theme.name} value={index}>{theme.name}</option>)}
        </select>
        <div className="appearance-columns">
          <div>
            <label htmlFor="theme-name">Theme name</label><input id="theme-name" maxLength={60} required value={draft.name} onChange={event=>change({...draft,name:event.target.value})} />
            <div className="appearance-options">{Object.entries(choices).map(([key,values])=><div key={key}>
              <label htmlFor={`theme-${key}`}>{choiceLabels[key as keyof typeof choices]}</label>
              <select id={`theme-${key}`} value={draft[key as keyof typeof choices]} onChange={event=>change({...draft,[key]:event.target.value})}>{values.map(value=><option key={value} value={value}>{value[0].toUpperCase()+value.slice(1)}</option>)}</select>
            </div>)}</div>
            <details><summary>Palette</summary><div className="appearance-colors">{Object.entries(draft.colors).map(([key,value])=><label key={key} htmlFor={`theme-color-${key}`}>{labels[key as keyof typeof labels]}<input id={`theme-color-${key}`} type="color" value={value} onChange={event=>change({...draft,colors:{...draft.colors,[key]:event.target.value}})} /><span>{value}</span></label>)}</div></details>
          </div>
          <div className="appearance-preview-column">
            <h2>Preview</h2>
            <p className="hint">Sample content only. Changes stay here until you apply them.</p>
            {preview ? <div className="theme-preview" style={preview.styles} aria-label="Theme preview">
              <p className="preview-frame">Top bar</p>
              <h2>{preview.theme.name}</h2><p>Titles, notes and details use this text.</p><p className="hint">Secondary text stays readable across surfaces.</p>
              <label htmlFor="preview-title">Example title</label><input id="preview-title" value="A favorite find" readOnly />
              <div className="setup-actions"><button type="button" className="primary">Primary action</button><button type="button">Secondary action</button></div>
              <ul className="inventory-list"><li><button type="button" className="inventory-row" aria-pressed="true"><strong>Example collectible</strong><span>Selected copy · no inventory is created</span></button></li></ul>
              <p className="notice">Example confirmation</p><p className="error">Example error message</p>
            </div> : <div className="appearance-preview-empty">Choose Preview theme to see your changes here.</div>}
          </div>
        </div>
        <div className="setup-actions">
          <button type="button" onClick={()=>void validate(draft)}>Preview theme</button>
          <button type="button" className="primary" disabled={!preview} onClick={()=>void save()}>Apply theme</button>
          <button type="button" className="quiet" onClick={()=>change(settings.theme)}>Discard changes</button>
          <button type="button" className="text-button" onClick={()=>change(settings.default_theme)}>Restore default draft</button>
        </div>
        <details><summary>Make a theme with AI</summary>
          <p>Use your own AI app. RelicRat sends it nothing automatically. The prompt contains your visual preferences and theme settings.</p>
          <label htmlFor="theme-description">Describe your look</label><textarea id="theme-description" maxLength={2000} value={description} onChange={event=>{typed.current=true;setDescription(event.target.value);setPrompt('');}} placeholder="Dark background, blue accents, roomy lists…" />
          <button type="button" onClick={makePrompt}>Create AI prompt</button>
          {prompt && <><label htmlFor="theme-prompt">Copy this prompt into your AI app</label><textarea id="theme-prompt" rows={7} value={prompt} readOnly onFocus={event=>event.target.select()} /><button type="button" onClick={()=>download(prompt,'text/markdown','relicrat-theme-guidelines.md')}>Download AI guidelines (.md)</button></>}
        </details>
        <details><summary>Import or export a theme</summary>
          <p>Paste a theme JSON object, including the response from your AI app. Importing validates it and opens a preview.</p>
          <label htmlFor="theme-import">Theme JSON (up to 8 KB)</label><textarea id="theme-import" maxLength={8192} rows={6} value={importText} onChange={event=>{typed.current=true;setImportText(event.target.value);}} />
          <div className="setup-actions"><button type="button" disabled={!importText.trim()} onClick={importTheme}>Import and preview</button><button type="button" onClick={exportTheme}>Export current draft</button></div>
        </details>
      </fieldset>}
      {!reopened && outcome}
    </div>}
  </section>;
}
