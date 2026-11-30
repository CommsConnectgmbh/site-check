// Astra-Punkte 30.11.2026: (1) rein passiv, (2) TLS-Netzweg geschützt, (3) echtes Leselimit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { EventEmitter } from 'node:events';
import { Agent } from 'undici';
import { abrufen } from '../src/http.js';
import { ladeSeite } from '../src/checks/browser.js';
import { zertifikat } from '../src/checks/transport.js';
import { starteServer } from './hilfen.js';

const aufloeser = async (host) => (host === 'intern.test' ? [{ address: '10.0.0.5', family: 4 }] : [{ address: '93.184.216.34', family: 4 }]);

async function lokal(handler) {
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const verbinde = () => new Agent({ connect: (_o, cb) => { const s = net.connect(port, '127.0.0.1'); s.once('connect', () => cb(null, s)); s.once('error', (e) => cb(e)); return s; } });
  return { verbinde, schliessen: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
}

test('Passiv (Abruf): POST, PUT, DELETE, PATCH werden abgelehnt und erreichen den Server nie', async () => {
  const methoden = [];
  const s = await lokal((req, res) => { methoden.push(req.method); res.end('x'); });
  try {
    for (const m of ['POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS']) {
      const r = await abrufen('http://ziel.test/', { methode: m, koerper: 'daten', aufloeser, verbinde: s.verbinde });
      assert.equal(r.ok, false, m);
    }
    assert.deepEqual(methoden, []);
    const g = await abrufen('http://ziel.test/', { aufloeser, verbinde: s.verbinde });
    assert.equal(g.ok, true);
    assert.deepEqual(methoden, ['GET']);
  } finally { await s.schliessen(); }
});

test('Passiv (Prüf-Browser): Seiten-Skripte können nichts senden (fetch/XHR POST, PUT, DELETE, sendBeacon, Formular)', { timeout: 90_000 }, async () => {
  const gesehen = [];
  const seite = `<!doctype html><title>t</title>
<form id="f" method="post" action="/formular"><input name="a" value="1"></form>
<script>
fetch('/api', { method: 'POST', body: 'x' }).catch(() => {});
fetch('/api', { method: 'PUT', body: 'x' }).catch(() => {});
fetch('/api', { method: 'DELETE' }).catch(() => {});
const x = new XMLHttpRequest(); x.open('POST', '/xhr'); x.send('x');
navigator.sendBeacon('/beacon', 'x');
fetch('/lesen').catch(() => {});
setTimeout(() => document.getElementById('f').submit(), 200);
</script>`;
  const server = await starteServer(async (req, res, { pfad }) => {
    gesehen.push(`${req.method} ${pfad}`);
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(pfad === '/' ? seite : 'ok');
  });
  try {
    await ladeSeite(new URL('https://passiv.test/'), { abruf: server.abruf, gesamtMs: 20_000 });
    const nichtLesend = gesehen.filter((g) => !g.startsWith('GET ') && !g.startsWith('HEAD '));
    assert.deepEqual(nichtLesend, [], 'keine schreibende Anfrage erreicht das Ziel');
    assert.ok(gesehen.includes('GET /'), 'Seite selbst geladen');
    assert.ok(gesehen.includes('GET /lesen'), 'lesende Anfragen funktionieren weiter');
  } finally { await server.schliessen(); }
});

test('Leselimit: höchstens maxBytes behalten, Verbindung danach abgebrochen, Range angefragt', async () => {
  let gesendet = 0; let range = ''; let geschlossenVorEnde = false;
  const STUECKE = 60, GROESSE = 4096;
  const s = await lokal(async (req, res) => {
    range = req.headers.range || '';
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.on('close', () => { if (gesendet < STUECKE) geschlossenVorEnde = true; });
    for (let i = 0; i < STUECKE && !res.destroyed; i++) {
      res.write('A'.repeat(GROESSE)); gesendet++;
      await new Promise((r) => setTimeout(r, 15));
    }
    res.end();
  });
  try {
    const r = await abrufen('http://gross.test/.env', { maxBytes: 512, aufloeser, verbinde: s.verbinde });
    assert.equal(r.ok, true);
    assert.equal(r.text.length, 512);
    assert.equal(range, 'bytes=0-511');
    await new Promise((res) => setTimeout(res, 200));
    assert.ok(geschlossenVorEnde, `Verbindung vor dem Ende abgebrochen (gesendet ${gesendet}/${STUECKE})`);
    assert.ok(gesendet < 10, `Server konnte nur wenige Stücke senden (${gesendet})`);
  } finally { await s.schliessen(); }
});

test('TLS-Netzweg: Sperre vor DNS, private Auflösung abgelehnt, sonst nur gepinnte Adresse auf Port 443', async () => {
  const aufrufe = [];
  const verbinde = (opt, cb) => { aufrufe.push(opt); const ee = new EventEmitter(); setImmediate(() => ee.emit('error', Object.assign(new Error('test'), { code: 'TEST' }))); return Object.assign(ee, { end() {}, destroy() {} }); };
  let dns = 0;
  const zaehlAufloeser = async (h) => { dns++; return aufloeser(h); };
  const g = await zertifikat('www.gesperrt.test', { aufloeser: zaehlAufloeser, hostErlaubt: (h) => !h.endsWith('gesperrt.test'), verbinde });
  assert.match(g.fehler, /gesperrt/);
  assert.equal(dns, 0, 'keine DNS-Auflösung für gesperrte Hosts');
  const i = await zertifikat('intern.test', { aufloeser, verbinde });
  assert.ok(i.fehler);
  assert.equal(aufrufe.length, 0, 'keine Verbindung zu intern auflösenden Hosts');
  await zertifikat('oeffentlich.test', { aufloeser, verbinde });
  assert.equal(aufrufe.length, 1);
  assert.deepEqual({ host: aufrufe[0].host, port: aufrufe[0].port, servername: aufrufe[0].servername }, { host: '93.184.216.34', port: 443, servername: 'oeffentlich.test' });
});

