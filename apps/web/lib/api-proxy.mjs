import { apiOrigin, checkRequest, jsonError as error, sessionToken } from './server-security.mjs';
/** Browser access to the fixed internal API; no client-selected upstreams. */
const uuid = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
const copyPath = new RegExp(`^inventory/${uuid}$`);
const historyPath = new RegExp(`^inventory/${uuid}/(reconciliations|locations|detail-history)$`);
const photoPath = new RegExp(`^inventory/${uuid}/photos$`);
const downloadPath = new RegExp(`^inventory/${uuid}/photos/${uuid}$`);
const actionPath = new RegExp(`^inventory/${uuid}/(reconcile|location|details|notes)$`);
const catalogCollection = /^(catalog\/categories|catalog\/items)$/;
const catalogItem = new RegExp(`^catalog/items/${uuid}$`);
const releases = new RegExp(`^catalog/items/${uuid}/releases$`);
const release = new RegExp(`^catalog/items/${uuid}/releases/${uuid}$`);
const importRows = new RegExp(`^imports/${uuid}/(rows|possible-duplicates)$`);
const duplicateDecisions = new RegExp(`^imports/${uuid}/duplicate-decisions$`);
const undoDuplicate = new RegExp(`^imports/${uuid}/duplicate-decisions/${uuid}/undo$`);
const storageLabels = new RegExp(`^imports/${uuid}/storage-labels$`);
const storageMapping = new RegExp(`^imports/${uuid}/storage-(preview|apply)$`);
const importUpload = /^imports\/(preview|commit)$/;
const gameSuggestions = /^collection-settings\/game-suggestions\/(title|platform|region|edition)$/;
const barcodeLookup = /^barcode-lookups\/(record|comic|movie|game|other)$/;
const barcodeCover = /^barcode-lookups\/(record|comic|movie|game|other)\/[A-Za-z0-9_-]{1,128}\/cover$/;
const customCollection = new RegExp(`^custom-collections/${uuid}$`);
const customDefinition = new RegExp(`^custom-collections/${uuid}/(definition|definition-preview)$`);
const customHistory = new RegExp(`^custom-collections/${uuid}/definition-history$`);
const checklistProgress = new RegExp(`^custom-collections/${uuid}/progress$`);
const checklistMatch = new RegExp(`^custom-collections/${uuid}/copies/${uuid}/checklist-match$`);
const checklistHistory = new RegExp(`^custom-collections/${uuid}/copies/${uuid}/checklist-history$`);
const customIntake = new RegExp(`^custom-collections/${uuid}/copies$`);
const locationAudits = new RegExp(`^storage-locations/${uuid}/audits$`);
const auditHistory = new RegExp(`^storage-locations/${uuid}/audits/(history|${uuid})$`);
const auditResolution = new RegExp(`^storage-locations/${uuid}/audits/${uuid}/resolutions$`);
const bulkLocation = new RegExp(`^storage-locations/${uuid}/move-copies$`);
const locationPath = new RegExp(`^storage-locations/${uuid}$`);

/** @param {Request} request @param {string[]} segments */
export async function forwardApi(request, segments) {
  const rejected = checkRequest(request);
  if (rejected) return rejected;
  const token = sessionToken(request.headers);
  if (!token) return error(401, 'Sign in to continue');
  const path = segments.join('/');
  const methods = locationAudits.test(path) || locationPath.test(path) || duplicateDecisions.test(path) || checklistMatch.test(path) || path === 'custom-collections' || path === 'appearance' || path === 'collection-settings' || path === 'inventory' || path === 'storage-locations' || photoPath.test(path) || catalogCollection.test(path) || releases.test(path)
    ? ['GET', 'POST']
    : path === 'storage-locations/copy-counts' || path === 'storage-locations/audits/open' || auditHistory.test(path) || checklistProgress.test(path) || checklistHistory.test(path) || customHistory.test(path) || customCollection.test(path) || barcodeCover.test(path) || storageLabels.test(path) || path === 'collection-proposals/authoring' || path === 'collection-groups' || path === 'imports' || path === 'imports/recipes/clz-games' || importRows.test(path) || gameSuggestions.test(path) || path === 'collection-settings/studio-suggestions' || path === 'collection-settings/publisher-suggestions' || path === 'collection-settings/artist-suggestions' || path === 'collection-settings/types' || copyPath.test(path) || historyPath.test(path) || downloadPath.test(path) || catalogItem.test(path) || release.test(path)
      ? ['GET'] : bulkLocation.test(path) || auditResolution.test(path) || undoDuplicate.test(path) || customDefinition.test(path) || customIntake.test(path) || barcodeLookup.test(path) || path === "title-lookups/game" || storageMapping.test(path) || importUpload.test(path) || path === 'collection-proposals/preview' || path === 'appearance/preview' || actionPath.test(path) ? ['POST'] : [];
  if (!methods.length) return error(404, 'API route not found');
  if (!methods.includes(request.method)) return error(405, 'Method not allowed');
  let upstream;
  try {
    upstream = apiOrigin();
  } catch {
    return error(503, 'The internal API connection is not configured correctly');
  }
  upstream.pathname = `/api/v1/${path}`;
  upstream.search = new URL(request.url).search;
  const headers = new Headers({ Authorization: `Bearer ${token}` });
  let body;
  if (request.method === 'POST') {
    const contentType = request.headers.get('content-type') || '';
    const photo = photoPath.test(path);
    const csv = importUpload.test(path);
    if (!(csv ? /^text\/csv(?:;|$)/i : photo ? /^multipart\/form-data;\s*boundary=/i : /^application\/json(?:;|$)/i).test(contentType)) {
      return error(415, csv ? 'Choose a CSV file' : photo ? 'Choose a photo file to upload' : 'Expected a JSON request');
    }
    // Bound actual bytes, including chunked requests with no Content-Length.
    // Photo envelope allows 15 MiB image bytes plus multipart metadata.
    const maximum = csv ? 4 * 1024 * 1024 : photo ? 16 * 1024 * 1024 : 64 * 1024;
    const reader = request.body?.getReader();
    const chunks = [];
    let size = 0;
    try {
      if (reader) {
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) break;
          size += chunk.value.byteLength;
          if (size > maximum) {
            await reader.cancel();
            return error(413, csv ? 'CSV must be at most 4 MiB' : photo ? 'Upload is too large; photos must be at most 15 MiB' : 'Request is too large');
          }
          chunks.push(chunk.value);
        }
      }
    } catch {
      return error(400, 'The request was interrupted before it could be sent');
    }
    if (csv) {
      const recipe = request.headers.get('x-relicrat-import-recipe');
      if (recipe !== null) {
        if (recipe.length > 2732) return error(413, 'Import recipe must be at most 2 KiB');
        headers.set('x-relicrat-import-recipe', recipe);
      }
    }
    body = Buffer.concat(chunks);
    headers.set('content-type', contentType);
  }
  try {
    const response = await fetch(upstream, {
      method: request.method, headers, body, cache: 'no-store', redirect: 'manual',
      signal: AbortSignal.timeout(30_000),
    });
    if (response.status >= 300 && response.status < 400) return error(502, 'The internal API returned an unexpected redirect');
    return new Response(response.body, { status: response.status, headers: {
      'Content-Type': response.headers.get('content-type') || 'application/octet-stream',
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    } });
  } catch {
    // Lookups are POSTs that save nothing, so they never borrow the words of an unconfirmed save.
    if (barcodeLookup.test(path) || path === 'title-lookups/game') return error(502, 'The lookup service did not answer. Try again or enter details manually.');
    return error(502, request.method === 'POST'
      ? 'Save could not be confirmed. Refresh the inventory before retrying.'
      : 'Cannot reach the inventory API. Check the API service and try again.');
  }
}
