import { forgetWords } from './navigation';
export type BarcodeReading = {value:string;format:string;supplement?:string|null};
export type CollectionTypeId = 'other'|'record'|'comic'|'movie'|'game';
export type ComicField = 'issue_number'|'publisher'|'edition'|'notes';
export type MovieField = 'media_format'|'studio'|'edition'|'notes';
export type EntryField = 'title'|RecordField|ComicField|MovieField;
export type GameContents = Partial<Record<'media'|'packaging'|'manual'|'inserts', 'present'|'missing'|'not_applicable'>>;
export type GameReleaseDetails = { platform?: string | null; region?: string | null; edition?: string | null };
export type InventoryCopy = {
  storage_location_name?:string|null; preview_photo_id?:string|null; preview_photo_role?:string|null;
  custom_collection_name?:string|null; custom_collection_id?:string|null; custom_details?:Record<string,string|boolean|string[]>;
  game_contents?: GameContents;
  barcode: Partial<BarcodeReading>;
  id: string; title: string | null; description: string | null;
  collection_type: CollectionTypeId; record_details: { artist?: string; format?: string }; comic_details: {issue_number?:string;publisher?:string}; movie_details?: {media_format?:string;studio?:string};
  edition_label: string | null; details_revision: number;
  catalog_item_id: string | null; release_id: string | null;
  identification_status: string; identification_revision: number;
  storage_location_id: string | null; storage_revision: number;
  ownership_status: string; created_at: string; updated_at: string;
};
export type Location = { id: string; name: string; parent_id: string | null };
export type CatalogCover = {provider:string;candidate_id:string;title:string;cover_url:string;source_url:string;provider_label:string};
export type Photo = { role?:string;source_provider?:string|null;source_id?:string|null;source_url?:string|null; id: string; owned_copy_id: string; content_type: string; byte_size: number };
export type Movement = { id: string; before_location_id: string | null; after_location_id: string | null; after_revision: number; created_at: string };
export type RunSave = <T>(action: () => Promise<T>) => Promise<T | undefined>;
const titleName = (copy:InventoryCopy) => copy.title || copy.description || 'Untitled copy';
export const copyName = (copy: InventoryCopy) => copy.collection_type==='comic' && copy.comic_details?.issue_number
  ? `${titleName(copy)} ${copy.comic_details.issue_number.startsWith('#') ? '' : '#'}${copy.comic_details.issue_number}`
  : copy.collection_type==='record' && copy.record_details?.artist ? `${copy.record_details.artist} — ${titleName(copy)}` : titleName(copy);

// Use the whole known path; codes distinguish only otherwise identical labels.
export function locationNames(locations: Location[], visibleIds = locations.map(place => place.id), unavailable: ReadonlySet<string> = new Set()) {
  const places = new Map(locations.map(place => [place.id, place]));
  const visible = new Set(visibleIds);
  const paths = new Map<string, string>();
  for (const place of places.values()) {
    const names: string[] = [];
    const visited = new Set<string>();
    let id: string | null = place.id;
    while (id) {
      if (visited.has(id)) { names.unshift('Parent path unavailable'); break; }
      visited.add(id);
      const ancestor = places.get(id);
      if (!ancestor) { names.unshift(unavailable.has(id) ? 'Parent name could not be loaded' : 'Loading parent…'); break; }
      names.unshift(ancestor.name || 'Location name unknown');
      id = ancestor.parent_id;
    }
    paths.set(place.id, names.join(' / '));
  }
  const matchingPaths = new Map<string, string[]>();
  for (const [id, path] of paths) {
    if (visible.has(id)) matchingPaths.set(path, [...(matchingPaths.get(path) || []), id]);
  }
  return (id: string | null) => {
    if (!id) return 'Unassigned';
    const path = paths.get(id);
    if (!path) return unavailable.has(id) ? 'Location name could not be loaded' : 'Loading location…';
    const duplicates = matchingPaths.get(path) || [];
    if (duplicates.length < 2) return path;
    return `${path} · ${id.slice(0, 8)}`;
  };
}
export type RecordField = 'artist' | 'format' | 'edition' | 'notes';
export type CollectionSettings = { status: 'not_started'|'skipped'|'configured'; records_enabled: boolean; default_type: CollectionTypeId; record_fields: RecordField[]; movies_enabled?: boolean; movie_fields?: MovieField[]; comics_enabled?: boolean; comic_fields?: ComicField[]; games_enabled?: boolean; revision: number };
export type TypeField = { key: EntryField; label: string; max_length: number; placeholder: string; suggested: boolean; input?: 'text'|'autocomplete'|'select'; options?: string[] };
export type BrowseGrouping = {field:'artist'|'title';plural_label:string;unknown_label:string;order:'title'|'issue_number'};
export type BarcodeLookupConfig={provider:string;action_label:string;max_results:number;field_mappings:Record<string,string>;value_maps:Record<string,Record<string,string>>;cover_art:boolean};
export type CollectionType = { title_lookup?:{provider:string}|null; lookup?:BarcodeLookupConfig|null; barcode_formats?: string[]; grouping: BrowseGrouping|null; schema_version: 1; id: CollectionTypeId; label: string; plural_label: string; title: TypeField; fields: TypeField[]; entry_order: EntryField[] };
export type CollectionTypes = Record<CollectionTypeId, CollectionType>;

export class ApiError extends Error {
  constructor(message: string, public status: number, public unreadable = false) { super(message); }
  get uncertain() { return this.status === 0 || this.status >= 500; }
}

// Reads sent together all fail when a session ends. Ask to leave once; after a stay, the next action may ask again.
let openingLogin = false;
// The last answer said that nobody is signed in. Unsaved work may still be on screen, but no other screen is shown.
let signedOut = false;
export const sessionOver = () => signedOut;
// Sign-in is loading in place of this page, which nobody refused.
let loading = false;
export const loginLoading = () => loading;
const hide = () => { if (signedOut) document.documentElement.style.visibility = 'hidden'; };
if (typeof window !== 'undefined') {
  // Added before any screen's own leave warning. With no question to answer, nothing stays on show while sign-in loads.
  window.addEventListener('beforeunload', event => { if (signedOut) setTimeout(() => {
    if (!event.defaultPrevented) hide();
    // Without this event the answer is unknown, so take it as a stay.
    else if (!('navigation' in window)) loading = false;
  }); }, true);
  // Back while sign-in loads cancels it, and would leave a hidden page.
  window.addEventListener('popstate', event => { if (loading) { event.stopImmediatePropagation(); loadLogin(); } }, true);
  // A browser may keep this page and bring it back for an instant on Back, before it reloads.
  window.addEventListener('pagehide', hide);
}
const actions = ['click', 'input', 'submit'];
// Going back to the text after a stay is not a new action: suggestions read while typing must not ask again.
function allowLogin(event: Event) {
  if (event.type !== 'submit' && event.target instanceof Element && event.target.closest('input,textarea,label')) return;
  openingLogin = false;
  for (const type of actions) window.removeEventListener(type, allowLogin, true);
}
export function openLogin() {
  signedOut = true; forgetWords();
  if (openingLogin || loading) return;
  openingLogin = true;
  for (const type of actions) window.addEventListener(type, allowLogin, true);
  loadLogin();
}
function loadLogin() {
  // A refusal is reported before `replace` returns.
  const pages = (window as { navigation?: EventTarget }).navigation, stayed = () => { loading = false; };
  loading = true;
  pages?.addEventListener('navigateerror', stayed);
  window.location.replace('/login');
  pages?.removeEventListener('navigateerror', stayed);
}

// A screen kept in memory reads nothing when it is shown again, so ask in the background whether the session still
// stands. Only a 401 acts on the answer; a failed read changes nothing. Quick presses share one question, and
// presses while it is unanswered share that one too. `askAgain` offers sign-in again after a stay.
let sessionCheck: ReturnType<typeof setTimeout> | undefined, checking = false, asked = false;
export function checkSession(askAgain = false) {
  if (askAgain) { openingLogin = false; asked = true; }
  if (checking) return;
  clearTimeout(sessionCheck);
  sessionCheck = setTimeout(async () => {
    checking = true; asked = false;
    try { await api('collection-settings'); } catch { /* Only a 401 matters, and it has opened sign-in. */ }
    checking = false;
    // Asked for during a check that could not settle it, so check once more.
    if (asked && signedOut && !openingLogin) checkSession();
  }, 200);
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const wasOver = signedOut;
  let response: Response;
  try {
    response = await fetch(`/api/v1/${path}`, { ...options, cache: 'no-store', signal: options.signal || AbortSignal.timeout(35_000) });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApiError(options.method === 'POST'
      ? 'Save could not be confirmed. Reload and inspect the record before trying again.'
      : 'Cannot reach the inventory. Check the service, then reload.', 0);
  }
  if (response.status === 401) { openLogin(); throw new ApiError('Session ended. Sign in again.', 401); }
  // Someone signed in again elsewhere. An answer to a request from before the end proves nothing.
  if (response.ok && wasOver) { signedOut = false; document.documentElement.style.visibility = ''; }
  let body;
  try { body = await response.json(); }
  catch { throw new ApiError('The service returned an unreadable response. Reload before trying again.', response.ok ? 502 : response.status, true); }
  if (!response.ok) {
    const detail = typeof body?.detail === 'string' ? body.detail : `The request was rejected (${response.status}). Check the fields and try again.`;
    throw new ApiError(detail, response.status);
  }
  return body as T;
}
// Read a location and its ancestors, outermost first.
export async function readLocationPath(target: string, signal: AbortSignal): Promise<Location[]> {
  const path: Location[] = [];
  const visited = new Set<string>();
  let id: string | null = target;
  while (id) {
    if (visited.has(id)) throw new Error('This location has an invalid storage path.');
    visited.add(id);
    const place: Location = await api<Location>(`storage-locations/${id}`, { signal });
    path.unshift(place);
    id = place.parent_id;
  }
  return path;
}
export const jsonSave = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
// A lookup saves nothing, so it never borrows the words of an unconfirmed save or advises a reload that loses the draft.
export function lookupErrorText(error: unknown) {
  const reason = !(error instanceof ApiError) || error.status === 0 ? 'Cannot reach the lookup service. Try again or enter details manually.'
    : error.unreadable ? 'The lookup service sent an answer that could not be read. Try again or enter details manually.' : error.message;
  return `${reason} Nothing was saved. Your draft is still here.`;
}
export const errorText = (error: unknown) => error instanceof Error ? error.message : 'The request failed. Reload and try again.';

// A short code is shown only when two copies on screen would otherwise read the same.
export function copyCodes(copies:InventoryCopy[]){
 const text=(copy:InventoryCopy)=>JSON.stringify([copyName(copy),copy.edition_label||'',copy.storage_location_id||'']);
 const counts=new Map<string,number>();
 for(const copy of copies)counts.set(text(copy),(counts.get(text(copy))||0)+1);
 return (copy:InventoryCopy)=>(counts.get(text(copy))||0)>1?`Copy ${copy.id.slice(0,8)}`:'';
}
