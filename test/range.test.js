// Range-Antworten (206) über den echten Abrufpfad: Kleine Abrufe senden „Range: bytes=0-…“.
// Server wie Vercel, GitHub oder Google antworten dann mit 206, Vercel sogar bei Fehlerseiten.
// Vorher meldete der Check deshalb „security.txt fehlt“ und „Vorschaubild nicht abrufbar“,
// obwohl beides vorhanden war (gemessen am 30.11.2026 auf belegify.app, simvi.de, nextjs.org).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { Agent } from 'undici';
import { abrufen, geliefert, gesamtGroesse, beginntMitMarkup, beginntMitHtmlMarkup, istSvgDokument } from '../src/http.js';
import { pruefeDateien } from '../src/checks/dateien.js';
import { pruefeVorschau, bildMasse, bitmapSignatur } from '../src/checks/vorschau.js';

const aufloeser = async () => [{ address: '93.184.216.34', family: 4 }];

const png = (w, h, groesse) => {
  const b = Buffer.alloc(groesse);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'latin1'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20);
  return b;
};
const SECURITY_TXT = 'Contact: mailto:security@ziel.test\nExpires: 2027-12-31T23:00:00.000Z\n';
const FEHLERSEITE = '<!DOCTYPE html><html lang="de"><head><title>404</title></head><body>Seite nicht gefunden</body></html>';

/** Server wie Vercel: beantwortet jeden Range-Abruf mit 206, auch die 404-Fehlerseite. */
async function rangeServer(dateien) {
  const ranges = [];
  const server = http.createServer((req, res) => {
    const host = (req.headers.host || '').split(':')[0];
    const inhalt = dateien[`${host}${req.url}`];
    const body = Buffer.from(inhalt?.body ?? FEHLERSEITE);
    const typ = inhalt?.typ ?? 'text/html; charset=utf-8';
    const m = (req.headers.range || '').match(/^bytes=(\d+)-(\d+)$/);
    ranges.push(req.headers.range || null);
    if (m) {
      const von = Number(m[1]);
      const bis = Math.min(Number(m[2]), body.length - 1);
      res.writeHead(206, { 'content-type': typ, 'content-range': `bytes ${von}-${bis}/${body.length}`, 'content-length': bis - von + 1, 'accept-ranges': 'bytes' });
      return res.end(body.subarray(von, bis + 1));
    }
    res.writeHead(inhalt ? 200 : 404, { 'content-type': typ, 'content-length': body.length });
    res.end(body);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const verbinde = () => new Agent({ connect: (_o, cb) => { const s = net.connect(port, '127.0.0.1'); s.once('connect', () => cb(null, s)); s.once('error', (e) => cb(e)); return s; } });
  const abruf = (u, o = {}) => abrufen(u, { ...o, aufloeser, verbinde });
  return { abruf, ranges, schliessen: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
}

test('Range: geliefert() wertet 200 und 206 als geliefert, sonst nicht', () => {
  assert.equal(geliefert({ ok: true, status: 200 }), true);
  assert.equal(geliefert({ ok: true, status: 206 }), true);
  assert.equal(geliefert({ ok: true, status: 404 }), false);
  assert.equal(geliefert({ ok: true, status: 416 }), false);
  assert.equal(geliefert({ ok: false, fehler: 'x' }), false);
  assert.equal(geliefert(null), false);
});

test('Range: gesamtGroesse() liest bei 206 die Gesamtgröße aus Content-Range', () => {
  assert.equal(gesamtGroesse(new Headers({ 'content-range': 'bytes 0-65535/240000', 'content-length': '65536' })), 240000);
  // Unbekannte oder ungültige Gesamtangabe: Größe unbekannt, nie die Teilgröße.
  assert.equal(gesamtGroesse(new Headers({ 'content-range': 'bytes 0-65535/*', 'content-length': '65536' })), null);
  assert.equal(gesamtGroesse(new Headers({ 'content-range': 'garbage/123', 'content-length': '65536' })), null);
  assert.equal(gesamtGroesse(new Headers({ 'content-length': '1234' })), 1234);
  assert.equal(gesamtGroesse(new Headers({})), null);
});

test('Range: vorhandene security.txt bei 206-Antwort gilt als vorhanden', async () => {
  const s = await rangeServer({ 'ziel.test/.well-known/security.txt': { body: SECURITY_TXT, typ: 'text/plain' } });
  try {
    const b = await pruefeDateien(new URL('http://ziel.test/'), { abruf: s.abruf });
    const st = b.find((x) => x.id === 'security-txt');
    assert.equal(st.status, 'ok', st.titel);
    assert.ok(s.ranges.some((r) => r && r.startsWith('bytes=0-')), 'Abruf sendet wirklich einen Range-Kopf');
  } finally { await s.schliessen(); }
});

test('Range: fehlende security.txt bleibt „fehlt“, auch wenn die Fehlerseite mit 206 kommt', async () => {
  const s = await rangeServer({});
  try {
    const b = await pruefeDateien(new URL('http://ziel.test/'), { abruf: s.abruf });
    const st = b.find((x) => x.id === 'security-txt');
    assert.equal(st.status, 'hinweis');
    assert.equal(st.titel, 'security.txt fehlt');
    // Und die 404-Seite als 206 meldet keine Geheimdatei.
    assert.equal(b.find((x) => x.id === 'dateien').status, 'ok');
  } finally { await s.schliessen(); }
});

test('Range: großes Vorschaubild (206, Teilinhalt) ist erreichbar, mit Maßen und echter Gesamtgröße', async () => {
  const bild = png(1200, 630, 200_000);
  const s = await rangeServer({ 'ziel.test/og.png': { body: bild, typ: 'image/png' } });
  try {
    const html = '<!doctype html><html><head><title>T</title><meta property="og:image" content="/og.png"></head><body>x</body></html>';
    const b = await pruefeVorschau(new URL('http://ziel.test/'), html, '', { abruf: s.abruf });
    const og = b.find((x) => x.id === 'og-image');
    assert.equal(og.status, 'ok', `${og.titel}: ${og.detail}`);
    assert.match(og.detail, /1200×630 px/);
    assert.match(og.detail, /195 KB/);
  } finally { await s.schliessen(); }
});

test('Range: og:image auf eine Fehlerseite (206 mit HTML) ist kein Bild und nie ok', async () => {
  const s = await rangeServer({});
  try {
    const html = '<!doctype html><html><head><title>T</title><meta property="og:image" content="/weg.png"></head><body>x</body></html>';
    const b = await pruefeVorschau(new URL('http://ziel.test/'), html, '', { abruf: s.abruf });
    const og = b.find((x) => x.id === 'og-image');
    assert.equal(og.status, 'problem');
    assert.equal(og.titel, 'Vorschaubild ist kein Bild');
  } finally { await s.schliessen(); }
});

const LANGER_KOMMENTAR = `<!-- ${'x'.repeat(5000)} -->\n`;

test('Range: beginntMitMarkup() erkennt Markup am Anfang, auch hinter langen Kommentaren, nicht Tags im Klartext', () => {
  assert.equal(beginntMitMarkup(FEHLERSEITE), true);
  assert.equal(beginntMitMarkup(Buffer.from('\uFEFF  <html lang="de"><body>x</body></html>')), true);
  assert.equal(beginntMitMarkup(LANGER_KOMMENTAR + FEHLERSEITE), true);
  assert.equal(beginntMitMarkup(SECURITY_TXT), false);
  assert.equal(beginntMitMarkup('# Bitte keine <html>-Berichte\nContact: mailto:a@b.test\n'), false);
  assert.equal(beginntMitMarkup(Buffer.from([0x89, 0x50, 0x4e, 0x47])), false);
});

test('security.txt mit Tags in einem #-Kommentar bleibt vorhanden (kein Falsch-Positiv)', async () => {
  const txt = '# Please do not send <html> reports.\nContact: mailto:security@ziel.test\nExpires: 2027-12-31T23:00:00.000Z\n';
  const s = await rangeServer({ 'ziel.test/.well-known/security.txt': { body: txt, typ: 'text/plain' } });
  try {
    const b = await pruefeDateien(new URL('http://ziel.test/'), { abruf: s.abruf });
    assert.equal(b.find((x) => x.id === 'security-txt').status, 'ok');
  } finally { await s.schliessen(); }
});

test('security.txt: HTML-Fehlerseite (206) mit einer Zeile „Contact:“ gilt nicht als vorhanden', async () => {
  const seite = `${LANGER_KOMMENTAR}<!DOCTYPE html><html><body>\nContact: support@ziel.test\n</body></html>`;
  for (const typ of ['text/html', 'text/plain']) {
    const s = await rangeServer({ 'ziel.test/.well-known/security.txt': { body: seite, typ } });
    try {
      const b = await pruefeDateien(new URL('http://ziel.test/'), { abruf: s.abruf });
      assert.equal(b.find((x) => x.id === 'security-txt').titel, 'security.txt fehlt', typ);
    } finally { await s.schliessen(); }
  }
});

test('og:image: HTML-Fehlerseite (206) mit falschem Typ image/png ist kein Bild', async () => {
  const s = await rangeServer({ 'ziel.test/og.png': { body: LANGER_KOMMENTAR + FEHLERSEITE, typ: 'image/png' } });
  try {
    const html = '<!doctype html><html><head><title>T</title><meta property="og:image" content="/og.png"></head><body>x</body></html>';
    const og = (await pruefeVorschau(new URL('http://ziel.test/'), html, '', { abruf: s.abruf })).find((x) => x.id === 'og-image');
    assert.equal(og.status, 'problem');
    assert.equal(og.titel, 'Vorschaubild ist kein Bild');
    assert.match(og.detail, /HTML-Seite/);
  } finally { await s.schliessen(); }
});

test('Datei-Proben: 416, 5xx oder Fehler ergeben kein „keine Geheimdateien“, sondern „nicht prüfbar“', async () => {
  const antwort = (status) => async () => ({ ok: true, status, headers: new Headers({}), text: '', url: 'http://ziel.test/x', kette: [] });
  for (const status of [416, 500, 429, 400, 406]) {
    const b = await pruefeDateien(new URL('http://ziel.test/'), { abruf: antwort(status) });
    const d = b.find((x) => x.id === 'dateien');
    assert.equal(d.status, 'nicht_pruefbar', `Status ${status}`);
    assert.match(d.detail, new RegExp(`Status ${status}`));
  }
  const fehler = async () => ({ ok: false, fehler: 'Zeitüberschreitung', url: 'http://ziel.test/x', kette: [] });
  assert.equal((await pruefeDateien(new URL('http://ziel.test/'), { abruf: fehler })).find((x) => x.id === 'dateien').status, 'nicht_pruefbar');
  // Eindeutige Antworten (404, 410, 401, 403, Weiterleitung) bleiben „geprüft“.
  for (const status of [404, 410, 401, 403, 308]) {
    const d = (await pruefeDateien(new URL('http://ziel.test/'), { abruf: antwort(status) })).find((x) => x.id === 'dateien');
    assert.equal(d.status, 'ok', `Status ${status}`);
  }
});

test('Datei-Proben: einzelne unklare Antwort (unter der Hälfte) bleibt grün, nennt sie aber im Detail', async () => {
  let n = 0;
  const abruf = async () => ({ ok: true, status: n++ === 0 ? 416 : 404, headers: new Headers({}), text: '', url: 'http://ziel.test/x', kette: [] });
  const d = (await pruefeDateien(new URL('http://ziel.test/'), { abruf })).find((x) => x.id === 'dateien');
  assert.equal(d.status, 'ok');
  assert.equal(d.titel, 'Keine Geheimdateien unter 8 von 9 geprüften Pfaden');
  assert.match(d.detail, /nicht geprüft: \/\.env \(Status 416\)/);
  // Ab der Hälfte unklar: nicht prüfbar.
  let m = 0;
  const halb = async () => ({ ok: true, status: m++ < 5 ? 503 : 404, headers: new Headers({}), text: '', url: 'http://ziel.test/x', kette: [] });
  assert.equal((await pruefeDateien(new URL('http://ziel.test/'), { abruf: halb })).find((x) => x.id === 'dateien').status, 'nicht_pruefbar');
});

test('Codex Runde 4: beliebig viel Leerraum vor HTML, SVG-Typ ohne SVG, HTML-Hilfeseite mit DB_PASSWORD', async () => {
  const viel = ' '.repeat(3000) + '\n'.repeat(500);
  assert.equal(beginntMitMarkup(viel + '<html><body>x</body></html>'), true);
  assert.equal(beginntMitMarkup(Buffer.from(viel + '<html>')), true);
  assert.equal(beginntMitHtmlMarkup('<?php\ndefine(\'DB_PASSWORD\', \'x\');'), false);
  assert.equal(beginntMitHtmlMarkup('  <!doctype html><p>DB_PASSWORD eintragen</p>'), true);
  const html = '<!doctype html><html><head><title>T</title><meta property="og:image" content="/og.svg"></head><body>x</body></html>';
  const hilfe = '<!doctype html><html><body><p>Tragen Sie DB_PASSWORD und DB_NAME ein.</p></body></html>';
  const s = await rangeServer({
    'ziel.test/og.svg': { body: '<html><body>404 Not Found</body></html>', typ: 'image/svg+xml' },
    'ziel.test/wp-config.php.bak': { body: hilfe, typ: 'text/html' },
    'ziel.test/.well-known/security.txt': { body: viel + '<html><body>\nContact: x@y.test\n</body></html>', typ: 'text/plain' },
  });
  try {
    const og = (await pruefeVorschau(new URL('http://ziel.test/'), html, '', { abruf: s.abruf })).find((x) => x.id === 'og-image');
    assert.equal(og.titel, 'Vorschaubild ist kein Bild');
    const b = await pruefeDateien(new URL('http://ziel.test/'), { abruf: s.abruf });
    assert.equal(b.find((x) => x.id === 'datei:/wp-config.php.bak'), undefined, 'Hilfeseite ist kein Fund');
    assert.equal(b.find((x) => x.id === 'security-txt').titel, 'security.txt fehlt');
  } finally { await s.schliessen(); }
});

test('Codex Runde 4 Gegenprobe: echtes SVG-Vorschaubild und echtes wp-config-Backup werden weiter erkannt', async () => {
  const html = '<!doctype html><html><head><title>T</title><meta property="og:image" content="/og.svg"></head><body>x</body></html>';
  const s = await rangeServer({
    'ziel.test/og.svg': { body: '<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"></svg>', typ: 'image/svg+xml' },
    'ziel.test/wp-config.php.bak': { body: "<?php\ndefine('DB_NAME', 'wp');\ndefine('DB_PASSWORD', 'geheim');\n", typ: 'application/octet-stream' },
  });
  try {
    const og = (await pruefeVorschau(new URL('http://ziel.test/'), html, '', { abruf: s.abruf })).find((x) => x.id === 'og-image');
    assert.notEqual(og.titel, 'Vorschaubild ist kein Bild');
    assert.notEqual(og.status, 'problem');
    const b = await pruefeDateien(new URL('http://ziel.test/'), { abruf: s.abruf });
    assert.equal(b.find((x) => x.id === 'datei:/wp-config.php.bak')?.status, 'problem');
  } finally { await s.schliessen(); }
});

test('Freigabe (Astra): HTML-Fehlerseite mit eingebettetem SVG-Icon als image/svg+xml ist kein Bild', async () => {
  const fehlerMitIcon = '<!doctype html><html><head><title>404</title></head><body><svg width="16" height="16"><path d="M0 0h16v16H0z"/></svg><p>Seite nicht gefunden</p></body></html>';
  assert.equal(istSvgDokument(fehlerMitIcon), false);
  assert.equal(istSvgDokument('<html><body><svg></svg></body></html>'), false);
  assert.equal(istSvgDokument('<div><svg></svg></div>'), false);
  // Echte SVG-Dokumente, auch mit XML-Deklaration, Kommentar, Doctype und BOM
  assert.equal(istSvgDokument('<svg xmlns="http://www.w3.org/2000/svg"/>'), true);
  assert.equal(istSvgDokument('\uFEFF<?xml version="1.0" encoding="UTF-8"?>\n<!-- Logo -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"></svg>'), true);
  const html = '<!doctype html><html><head><title>T</title><meta property="og:image" content="/og.svg"></head><body>x</body></html>';
  const s = await rangeServer({ 'ziel.test/og.svg': { body: fehlerMitIcon, typ: 'image/svg+xml' } });
  try {
    const og = (await pruefeVorschau(new URL('http://ziel.test/'), html, '', { abruf: s.abruf })).find((x) => x.id === 'og-image');
    assert.equal(og.status, 'problem');
    assert.equal(og.titel, 'Vorschaubild ist kein Bild');
  } finally { await s.schliessen(); }
});

test('Codex Runde 6: <svg-error> ist kein SVG (auch nicht über bildMasse), Doctype mit internem Subset ist gültig', async () => {
  const unecht = '<svg-error><h1>Serverfehler</h1><svg/></svg-error>';
  assert.equal(istSvgDokument(unecht), false);
  assert.equal(bildMasse(Buffer.from(unecht)), null);
  const mitSubset = '<!DOCTYPE svg [<!ENTITY label "Test">]><svg xmlns="http://www.w3.org/2000/svg"><text>&label;</text></svg>';
  assert.equal(istSvgDokument(mitSubset), true);
  assert.equal(bildMasse(Buffer.from(mitSubset))?.typ, 'SVG');
  // Codex Runde 7: Processing Instruction im Prolog
  assert.equal(istSvgDokument('<?xml version="1.0"?>\n<?AdobeSVGViewer save="snapshot"?>\n<svg xmlns="http://www.w3.org/2000/svg"/>'), true);
  assert.equal(istSvgDokument('<?php echo 1; ?><html><svg/></html>'), false);
  const html = '<!doctype html><html><head><title>T</title><meta property="og:image" content="/og.svg"></head><body>x</body></html>';
  const s = await rangeServer({ 'ziel.test/og.svg': { body: unecht, typ: 'image/svg+xml' } });
  try {
    const og = (await pruefeVorschau(new URL('http://ziel.test/'), html, '', { abruf: s.abruf })).find((x) => x.id === 'og-image');
    assert.equal(og.titel, 'Vorschaubild ist kein Bild');
  } finally { await s.schliessen(); }
});

test('Freigabe (Astra, Runde 2): Klartext-Fehlerantwort mit image/svg+xml oder image/png ist kein Bild', async () => {
  const html = (pfad) => `<!doctype html><html><head><title>T</title><meta property="og:image" content="${pfad}"></head><body>x</body></html>`;
  const avif = Buffer.concat([Buffer.from([0, 0, 0, 0x1c]), Buffer.from('ftypavif'), Buffer.alloc(200, 7)]);
  const s = await rangeServer({
    'ziel.test/a.svg': { body: 'Not Found', typ: 'image/svg+xml' },
    'ziel.test/b.png': { body: 'Not Found', typ: 'image/png' },
    'ziel.test/c.svg': { body: '   \n', typ: 'image/svg+xml' },
    'ziel.test/d.avif': { body: avif, typ: 'image/avif' },
    'ziel.test/e.svg': { body: '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"/>', typ: 'image/svg+xml' },
  });
  try {
    const og = async (pfad) => (await pruefeVorschau(new URL('http://ziel.test/'), html(pfad), '', { abruf: s.abruf })).find((x) => x.id === 'og-image');
    for (const pfad of ['/a.svg', '/b.png', '/c.svg']) {
      const b = await og(pfad);
      assert.equal(b.status, 'problem', pfad);
      assert.equal(b.titel, 'Vorschaubild ist kein Bild', pfad);
    }
    assert.match((await og('/a.svg')).detail, /image\/svg\+xml, aber keinen Bildinhalt/);
    // Gegenproben: binäres Bitmap ohne bekannte Signatur und echtes SVG bleiben Bilder
    assert.notEqual((await og('/d.avif')).titel, 'Vorschaubild ist kein Bild');
    assert.notEqual((await og('/e.svg')).titel, 'Vorschaubild ist kein Bild');
  } finally { await s.schliessen(); }
});

test('Codex Runde 9: Steuerbytes oder UTF-16-HTML sind kein Bild; UTF-16-SVG und weitere Bitmap-Signaturen werden erkannt', async () => {
  const html = (pfad) => `<!doctype html><html><head><title>T</title><meta property="og:image" content="${pfad}"></head><body>x</body></html>`;
  const utf16le = (t) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(t, 'utf16le')]);
  const svg16 = utf16le('<?xml version="1.0" encoding="UTF-16"?><svg xmlns="http://www.w3.org/2000/svg"/>');
  const s = await rangeServer({
    'ziel.test/ansi.png': { body: '\u001b[31mNot Found\u001b[0m', typ: 'image/png' },
    'ziel.test/html16.png': { body: utf16le('<html><body>Not Found</body></html>'), typ: 'image/png' },
    'ziel.test/svg16.svg': { body: svg16, typ: 'image/svg+xml' },
  });
  try {
    const og = async (pfad) => (await pruefeVorschau(new URL('http://ziel.test/'), html(pfad), '', { abruf: s.abruf })).find((x) => x.id === 'og-image');
    assert.equal((await og('/ansi.png')).titel, 'Vorschaubild ist kein Bild');
    assert.equal((await og('/html16.png')).titel, 'Vorschaubild ist kein Bild');
    assert.notEqual((await og('/svg16.svg')).titel, 'Vorschaubild ist kein Bild');
  } finally { await s.schliessen(); }
  assert.equal(istSvgDokument(svg16), true);
  const be = Buffer.from('<svg/>', 'utf16le').swap16();
  assert.equal(istSvgDokument(Buffer.concat([Buffer.from([0xfe, 0xff]), be])), true);
  assert.equal(bitmapSignatur(Buffer.from('BM\0\0\0\0\0\0\0\0\0\0\0\0', 'latin1')), 'BMP');
  assert.equal(bitmapSignatur(Buffer.from([0, 0, 1, 0, 1, 0])), 'ICO');
  assert.equal(bitmapSignatur(Buffer.from('II*\0', 'latin1')), 'TIFF');
  assert.equal(bitmapSignatur(Buffer.from([0xff, 0x0a, 0, 0])), 'JPEG XL');
  assert.equal(bitmapSignatur(Buffer.from('Not Found')), null);
  assert.equal(bitmapSignatur(Buffer.from('\u001b[31mNot Found')), null);
});
