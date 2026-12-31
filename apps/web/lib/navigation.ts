// Addresses and history entries for the screens at "/". The rules are in docs/decisions/0015-screen-history.md.
// Nothing here imports the app, so the server pages, the browser and the unit tests all use the same file.

export type Sort = ''|'recent'|'title'|'artist';
// How a list is grouped: by the collection's own groups, not at all, or by place. Without one the list decides.
export type Mode = 'groups'|'copies'|'place';
export type Screen = 'home'|'items'|'move'|'locations'|'unassigned'|'location'|'check'|'item'|'add'|'import'|'appearance'|'manage';
export type Route = {
  screen: Screen;
  // The item, the location, or for `add` and `move` the location it was started from.
  id?: string;
  // A built-in type or custom:<id>. Empty means every item.
  collection?: string;
  batch?: string;
  // Manage collections: new, defaults, a built-in type or custom:<id>.
  part?: string;
  // Shows results for words that are kept for this signed-in visit, never in the address.
  searching?: boolean;
  group?: string;
  sort?: Sort;
  covers?: boolean;
  mode?: Mode;
  storage?: string;
  // `move` only: the items were chosen on the page of the location in `storage`, not in a filtered list.
  inside?: boolean;
  page?: number;
  groupPage?: number;
  groupItems?: number;
  places?: number;
};
export type Extra = { search?: string; storageLabel?: string };
export type Place = { route: Route; bad?: true; extra: Extra; scroll: number };

const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isId = (value: unknown): value is string => typeof value === 'string' && value.length === 36 && idPattern.test(value);
const types = ['other','record','comic','movie','game'];
const isCollection = (value: string) => types.includes(value) || value.startsWith('custom:') && isId(value.slice(7));
const lists: Screen[] = ['items','move','unassigned','location','check'];
const named: Screen[] = ['items','move','locations','unassigned','check','add','import','appearance','manage'];

type Params = Record<string, string|string[]|undefined>;
export function readParams(search: string): Params {
  const params: Params = {};
  for (const [key, value] of new URLSearchParams(search)) params[key] = key in params ? [String(params[key]), value] : value;
  return params;
}

// `bad` means the address asks for something that cannot exist, so there is nothing to show.
export function parseRoute(params: Params): { route: Route; bad?: true } {
  const text = (key: string) => params[key];
  const bad = { route: { screen: 'home' as const }, bad: true as const };
  const screen = text('screen') ?? (text('item') !== undefined ? 'item' : text('location') !== undefined ? 'location' : 'home');
  if (screen !== 'home' && screen !== 'item' && screen !== 'location' && !named.includes(screen as Screen)) return bad;
  const route: Route = { screen: screen as Screen };
  const needsId = screen === 'item' || screen === 'location' || screen === 'check';
  const id = text(screen === 'item' ? 'item' : 'location');
  if (needsId || (screen === 'add' || screen === 'move') && id !== undefined) {
    if (!isId(id)) return bad;
    route.id = id.toLowerCase();
  }
  if (['items','move','add'].includes(screen as string)) {
    const collection = text('collection');
    if (collection !== undefined) {
      if (typeof collection !== 'string' || !isCollection(collection)) return bad;
      route.collection = collection;
    }
  }
  if (screen === 'items' || screen === 'move') {
    const batch = text('import');
    if (batch !== undefined) { if (!isId(batch)) return bad; route.batch = batch; }
    const storage = text('storage');
    if (storage !== undefined) { if (storage !== 'unassigned' && !isId(storage)) return bad; route.storage = storage; }
    if (screen === 'move' && storage && text('inside') === '1') route.inside = true;
  }
  if (screen === 'manage') {
    const part = text('part');
    if (part !== undefined) {
      if (typeof part !== 'string' || part !== 'new' && part !== 'defaults' && (part === 'game' || !isCollection(part))) return bad;
      route.part = part;
    }
  }
  // Settings only change how a list looks, so an unreadable one falls back to its default.
  const count = (key: string) => {
    const value = text(key);
    return typeof value === 'string' && /^[1-9]\d{0,5}$/.test(value) && Number(value) > 1 ? Number(value) - 1 : undefined;
  };
  if (lists.includes(route.screen)) {
    const sort = text('sort');
    if (sort === 'recent' || sort === 'title' || sort === 'artist') route.sort = sort;
    if (text('view') === 'covers') route.covers = true;
    const mode = text('show');
    if (mode === 'groups' || mode === 'copies' || mode === 'place') route.mode = mode;
    if (text('searched') === '1') route.searching = true;
    route.page = count('page');
    const group = text('group');
    if (screen === 'items') {
      if (typeof group === 'string' && /^[0-9a-z]{1,12}$/.test(group)) { route.group = group; route.groupItems = count('groupitems'); }
      route.groupPage = count('groups');
    }
  }
  if (['locations','location','check'].includes(screen as string)) route.places = count('places');
  return { route: tidy(route) };
}

function tidy(route: Route): Route {
  return Object.fromEntries(Object.entries(route).filter(([, value]) => value)) as Route;
}

export function routeHref(route: Route): string {
  const params = new URLSearchParams();
  const set = (key: string, value?: string|false) => { if (value) params.set(key, value); };
  const { screen } = route;
  if (named.includes(screen)) set('screen', screen);
  set(screen === 'item' ? 'item' : 'location', route.id);
  set('collection', route.collection); set('import', route.batch); set('part', route.part); set('storage', route.storage); set('inside', route.inside && '1');
  set('searched', route.searching && '1'); set('sort', route.sort); set('view', route.covers && 'covers'); set('show', route.mode);
  for (const [key, value] of [['page',route.page],['groups',route.groupPage],['places',route.places]] as const) set(key, value ? String(value + 1) : '');
  set('group', route.group); set('groupitems', route.group && route.groupItems ? String(route.groupItems + 1) : '');
  // A colon is allowed in a query, and custom:<id> stays readable with it.
  const query = params.toString().replaceAll('%3A', ':');
  return query ? '/?' + query : '/';
}
export const parseHref = (href: string) => parseRoute(readParams(href.split('?')[1]?.split('#')[0] || ''));

// Sign-in is given the same settings, rebuilt from a route it has checked. No other address can pass through it.
export const loginHref = (route: Route) => '/login' + routeHref(route).slice(1);

// Two routes with one key are the same screen: moving between them changes its entry instead of adding one.
// On a wide window the opening screen is the list of all items, so they are one screen there.
export function routeKey(route: Route, wide = false): string {
  const screen = wide && route.screen === 'home' ? 'items' : route.screen;
  return JSON.stringify([screen, route.id||'', route.collection||'', route.batch||'', route.part||'', screen !== 'move' && !!route.searching, route.group||'']);
}

// A group is named by a title or an artist, which must stay out of addresses. This short code stands for it.
export function groupCode(value: string|null): string {
  if (value === null) return '0';
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (const letter of value) {
    const code = letter.codePointAt(0)!;
    a = Math.imul(a ^ code, 2654435761); b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ a >>> 16, 2246822507) ^ Math.imul(b ^ b >>> 13, 3266489909);
  b = Math.imul(b ^ b >>> 16, 2246822507) ^ Math.imul(a ^ a >>> 13, 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

// The words of this signed-in visit are in the tab's session storage and an entry only names them. Sign-out, a 401
// and the sign-in page remove them, so entries from an earlier visit have nothing to read.
const WORDS = 'relicrat.words';
export function forgetWords(win: Window = window) { try { win.sessionStorage.removeItem(WORDS); } catch { /* Storage is off, so nothing was kept. */ } }

export type Step = { route: Route; extra: Extra };
// What a step would leave behind. `hold` refuses and explains. `ask` says what happens to a draft.
export type Leave = null | { hold: () => void } | { ask: string; question?: string };
type Check = {
  shown: () => boolean;
  // `next` is where the step goes, or null when it only closes something here.
  leave: (next: Step|null) => Leave;
  // True when `next` would replace this draft, even while another screen covers it.
  replaced?: (next: Step) => boolean;
};
export type Layer = Check & {
  name: string; open: boolean; close: () => void;
  // True while closing it would lose something that its own controls would not.
  loses: () => boolean;
  // Shown above whatever screen there is, so it moves with it and is never closed for it.
  above?: boolean;
};
type Entry = { index: number; href: string; trail: string[]; layers: string[]; extra: Extra; scroll: number };
type Hooks = {
  // Put a screen back.
  show: (place: Place) => void;
  moved?: (previous: Route|null) => void;
  // True when nobody is signed in any more, so no other screen may be shown. It asks for sign-in itself.
  ended?: () => boolean;
  // Shows the Add an item draft whose save is running or unclear, and nothing else. Does nothing without one.
  rescue?: () => void;
  // True while another page loads in place of this one. A step in history would cancel that.
  leaving?: () => boolean;
};
const QUIET = 60, LOST = 1000, DRAWN = 250, TRAIL = 50, WORDS_KEPT = 200;
const actions = ['input','keydown','pointerdown','click'];

type Words = { visit: string; last: number; kept: Record<string, Extra> };
function readWords(win: Window): Words|null {
  try {
    const value = JSON.parse(win.sessionStorage.getItem(WORDS) || 'null');
    return typeof value?.visit === 'string' && Number.isInteger(value.last) && value.kept && typeof value.kept === 'object' ? value : null;
  } catch { return null; }
}
function saveWords(win: Window, words: Words): boolean {
  try { win.sessionStorage.setItem(WORDS, JSON.stringify(words)); return true; } catch { return false; }
}
function recall(win: Window, name: unknown): Extra {
  const [visit, key] = typeof name === 'string' ? name.split(':') : [], words = readWords(win), extra: Extra = {};
  const found = key && words?.visit === visit ? words!.kept[key] : undefined;
  if (typeof found?.search === 'string') extra.search = found.search;
  if (typeof found?.storageLabel === 'string') extra.storageLabel = found.storageLabel;
  return extra;
}
const sameExtra = (a: Extra, b: Extra) => (a.search||'') === (b.search||'') && (a.storageLabel||'') === (b.storageLabel||'');

function readState(win: Window): Entry|null {
  const value = win.history.state?.relicrat;
  if (!value || !Number.isInteger(value.index) || !Array.isArray(value.trail) || !Array.isArray(value.layers)) return null;
  return { index: value.index, trail: value.trail.map(String), layers: value.layers.map(String), extra: recall(win, value.words),
    href: win.location.pathname + win.location.search, scroll: Number(value.scroll) || 0 };
}

export function createNavigation() {
  let win: Window & typeof globalThis;
  let hooks: Hooks|null = null;
  let cur: Entry;
  let view: { route: Route; extra: Extra }|null = null;
  let wide = false, replacing = false, arrived = false, queued = false, visit = '';
  // Answers already given. They last until the collector does something else.
  const agreed = new Set<string>();
  // A move this module asked the browser for. Until it lands, new steps wait.
  let travel: { to: number; restoring: boolean; timer?: ReturnType<typeof setTimeout>; land?: () => void }|null = null;
  let waiting: (() => void)[] = [];
  // The app was told to show something else, so what it last reported is out of date until it draws again.
  let drawing: ReturnType<typeof setTimeout>|undefined;
  let scrollTo: { y: number; stop: () => void }|null = null;
  const layers: Layer[] = [], checks: Check[] = [], ignored = new Set<Layer>();
  // What each entry of this visit last showed, so an on-screen Back can show it before the browser arrives there.
  const memory = new Map<number, Entry>();
  const key = (href: string) => { const { route, bad } = parseHref(href); return bad ? 'bad:' + href : routeKey(route, wide); };
  const redraw = () => { clearTimeout(drawing); drawing = setTimeout(() => { drawing = undefined; reconcile(); }, DRAWN); };

  // Next.js replaces these two methods to follow address changes, and would later write its own copy of the address
  // back over a newer entry. The app has one page there, so the browser's own methods are used and its keys are kept.
  function write(kind: 'pushState'|'replaceState', entry: Entry) {
    const { href, extra, ...saved } = entry;
    (win as typeof globalThis).History.prototype[kind].call(win.history, { ...win.history.state, relicrat: { ...saved, words: nameWords(extra) } }, '', href);
  }
  function nameWords(extra: Extra): string|undefined {
    const words = readWords(win);
    // Removed or started again since this page opened: that visit is over, so nothing more is kept for it.
    if (!extra.search && !extra.storageLabel || !words || words.visit !== visit) return undefined;
    let key = Object.keys(words.kept).find(at => sameExtra(words.kept[at], extra));
    if (!key) {
      key = String(++words.last); words.kept[key] = { search: extra.search, storageLabel: extra.storageLabel };
      delete words.kept[words.last - WORDS_KEPT];
      if (!saveWords(win, words)) return undefined;
    }
    return visit + ':' + key;
  }
  function replace(entry: Entry) { cur = entry; memory.set(cur.index, cur); write('replaceState', cur); }
  function push(href: string, extra: Extra, open: string[]) {
    replace({ ...cur });
    for (const index of [...memory.keys()]) if (index > cur.index) memory.delete(index);
    cur = { index: cur.index + 1, href, extra, layers: open, scroll: open.length ? cur.scroll : 0, trail: [...cur.trail, cur.href].slice(-TRAIL) };
    memory.set(cur.index, cur);
    write('pushState', cur);
  }
  function remember() { memory.set(cur.index, cur); }
  function previous(match?: (route: Route) => boolean): number {
    for (let at = cur.trail.length - 1; at >= 0; at--) {
      if (key(cur.trail[at]) === key(cur.href)) continue;
      if (!match || match(parseHref(cur.trail[at]).route)) return at;
    }
    return -1;
  }

  function travelTo(index: number, options: { restoring?: boolean; land?: () => void } = {}) {
    const here = readState(win)?.index ?? cur.index;
    travel = { to: index, restoring: !!options.restoring, land: options.land };
    if (options.restoring) { settle(); return; }
    travel.timer = setTimeout(lost, LOST);
    if (index === here) { land(); return; }
    step(index - here);
  }
  function step(by: number) { if (!hooks?.leaving?.()) win.history.go(by); }
  function land() {
    const done = travel; if (!done) return;
    clearTimeout(done.timer); travel = null;
    const here = readState(win);
    if (here && !done.restoring && cur.index !== here.index) { cur = here; if (!done.land) cur.scroll = win.scrollY; remember(); }
    done.land?.();
    const next = waiting; waiting = [];
    for (const step of next) step();
    reconcile();
  }
  // The browser had no such entry, or another page's script moved. Continue from where it really is.
  function lost() { const here = readState(win); if (here) cur = { ...cur, ...here }; land(); }
  // Back was refused, so return to the entry that is still on screen. More Back presses may already be on their way:
  // wait until the browser is quiet, then make one correction, without asking again. Correcting at once would overlap
  // the next press, and Chrome then drops the page's running requests, which can include the save Back was refused for.
  function settle() {
    if (!travel) return;
    clearTimeout(travel.timer);
    travel.timer = setTimeout(() => {
      const here = readState(win)?.index;
      if (!travel || here === undefined || here === travel.to) { land(); return; }
      travel.timer = setTimeout(lost, LOST);
      step(travel.to - here);
    }, QUIET);
  }

  // Every hold comes before any question, and one question names everything the step would leave.
  // An on-screen Back leaves the visible screen as it is, because that screen keeps its draft, save and result. It
  // only answers for a covered draft that the step would replace.
  // A destination in the app's frame keeps drafts the same way, so it asks only about one it would replace. It can be
  // pressed from anywhere, so a save that is running or unclear on the visible screen also holds it.
  function mayLeave(list: Check[], next: Step|null, by: 'browser'|'back'|'frame' = 'browser'): boolean {
    if (next && hooks?.ended?.()) return false;
    const found = list.map(item => ({ shown: item.shown(), replaced: !!next && !!item.replaced?.(next), item }))
      .filter(({ shown, replaced }) => by === 'back' ? replaced && !shown : shown || replaced)
      .map(({ replaced, item }) => { const leave = item.leave(next); return by === 'frame' && !replaced && leave && 'ask' in leave ? null : leave; });
    const holding = found.find(leave => leave && 'hold' in leave);
    if (holding && 'hold' in holding) { holding.hold(); return false; }
    const asks = new Map<string, string>();
    for (const leave of found) if (leave && 'ask' in leave && !agreed.has(leave.ask)) asks.set(leave.ask, leave.question || 'Leave this screen?');
    if (!asks.size) return true;
    const question = asks.size === 1 ? [...asks].flat().join(' ') : [...asks.keys(), 'Leave this screen?'].join('\n\n');
    if (!win.confirm(question)) return false;
    for (const ask of asks.keys()) agreed.add(ask);
    return true;
  }
  const everything = () => [...layers.filter(layer => layer.open), ...checks];

  function show(entry: Entry) {
    arrived = true; replacing = true;
    cur = entry; remember(); redraw();
    hooks?.show({ ...parseHref(entry.href), extra: entry.extra, scroll: entry.scroll });
    restoreScroll(entry.scroll);
  }

  function onPopState(event: PopStateEvent) {
    const here = readState(win);
    if (!here) {
      // A link within the page added an entry. It shows the same screen, so number it like one of ours.
      cur = { ...cur, index: cur.index + 1, href: win.location.pathname + win.location.search, trail: [...cur.trail, cur.href].slice(-TRAIL) };
      write('replaceState', cur); remember();
      return;
    }
    // Next.js would restore its own page for this entry; there is only one.
    event.stopImmediatePropagation();
    if (travel) {
      if (travel.restoring) { settle(); return; }
      if (here.index === travel.to) { land(); return; }
      clearTimeout(travel.timer); travel = null;
    }
    if (here.index === cur.index) return;
    const back = cur.index - here.index;
    const sameScreen = key(here.href) === key(cur.href);
    if (sameScreen && back > 0 && back <= cur.layers.length) {
      const closing = layers.filter(layer => layer.open && cur.layers.slice(here.layers.length).includes(layer.name));
      if (!mayLeave(closing, null)) { travelTo(cur.index, { restoring: true }); return; }
      // The list may have been sorted or paged from inside the layer, so keep what is on screen.
      cur = { ...here, scroll: win.scrollY }; remember();
      for (const layer of closing.reverse()) layer.close();
      schedule();
      return;
    }
    if (sameScreen && back < 0 && here.layers.length > cur.layers.length) {
      // Forward to a menu or panel that is closed now. There is nothing to show, so reconcile steps back off it.
      cur = here; arrived = true; schedule();
      return;
    }
    if (!mayLeave(everything(), { route: parseHref(here.href).route, extra: here.extra })) { travelTo(cur.index, { restoring: true }); return; }
    remember();
    show(here);
  }

  function schedule() {
    if (queued || !hooks) return;
    queued = true;
    queueMicrotask(() => { queued = false; reconcile(); });
  }

  // Make the current entry match what is on screen.
  function reconcile() {
    if (!hooks || travel || drawing || !cur || hooks.leaving?.()) return;
    const route = view?.route, href = route ? routeHref(route) : cur.href, extra = view?.extra || cur.extra;
    const open = layers.filter(layer => layer.open);
    for (const layer of [...ignored]) if (!layer.open) ignored.delete(layer);
    const shown = open.filter(layer => !ignored.has(layer) && layer.shown());
    const changing = key(href) !== key(cur.href);
    if (changing || arrived) {
      // Opened with the screen rather than by a tap on it, so it gets no entry of its own.
      for (const layer of shown) if (!layer.above) if (changing || !cur.layers.includes(layer.name)) {
        ignored.add(layer);
        if (!layer.loses()) layer.close();
      }
    }
    arrived = false;
    const names = shown.filter(layer => !ignored.has(layer)).map(layer => layer.name);
    if (changing) {
      const depth = cur.layers.length;
      if (replacing) {
        if (depth) { travelTo(cur.index - depth); return; }
        replace({ ...cur, href, extra });
      } else {
        // A closed menu or panel gives its entry to the screen it opened. One that is only covered keeps it.
        let kept = 0;
        while (kept < depth && open.some(layer => !layer.above && layer.name === cur.layers[kept])) kept++;
        if (depth > kept + 1) { travelTo(cur.index - (depth - kept - 1)); return; }
        if (depth > kept) replace({ ...cur, href, extra, layers: [], scroll: 0 });
        else push(href, extra, []);
        cancelScroll();
      }
      // One above the screens gets its entry on the new screen.
      if (names.length) schedule();
    } else {
      let kept = 0;
      while (kept < cur.layers.length && cur.layers[kept] === names[kept]) kept++;
      const spent = cur.layers.length - kept, added = names.length - kept;
      if (spent > (added ? 1 : 0)) { travelTo(cur.index - spent + (added ? 1 : 0)); return; }
      if (spent) replace({ ...cur, href, extra, layers: names.slice(0, kept + 1) });
      else if (href !== cur.href || !sameExtra(extra, cur.extra)) replace({ ...cur, href, extra });
      for (let depth = cur.layers.length + 1; depth <= names.length; depth++) push(cur.href, cur.extra, names.slice(0, depth));
    }
    replacing = false;
    const at = previous();
    hooks.moved?.(at < 0 ? null : parseHref(cur.trail[at]).route);
  }

  function cancelScroll() { scrollTo?.stop(); scrollTo = null; }
  // The rows may still be loading, so keep trying as the page grows until the collector scrolls or acts.
  function restoreScroll(y: number) {
    cancelScroll();
    const attempt = () => {
      win.scrollTo({ top: y });
      if (Math.abs(win.scrollY - y) < 2) cancelScroll();
    };
    const observer = new win.ResizeObserver(attempt), end = setTimeout(cancelScroll, 5000);
    const frame = win.requestAnimationFrame(() => { attempt(); if (scrollTo) observer.observe(win.document.body); });
    const taken = ['wheel','touchstart','pointerdown','keydown'];
    for (const type of taken) win.addEventListener(type, cancelScroll, true);
    scrollTo = { y, stop() {
      observer.disconnect(); clearTimeout(end); win.cancelAnimationFrame(frame);
      for (const type of taken) win.removeEventListener(type, cancelScroll, true);
    } };
  }
  function acted() { agreed.clear(); if (!travel && !scrollTo) cur.scroll = win.scrollY; }
  // Closing a menu steps back in history, and a page that starts to load meanwhile would be cancelled by it.
  function followed(event: MouseEvent) {
    if (!travel || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = (event.target as Element|null)?.closest?.<HTMLAnchorElement>('a[href]');
    if (!link || link.target && link.target !== '_self') return;
    event.preventDefault();
    waiting.push(() => win.location.assign(link.href));
  }
  function scrolled() { if (!travel && !scrollTo) cur.scroll = win.scrollY; }
  function leaving() { if (!travel) write('replaceState', cur); }

  return {
    // Reads the entry the page was opened on. Its state survives a reload but not a copied address.
    start(target: Window & typeof globalThis, use: Hooks): Place {
      win = target; hooks = use; travel = null; waiting = []; agreed.clear(); memory.clear(); ignored.clear();
      if (!readWords(win)) saveWords(win, { visit: Date.now().toString(36) + Math.random().toString(36).slice(2), last: 0, kept: {} });
      visit = readWords(win)?.visit || '';
      cur = readState(win) || { index: 0, href: win.location.pathname + win.location.search, trail: [], layers: [], extra: {}, scroll: 0 };
      win.history.scrollRestoration = 'manual';
      write('replaceState', cur); remember();
      arrived = true; replacing = true;
      win.addEventListener('popstate', onPopState, true);
      win.addEventListener('scroll', scrolled, { passive: true });
      win.addEventListener('pagehide', leaving);
      win.addEventListener('click', followed);
      for (const type of actions) win.addEventListener(type, acted, true);
      if (cur.scroll) restoreScroll(cur.scroll);
      return { ...parseHref(cur.href), extra: cur.extra, scroll: cur.scroll };
    },
    stop() {
      if (!hooks) return;
      hooks = null; view = null; clearTimeout(travel?.timer); clearTimeout(drawing); drawing = undefined; travel = null; cancelScroll();
      win.removeEventListener('popstate', onPopState, true);
      win.removeEventListener('scroll', scrolled);
      win.removeEventListener('pagehide', leaving);
      win.removeEventListener('click', followed);
      for (const type of actions) win.removeEventListener(type, acted, true);
    },
    // What is on screen after each render. Null keeps the current address, as for first-time setup.
    set(next: { route: Route; extra: Extra }|null, isWide: boolean) {
      if (wide !== isWide) { wide = isWide; replacing = true; }
      view = next; clearTimeout(drawing); drawing = undefined; schedule();
    },
    // Every on-screen control that shows another screen or record goes through here, or through `up` when it goes back.
    // False when nobody is signed in any more: `show` did not run, and sign-in is offered again. The one exception is
    // a control that returns to a kept draft. It may still show that draft, so that the collector can copy it.
    open(show: () => void, toDraft = false): boolean {
      if (hooks?.ended?.()) { if (toDraft) hooks.rescue?.(); return false; }
      show();
      return true;
    },
    // Home, Items, Add, Places and everything inside More except Sign out. `next` is where the step leads, so drafts it would replace can be asked about once.
    // `toDraft` is the same exception as in `open`.
    go(next: Step, show: () => void, toDraft = false) {
      if (hooks?.ended?.()) { if (toDraft) hooks.rescue?.(); return; }
      if (mayLeave(everything(), next, 'frame')) show();
    },
    // The next screen takes this entry's place, because this one is finished.
    replaceNext() { replacing = true; redraw(); },
    // An on-screen Back. It returns to the nearest earlier entry that matches, or else changes this entry.
    up(match: ((route: Route) => boolean)|undefined, otherwise: () => void, after?: () => void) {
      const step = () => {
        // A screen that opened a moment ago needs its entry before it can be left.
        reconcile();
        if (travel) { waiting.push(step); return; }
        const at = previous(match), back = at < 0 ? null : memory.get(cur.index - (cur.trail.length - at));
        if (!mayLeave(everything(), at < 0 ? { route: { screen: 'home' }, extra: {} } : { route: parseHref(cur.trail[at]).route, extra: back?.extra || {} }, 'back')) return;
        if (at < 0) { replacing = true; redraw(); otherwise(); after?.(); return; }
        const index = cur.index - (cur.trail.length - at);
        remember();
        if (back) { travelTo(index); show({ ...back }); after?.(); }
        else travelTo(index, { land: () => { show({ ...cur }); after?.(); } });
      };
      if (travel) waiting.push(step); else step();
    },
    layer(layer: Layer) { layers.push(layer); return () => { layers.splice(layers.indexOf(layer), 1); ignored.delete(layer); schedule(); }; },
    // Layers are kept in the order they were opened.
    opened(layer: Layer) { layers.push(...layers.splice(layers.indexOf(layer), 1)); },
    check(check: Check) { checks.push(check); return () => { checks.splice(checks.indexOf(check), 1); }; },
    schedule,
  };
}
