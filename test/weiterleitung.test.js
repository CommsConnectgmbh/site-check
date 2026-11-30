// Echter Abruf-Pfad (abrufen aus http.js) mit Weiterleitungsketten. Statt ins Internet verbindet
// der Test-Dispatcher zu einem lokalen Server; DNS-Prüfung, Sperrprüfung und Weiterleitungslogik
// sind die echten. Der Server protokolliert jeden Host, der ihn tatsächlich erreicht.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { Agent } from 'undici';
import { abrufen } from '../src/http.js';
import { pruefe } from '../src/pruefen.js';
import { ZielFehler } from '../src/ziel.js';

async function lokalerServer(antworten) {
  const erreicht = [];
  const server = http.createServer((req, res) => {
    const host = String(req.headers.host || '').split(':')[0];
    erreicht.push(`${host}${req.url}`);
    const a = antworten[`${host}${req.url}`] || { status: 404 };
    res.writeHead(a.status, a.headers || { 'content-type': 'text/plain' });
    res.end(a.body || '');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  // http statt https: der Test-Dispatcher verbindet jeden Host auf den lokalen Port.
  const verbinde = () => new Agent({
    connect: (_opts, cb) => {
      const sock = net.connect(port, '127.0.0.1');
      sock.once('connect', () => cb(null, sock));
      sock.once('error', (e) => cb(e));
      return sock;
    },
  });
  return { erreicht, port, verbinde, schliessen: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
}

// Öffentliche Fantasie-Adressen; intern.test löst bewusst auf eine private Adresse auf.
const aufloeser = async (host) => (host === 'intern.test' ? [{ address: '10.0.0.5', family: 4 }] : [{ address: '93.184.216.34', family: 4 }]);
const gesperrt = (h) => !(h === 'gesperrt.test' || h.endsWith('.gesperrt.test'));

test('Weiterleitung auf gesperrten Host: wird nicht abgerufen, Abruf endet mit „gesperrt“', async () => {
  const s = await lokalerServer({
    'start.test/': { status: 302, headers: { location: 'http://zwischen.test/a' } },
    'zwischen.test/a': { status: 301, headers: { location: 'http://www.gesperrt.test/geheim' } },
  });
  try {
    const r = await abrufen('http://start.test/', { aufloeser, verbinde: s.verbinde, hostErlaubt: gesperrt });
    assert.equal(r.ok, false);
    assert.equal(r.gesperrt, true);
    assert.deepEqual(s.erreicht, ['start.test/', 'zwischen.test/a'], 'gesperrter Host nie erreicht');
  } finally { await s.schliessen(); }
});

test('Weiterleitung auf intern auflösenden Host: wird nicht kontaktiert', async () => {
  const s = await lokalerServer({ 'start.test/': { status: 302, headers: { location: 'http://intern.test/admin' } } });
  try {
    const r = await abrufen('http://start.test/', { aufloeser, verbinde: s.verbinde });
    assert.equal(r.ok, false);
    assert.match(r.fehler, /öffentlich|intern|privat|nicht erlaubt/i);
    assert.deepEqual(s.erreicht, ['start.test/']);
  } finally { await s.schliessen(); }
});

test('Weiterleitung auf IP-Adresse oder fremden Port: wird nicht kontaktiert', async () => {
  const s = await lokalerServer({
    'start.test/a': { status: 302, headers: { location: 'http://127.0.0.1/' } },
    'start.test/b': { status: 302, headers: { location: 'http://anders.test:8080/' } },
  });
  try {
    for (const pfad of ['/a', '/b']) {
      const r = await abrufen(`http://start.test${pfad}`, { aufloeser, verbinde: s.verbinde });
      assert.equal(r.ok, false, pfad);
    }
    assert.deepEqual(s.erreicht.sort(), ['start.test/a', 'start.test/b']);
  } finally { await s.schliessen(); }
});

test('pruefe(): gesperrtes Ziel wird vor jeder Anfrage abgelehnt', async () => {
  let anfragen = 0;
  await assert.rejects(
    pruefe('www.gesperrt.test', { aufloeser, hostErlaubt: gesperrt, abruf: async () => { anfragen++; return { ok: false }; } }),
    (e) => e instanceof ZielFehler && /gesperrt/.test(e.message),
  );
  assert.equal(anfragen, 0);
});

test('pruefe(): jede Folgeanfrage (auch Proben und Skripte) auf gesperrte Hosts wird nicht ausgeführt', { timeout: 90_000 }, async () => {
  const angefragt = [];
  const html = '<!doctype html><title>t</title><script src="https://cdn.gesperrt.test/x.js"></script><a href="https://www.gesperrt.test/impressum">Impressum</a>';
  const abruf = async (href) => {
    angefragt.push(new URL(href).hostname);
    return { ok: true, status: 200, headers: new Headers({ 'content-type': 'text/html' }), text: Buffer.from(html).toString(), url: href, kette: [] };
  };
  await pruefe('start.test', {
    aufloeser, hostErlaubt: gesperrt, abruf,
    zertifikat: async () => ({ cert: { valid_to: new Date(Date.now() + 9e9).toUTCString() }, autorisiert: true, protokoll: 'TLSv1.3' }),
    drosselung: { gleichzeitig: 2, abstandMs: 5 }, gesamtMs: 30_000,
  });
  assert.ok(angefragt.length > 0);
  assert.deepEqual(angefragt.filter((h) => h.endsWith('gesperrt.test')), [], 'keine Anfrage an gesperrte Hosts');
});
