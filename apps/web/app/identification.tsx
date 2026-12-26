'use client';

import ObservationInput from './observation-input';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, errorText, jsonSave, type InventoryCopy, type GameReleaseDetails, type RunSave } from '../lib/inventory-client';

type Category = { id: string; name: string };
type Item = { id: string; category_id: string; canonical_name: string };
export type Release = { id: string; catalog_item_id: string; name: string | null; game_details?: GameReleaseDetails | null };
type History = { id: string; before_catalog_item_id: string | null; after_catalog_item_id: string; before_release_id: string | null; after_release_id: string | null; after_revision: number; created_at: string };
type Props = { copy: InventoryCopy; runSave: RunSave; locked: boolean; saved: (copy: InventoryCopy) => void; failed: (error: unknown) => void };
export const releaseName = (release: Release) => {
  const game = release.game_details;
  return [release.name, game?.platform, game?.region, game?.edition].filter(Boolean).join(' · ') ||
    `Unnamed edition · ${release.id}`;
};

// Four bounded catalog/history readers share cancellation and page semantics.
export function usePage<T>(path: string | null, page: number, refresh: string) {
  const [state, setState] = useState({ items: [] as T[], busy: true, more: false, error: '' });
  useEffect(() => {
    const controller = new AbortController();
    setState({ items: [], busy: !!path, more: false, error: '' });
    if (path) api<T[]>(`${path}${path.includes('?') ? '&' : '?'}limit=21&offset=${page * 20}`, { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setState({ items: result.slice(0, 20), busy: false, more: result.length > 20, error: '' }); })
      .catch(problem => { if (!controller.signal.aborted) setState({ items: [], busy: false, more: false, error: errorText(problem) }); });
    return () => controller.abort();
  }, [path, page, refresh]);
  return state;
}
export function Pages({ label, page, more, disabled, select }: { label: string; page: number; more: boolean; disabled: boolean; select: (value: number) => void }) {
  if (page === 0 && !more) return null;
  return <nav className="pagination" aria-label={label}><button type="button" className="quiet" disabled={disabled || page === 0} onClick={() => select(page - 1)}>Previous</button><span>Page {page + 1}</span><button type="button" className="quiet" disabled={disabled || !more} onClick={() => select(page + 1)}>Next</button></nav>;
}

export default function Identification({ copy, runSave, locked, saved, failed }: Props) {
  const [current, setCurrent] = useState<Item | null>(null);
  const [currentRelease, setCurrentRelease] = useState<Release | null>(null);
  const [selected, setSelected] = useState<Item | null>(null);
  const [edition, setEdition] = useState<Release | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [searchVersion, setSearchVersion] = useState(0);
  const [page, setPage] = useState(0);
  const [releasePage, setReleasePage] = useState(0);
  const [categoryPage, setCategoryPage] = useState(0);
  const [historyPage, setHistoryPage] = useState(0);
  const [category, setCategory] = useState<Category | null>(null);
  const [newCategory, setNewCategory] = useState('');
  const [newItem, setNewItem] = useState('');
  const game = copy.collection_type === 'game';
  const [gameRelease, setGameRelease] = useState<GameReleaseDetails>({});
  const gameReleaseFields = ['platform', 'region', 'edition'] as const;
  const gameReleaseReady = gameReleaseFields.some(field => gameRelease[field]?.trim());
  const [newRelease, setNewRelease] = useState('');
  const [addingEdition, setAddingEdition] = useState(false);
  const editionDisclosure = useRef<HTMLDetailsElement>(null);
  const [refresh, setRefresh] = useState(0);
  const items = usePage<Item>(`catalog/items?q=${encodeURIComponent(search)}${game?'&video_game=true':''}`, page, `${refresh}-${searchVersion}`);
  const releases = usePage<Release>(selected ? `catalog/items/${selected.id}/releases` : null, releasePage, String(refresh));
  const categories = usePage<Category>('catalog/categories', categoryPage, String(refresh));
  const history = usePage<History>(`inventory/${copy.id}/reconciliations`, historyPage, `${refresh}-${copy.identification_revision}`);

  useEffect(() => {
    const controller = new AbortController(), options = { signal: controller.signal };
    setReady(false); setError('');
    Promise.all([
      copy.catalog_item_id ? api<Item>(`catalog/items/${copy.catalog_item_id}`, options) : Promise.resolve(null),
      copy.catalog_item_id && copy.release_id ? api<Release>(`catalog/items/${copy.catalog_item_id}/releases/${copy.release_id}`, options) : Promise.resolve(null),
    ]).then(([item, release]) => {
      if (controller.signal.aborted) return;
      setCurrent(item); setCurrentRelease(release); setSelected(item); setEdition(release); setReleasePage(0); setHistoryPage(0); setReady(true);
    }).catch(problem => { if (!controller.signal.aborted) setError(errorText(problem)); });
    return () => controller.abort();
  }, [copy.id, copy.catalog_item_id, copy.release_id, copy.identification_revision, refresh]);

  function choose(item: Item) {
    if (item.id === selected?.id) return;
    setSelected(item); setEdition(null); setReleasePage(0); setNewRelease(''); setGameRelease({}); setAddingEdition(false); setNotice('');
  }
  async function create(event: FormEvent, kind: 'category' | 'item' | 'release') {
    event.preventDefault(); if (locked || !ready) return;
    try {
      await runSave(async () => {
        setError(''); setNotice('');
        if (kind === 'category') {
          const result = await api<Category>('catalog/categories', jsonSave({ name: newCategory.trim() }));
          setCategory(result); setNewCategory(''); setNotice('Category added.');
        } else if (kind === 'item' && (game || category)) {
          const result = await api<Item>('catalog/items', jsonSave({ ...(game ? {video_game:true} : {category_id:category!.id}), canonical_name: newItem.trim() }));
          choose(result); setNewItem(''); setNotice('Collectible added. Choose an edition below, then Save catalog match to apply it to this copy.');
        } else if (kind === 'release' && selected) {
          const result = await api<Release>(`catalog/items/${selected.id}/releases`, jsonSave(game
            ? {game_details:Object.fromEntries(gameReleaseFields.map(field => [field, gameRelease[field]?.trim() || null]))}
            : {name:newRelease.trim()}));
          setEdition(result); setNewRelease(''); setGameRelease({}); setAddingEdition(false); editionDisclosure.current?.querySelector('summary')?.focus(); setNotice('Edition added and selected. Save catalog match to apply it to this copy.');
        }
      });
    } catch (problem) { setError(errorText(problem)); failed(problem); }
  }
  async function identify(event: FormEvent) {
    event.preventDefault(); if (!selected || locked || !ready || releases.busy || releases.error) return;
    try {
      await runSave(async () => {
        setError(''); setNotice('');
        const result = await api<InventoryCopy>(`inventory/${copy.id}/reconcile`, jsonSave({ catalog_item_id: selected.id, release_id: edition?.id || null, expected_revision: copy.identification_revision }));
        saved(result); setNotice('Catalog match saved.');
      });
    } catch (problem) { setError(errorText(problem)); failed(problem); }
  }
  const disabled = locked || !ready;
  const editionOptions = edition && !releases.items.some(item => item.id === edition.id) ? [edition, ...releases.items] : releases.items;
  const categoryOptions = category && !categories.items.some(item => item.id === category.id) ? [category, ...categories.items] : categories.items;
  function itemLabel(id: string | null) {
    if (!id) return 'Not identified';
    return [current, selected, ...items.items].find(item => item?.id === id)?.canonical_name || `Collectible ${id.slice(0, 8)}`;
  }
  function editionLabel(id: string | null) {
    if (!id) return 'None';
    const known = [currentRelease, edition, ...releases.items].find(item => item?.id === id);
    return known ? releaseName(known) : `Edition ${id.slice(0, 8)}`;
  }
  const pending = !!selected && (selected.id !== copy.catalog_item_id || (edition?.id || null) !== copy.release_id || copy.identification_status !== 'identified');
  return <div className="identification">
    <h3>Shared catalog match</h3>
    <p className="hint">Optional: match this copy to a shared catalog record. Matching keeps the title and edition labels you entered for this copy.</p>
    {!ready ? <p role="status">{error ? 'Saved details could not be loaded.' : 'Loading saved details…'}</p> : <p className="current-identification">Saved: <strong>{current?.canonical_name || 'Not identified yet'}</strong>{currentRelease ? ` · ${releaseName(currentRelease)}` : current ? ' · Edition not specified' : ''}</p>}
    {error && <p className="error" role="alert">{error}</p>}
    <p className="notice" role="status">{notice}</p>
    {(error || items.error || categories.error || releases.error || history.error) && <button type="button" className="quiet" disabled={locked} onClick={() => setRefresh(value => value + 1)}>Reload details</button>}
    <form aria-label="Search collectibles" onSubmit={event => { event.preventDefault(); setPage(0); setSearch(query.trim()); setSearchVersion(value => value + 1); }}><fieldset disabled={disabled}><label htmlFor="catalog-search">Find a collectible</label><input id="catalog-search" maxLength={200} value={query} onChange={event => setQuery(event.target.value)} placeholder="e.g. Orbital Otter #1" /><button type="submit">Search collectibles</button></fieldset></form>
    {items.busy ? <p role="status">Searching collectibles…</p> : items.error ? <p role="alert" className="error">{items.error} Use Reload details to try again.</p> : <>
      {items.items.length ? <fieldset className="catalog-results" disabled={disabled}><legend>Matching collectibles · {items.items.length}{page||items.more?' on this page':''}</legend>{items.items.map(item => <label key={item.id} className="catalog-choice"><input type="radio" name="catalog-item" checked={item.id === selected?.id} onChange={() => choose(item)} /><span>{item.canonical_name}{items.items.some(other=>other.id!==item.id&&other.canonical_name===item.canonical_name)&&<small>Code {item.id.slice(0, 8)}</small>}</span></label>)}</fieldset> : <p className="hint">No matching collectibles. Try another search or add one below.</p>}
      <Pages label="Collectible pages" page={page} more={items.more} disabled={locked || items.busy} select={setPage} />
    </>}
    <details className="new-location"><summary>Can’t find it? Add a collectible</summary>
      <p className="hint">Search first to avoid duplicates. Add shared details here; each physical copy keeps its own photos, storage and history.</p>
      {game ? <form aria-label="Add game title" onSubmit={event => create(event, 'item')}>
        <fieldset disabled={disabled}><label htmlFor="catalog-game-title">Catalog game title</label>
          <input id="catalog-game-title" required maxLength={500} value={newItem} onChange={event => setNewItem(event.target.value)} />
          <button disabled={!newItem.trim()} type="submit">Add game title</button>
        </fieldset>
      </form> : <>
      <form aria-label="Add collectible" onSubmit={event => create(event, 'item')}><fieldset disabled={disabled || categories.busy || !!categories.error}><label htmlFor="catalog-category">Category</label><select id="catalog-category" value={category?.id || ''} onChange={event => setCategory(categoryOptions.find(item => item.id === event.target.value) || null)}><option value="">Choose a category</option>{categoryOptions.map(item => <option key={item.id} value={item.id}>{item.name}{categoryOptions.some(other=>other.id!==item.id&&other.name===item.name)?` · ${item.id.slice(0, 8)}`:''}</option>)}</select><label htmlFor="catalog-name">Collectible name</label><input id="catalog-name" required maxLength={500} value={newItem} onChange={event => setNewItem(event.target.value)} /><button disabled={!category || !newItem.trim()} type="submit">Add collectible</button></fieldset></form>
      {categories.busy && <p role="status">Loading categories…</p>}{categories.error && <p role="alert" className="error">{categories.error} Use Reload details.</p>}<Pages label="Category pages" page={categoryPage} more={categories.more} disabled={disabled || categories.busy} select={setCategoryPage} />
      <form aria-label="Add category" onSubmit={event => create(event, 'category')}><fieldset disabled={disabled}><label htmlFor="category-name">New category name</label><input id="category-name" required maxLength={200} value={newCategory} onChange={event => setNewCategory(event.target.value)} /><button disabled={!newCategory.trim()} type="submit">Add category</button></fieldset></form>
      </>}
    </details>
    {selected && <section aria-label="Choose collectible details" className="collectible-details">
      <form id="save-identification" aria-label="Save catalog match" onSubmit={identify}><fieldset disabled={disabled}>
        <p>Collectible: <strong>{selected.canonical_name}</strong></p>
        <label htmlFor="catalog-release">Edition or variant</label><select id="catalog-release" value={edition?.id || ''} disabled={releases.busy || !!releases.error} onChange={event => { setEdition(editionOptions.find(item => item.id === event.target.value) || null); setNotice(''); }}><option value="">Edition not specified</option>{editionOptions.map(item => <option key={item.id} value={item.id}>{releaseName(item)}{editionOptions.some(other=>other.id!==item.id&&releaseName(other)===releaseName(item))?` · ${item.id.slice(0, 8)}`:''}</option>)}</select>
        {releases.busy && <p role="status">Loading editions…</p>}{releases.error && <p className="error" role="alert">{releases.error} Use Reload details before saving.</p>}<Pages label="Edition pages" page={releasePage} more={releases.more} disabled={disabled || releases.busy} select={setReleasePage} />
      </fieldset></form>
      <details ref={editionDisclosure} open={addingEdition} onToggle={event => setAddingEdition(event.currentTarget.open)} className="new-location">
        <summary>{game ? 'Add a game release' : 'Add an edition or variant'}</summary>
        <p className="hint">{game ? 'Enter any release details you know. Use Save catalog match to link this physical copy.' : 'Missing from the list? Add a name such as First printing, Copper cover or Blue vinyl. Then use Save catalog match to apply it to this copy.'}</p>
        <form aria-label={game?'Add game release':'Add edition'} onSubmit={event => create(event, 'release')}>
          <fieldset disabled={disabled || releases.busy || !!releases.error}>
            {game ? gameReleaseFields.map(field => {
              const label = {platform:'Platform',region:'Region',edition:'Edition'}[field];
              return <div key={field}>
                <label htmlFor={`game-release-${field}`}>{label}</label>
                <ObservationInput id={`game-release-${field}`}
                  field={{max_length:field==='edition'?500:100,placeholder:''}}
                  suggestionsPath={`collection-settings/game-suggestions/${field}`}
                  value={gameRelease[field]||''} change={value=>setGameRelease({...gameRelease,[field]:value})}/>
              </div>;
            }) : <><label htmlFor="release-name">Edition or variant name</label>
              <input id="release-name" required maxLength={500} value={newRelease} onChange={event => setNewRelease(event.target.value)} /></>}
            <button disabled={game ? !gameReleaseReady : !newRelease.trim()} type="submit">{game ? 'Add game release' : 'Add edition'}</button>
          </fieldset>
        </form>
      </details>
      {pending && <p className="hint" role="status">Not saved to this copy yet: <strong>{selected.canonical_name}{edition ? ` · ${releaseName(edition)}` : ' · Edition not specified'}</strong></p>}
      <p className="hint">{!edition && copy.release_id ? 'Saving without an edition removes this copy’s current edition. Its history is kept.' : 'The edition is optional. This is your own identification. RelicRat has not checked it.'}</p>
      <button className="primary" type="submit" form="save-identification" disabled={disabled || releases.busy || !!releases.error || !pending}>Save catalog match</button>
    </section>}
    <details className="movement-history"><summary>Match history</summary><p className="hint">Oldest first. Matches not listed above show a short code.</p>{history.busy ? <p role="status">Loading details history…</p> : history.error ? <p className="error" role="alert">{history.error} Use Reload details.</p> : history.items.length ? <ol>{history.items.map(event => <li key={event.id}><span>{itemLabel(event.before_catalog_item_id)} to {itemLabel(event.after_catalog_item_id)}</span><small>Edition: {editionLabel(event.before_release_id)} to {editionLabel(event.after_release_id)}</small><small>{new Date(event.created_at).toLocaleString()}</small></li>)}</ol> : <p>No detail changes recorded.</p>}<Pages label="Match history pages" page={historyPage} more={history.more} disabled={locked || history.busy} select={setHistoryPage} /></details>
  </div>;
}
