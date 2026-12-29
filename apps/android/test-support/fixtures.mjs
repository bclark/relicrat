// Local servers for the instrumented tests: node fixtures.mjs CERTIFICATE_DIRECTORY
// All listen on loopback only. The site itself is the real RelicRat stack on 38730 (HTTP) and 38731 (HTTPS origin).
import {readFileSync} from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import {join} from 'node:path';

const read = name => readFileSync(join(process.argv[2], name));
const listen = (server, port) => server.listen(port, '127.0.0.1');

// 38743: TLS in front of the HTTPS-origin site, as a private network proxy would be.
listen(https.createServer({key: read('server-key.pem'), cert: read('server.pem')}, (request, response) => {
  const headers = {...request.headers, 'x-forwarded-proto': 'https', 'x-forwarded-host': request.headers.host};
  const upstream = http.request({host: '127.0.0.1', port: 38731, path: request.url, method: request.method, headers}, answer => {
    response.writeHead(answer.statusCode, answer.headers);
    answer.pipe(response);
  });
  upstream.on('error', () => response.writeHead(502).end());
  request.pipe(upstream);
}), 38743);
// 38744: a certificate nobody trusts.
listen(https.createServer({key: read('untrusted-key.pem'), cert: read('untrusted.pem')}, (_, response) => response.end('secret')), 38744);
// 38745: accepts a connection and never answers.
listen(net.createServer(socket => socket.on('error', () => {})), 38745);

// 38746 and 38756: answer like RelicRat, with pages the real site does not have. Each has its own state, set by
// /control?mode=..., so two emulators can run at the same time.
const page = body => `<!doctype html><meta name="viewport" content="width=device-width"><title>Fixture</title>${body}`;
const routes = {
  '/': () => page(`<p id="ready">Fixture</p>
    <p><a id="external" href="https://external.example/page">External</a>
    <p><a id="external-blank" target="_blank" rel="noopener" href="https://external.example/blank">External in a new window</a>
    <p><a id="redirect" href="/away">Redirect away</a>
    <p><a id="redirect-blank" target="_blank" href="/away">Redirect away in a new window</a>
    <p><a id="telephone" href="tel:5550100">Telephone</a>
    <p><a id="other-app" href="intent://x#Intent;scheme=relicrat;end">Other app</a>
    <p><a id="cleartext" href="http://localhost:38746/">Other origin</a>
    <p><a id="attachment" href="/attachment">Attachment</a>
    <p><a id="same-blank" target="_blank" href="/second">New window</a>
    <p><a id="second" href="/second">Second page</a>
    <p><a id="bad-gateway" href="/bad-gateway">Bad gateway</a>
    <img id="broken" src="/missing.png"><img id="foreign" src="https://external.example/x.png">`),
  // Tries to reach the app from inside a frame, then tells the page around it.
  '/frame': () => page(`<script>
    const app = window.relicratApp;
    for (const message of [{kind: 'file', name: 'relicrat-frame.txt', type: 'text/plain', data: 'eA=='}, {kind: 'print'}]) app?.postMessage(JSON.stringify(message));
    parent.postMessage({origin: self.origin, sent: Boolean(app)}, '*');
  </script>`),
  '/second': () => page('<p id="second-page">Second</p><button id="print" onclick="print()">Print</button>'),
};
for (const port of [38746, 38756]) {
  let mode = 'normal';
  listen(http.createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1:38746');
    if (url.pathname === '/control') { mode = url.searchParams.get('mode'); return response.end(mode); }
    if (mode === 'silent') return;
    if (mode === 'drop') return request.socket.destroy();
    if (mode === 'bad-gateway' || url.pathname === '/bad-gateway') return response.writeHead(502).end();
    if (url.pathname === '/api/v1/inventory') return response.writeHead(401, {'content-type': 'application/json'}).end('{"detail":"Sign in to continue"}');
    if (url.pathname === '/away') return response.writeHead(302, {location: 'https://external.example/redirected'}).end();
    if (url.pathname === '/attachment') {
      // mode=hold: the file starts and stays unfinished until the mode changes.
      if (mode === 'hold') {
        response.writeHead(200, {'content-type': 'text/csv', 'content-disposition': 'attachment; filename="relicrat-old.csv"'}).write('old');
        const wait = setInterval(() => { if (mode !== 'hold') { clearInterval(wait); response.end(); } }, 100);
        return response.on('close', () => clearInterval(wait));
      }
      if (!request.headers.cookie?.includes('fixture=1')) return response.writeHead(403).end();
      return response.writeHead(200, {'content-type': 'text/csv', 'content-disposition': 'attachment; filename="My export.csv"'}).end('title\nSynthetic\n');
    }
    const body = routes[url.pathname]?.();
    response.writeHead(body ? 200 : 404, {'content-type': 'text/html', 'set-cookie': 'fixture=1; Path=/; HttpOnly; SameSite=Strict'}).end(body);
  }), port);
}
console.log('Fixtures ready');
