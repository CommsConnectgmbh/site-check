// Link-Vorschau: og:image (erreichbar, Bild, Maße), og:title und og:description.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pruefeVorschau, bildMasse, leseOpenGraph } from '../src/checks/vorschau.js';
import { abrufen } from '../src/http.js';
import { punkte } from '../src/pruefen.js';
import { starteServer } from './hilfen.js';

const SEITE = new URL('https://vorschau.test/');
const png = (w, h) => {
  const b = Buffer.alloc(64);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'latin1'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20);
  return b;
};
const jpeg = (w, h) => Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.alloc(14), // APP0 (16 Bytes inkl. Länge)
  Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255]), Buffer.alloc(16),
]);
const kopf = (meta) => `<!doctype html><html><head><title>T</title>${meta}</head><body>x</body></html>`;
const og = (bild, extra = '') => kopf(`<meta property="og:image" content="${bild}"><meta property="og:title" content="Titel"><meta content="Beschreibung" name="og:description">${extra}`);
const finde = (b, id) => b.find((x) => x.id === id);

async function mitServer(fn) {
  const grosses = Buffer.concat([png(1200, 630), Buffer.alloc(5_000_000)]);
  const server = await starteServer((req, res, { pfad }) => {
    if (pfad === '/og.png') { res.writeHead(200, { 'content-type': 'image/png', 'content-length': 64 }); return res.end(png(1200, 630)); }
    if (pfad === '/klein.jpg') { res.writeHead(200, { 'content-type': 'image/jpeg' }); return res.end(jpeg(400, 210)); }
    if (pfad === '/ohne-typ') { res.writeHead(200, { 'content-type': 'application/octet-stream' }); return res.end(png(1200, 630)); }
    if (pfad === '/seite.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<html>kein Bild</html>'); }
    if (pfad === '/riesig.png') {
      res.writeHead(200, { 'content-type': 'image/png' });
      res.write(grosses.subarray(0, 64));
      return res.end(grosses.subarray(64));
    }
    if (pfad === '/geschuetzt.png') { res.writeHead(429, { 'x-vercel-mitigated': 'challenge', 'content-type': 'text/html' }); return res.end('<title>Vercel Security Checkpoint</title>'); }
    res.writeHead(404); res.end('nicht da');
  });
  try { return await fn(server); } finally { await server.schliessen(); }
}

test('Vorschau: Bildmaße aus PNG, JPEG, GIF und WebP', () => {
  assert.deepEqual(bildMasse(png(1200, 630)), { typ: 'PNG', breite: 1200, hoehe: 630 });
  assert.deepEqual(bildMasse(jpeg(800, 418)), { typ: 'JPEG', breite: 800, hoehe: 418 });
  const gif = Buffer.from('GIF89a\x10\x00\x20\x00', 'latin1');
  assert.deepEqual(bildMasse(gif), { typ: 'GIF', breite: 16, hoehe: 32 });
  const webp = Buffer.alloc(30); webp.write('RIFF', 0, 'latin1'); webp.write('WEBPVP8X', 8, 'latin1'); webp.writeUIntLE(1199, 24, 3); webp.writeUIntLE(629, 27, 3);
  assert.deepEqual(bildMasse(webp), { typ: 'WebP', breite: 1200, hoehe: 630 });
  assert.equal(bildMasse(Buffer.from('<html></html>')), null);
});

test('Vorschau: og-Angaben in beliebiger Attributreihenfolge und mit Entities', () => {
  const o = leseOpenGraph(kopf('<meta content="https://x.test/a.png?x=1&amp;y=2" property="og:image"><meta property="og:title" content="A &amp; B">'));
  assert.equal(o.bild, 'https://x.test/a.png?x=1&y=2');
  assert.equal(o.titel, 'A & B');
  assert.equal(o.beschreibung, null);
});

test('Vorschau: erreichbares Bild 1200×630 ist ok, mit Maßen; og:title/description als Info', () => mitServer(async (s) => {
  const b = await pruefeVorschau(SEITE, og('/og.png'), '', { abruf: s.abruf });
  assert.equal(finde(b, 'og-image').status, 'ok');
  assert.match(finde(b, 'og-image').detail, /PNG, 1200×630 px/);
  assert.equal(finde(b, 'og-title').status, 'ok');
  assert.equal(finde(b, 'og-description').status, 'ok');
  assert.ok(b.every((x) => x.bereich === 'vorschau'));
}));

test('Vorschau: fehlendes og:image ist ein Hinweis, auch wenn es erst per JavaScript entsteht', async () => {
  const b = await pruefeVorschau(SEITE, kopf(''), og('/og.png'), { abruf: async () => assert.fail('kein Abruf erwartet') });
  const i = finde(b, 'og-image');
  assert.equal(i.status, 'hinweis');
  assert.match(i.detail, /JavaScript/);
  assert.match(i.tipp, /1200×630/);
  for (const id of ['og-title', 'og-description']) assert.equal(finde(b, id).schwere, 'info');
  // Fehlende og:title/og:description kosten keine Punkte, fehlendes og:image schon
  assert.equal(punkte(b), 98);
});

test('Vorschau: nicht erreichbar, kein Bild, zu klein, Bot-Schutz', () => mitServer(async (s) => {
  const fall = async (bild) => finde(await pruefeVorschau(SEITE, og(bild), '', { abruf: s.abruf }), 'og-image');
  let f = await fall('/fehlt.png');
  assert.equal(f.status, 'problem'); assert.match(f.detail, /Status 404/);
  f = await fall('/seite.html');
  assert.equal(f.status, 'problem'); assert.equal(f.titel, 'Vorschaubild ist kein Bild');
  f = await fall('/ohne-typ'); // falscher Inhaltstyp, aber echte PNG-Bytes
  assert.equal(f.status, 'ok');
  f = await fall('/klein.jpg');
  assert.equal(f.status, 'hinweis'); assert.match(f.detail, /400×210 px.*1200×630/);
  f = await fall('/geschuetzt.png');
  assert.equal(f.status, 'nicht_pruefbar');
  f = await fall('data:image/png;base64,AAAA');
  assert.equal(f.status, 'problem'); assert.match(f.detail, /keine http\(s\)-Adresse/);
}));

test('Vorschau: Bild wird nur angelesen (Größenlimit)', () => mitServer(async (s) => {
  let bytes = 0;
  const zaehlend = async (u, o) => { const r = await s.abruf(u, o); bytes = r.text.length; assert.ok(o.maxBytes <= 65_536); return r; };
  const b = await pruefeVorschau(SEITE, og('/riesig.png'), '', { abruf: zaehlend });
  assert.equal(finde(b, 'og-image').status, 'ok');
  assert.ok(bytes <= 65_536, `${bytes} Bytes gelesen`);
}));

test('Vorschau (SSRF): og:image auf interne Ziele wird nie abgerufen', async () => {
  const gesehen = [];
  const abruf = (u, o) => { gesehen.push(u); return abrufen(u, { ...o, aufloeser: async () => [{ address: '127.0.0.1' }] }); };
  for (const bild of ['http://127.0.0.1/x.png', 'https://intern.local/x.png', 'https://vorschau.test:8443/x.png', 'https://rebind.example/x.png']) {
    const f = finde(await pruefeVorschau(SEITE, og(bild), '', { abruf }), 'og-image');
    assert.equal(f.status, 'problem', bild);
  }
  // Nur der DNS-Fall erreicht überhaupt den Abruf und wird dort von der Adressprüfung abgelehnt.
  assert.deepEqual(gesehen, ['https://rebind.example/x.png']);
});
