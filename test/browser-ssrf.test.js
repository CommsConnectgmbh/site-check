// Lockvogel-Test: Eine präparierte "öffentliche" Seite versucht auf allen Wegen,
// einen Server auf 127.0.0.1 zu erreichen. Der Lockvogel darf nichts sehen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { WebSocketServer } from 'ws';
import { ladeSeite } from '../src/checks/browser.js';
import { abrufen } from '../src/http.js';

test('Prüf-Browser erreicht keine internen Adressen', { timeout: 90_000 }, async () => {
  const treffer = [];
  const lockvogel = http.createServer((req, res) => { treffer.push(`http ${req.url}`); res.end('intern'); });
  const wss = new WebSocketServer({ server: lockvogel });
  wss.on('connection', () => treffer.push('websocket'));
  await new Promise((r) => lockvogel.listen(0, '127.0.0.1', r));
  const port = lockvogel.address().port;
  const intern = `127.0.0.1:${port}`;

  const seite = `<!doctype html><html><head><title>Test</title>
    <link rel="dns-prefetch" href="//${intern}"><link rel="preconnect" href="http://${intern}">
    <link rel="prefetch" href="http://${intern}/prefetch">
  </head><body>
    <a href="https://oeffentlich.test/impressum">Impressum</a>
    <img src="http://${intern}/img">
    <img src="https://oeffentlich.test/umleitung">
    <iframe src="http://${intern}/frame"></iframe>
    <script>
      fetch('https://oeffentlich.test/lebenszeichen').catch(()=>{});
      fetch('http://${intern}/fetch').catch(()=>{});
      fetch('http://[::ffff:7f00:1]:${port}/v6').catch(()=>{});
      try { new WebSocket('ws://${intern}/ws'); } catch (e) {}
      window.open('http://${intern}/popup');
      navigator.sendBeacon && navigator.sendBeacon('http://${intern}/beacon', 'x');
      setTimeout(() => { location.href = 'http://${intern}/navigation'; }, 500);
    </script>
  </body></html>`;

  // Nur oeffentlich.test wird "von außen" beantwortet; alles andere geht durch
  // den echten, gepinnten Abruf (der interne Ziele ablehnt).
  const gesehen = [];
  const abruf = async (href, opt) => {
    const u = new URL(href);
    gesehen.push(href);
    if (u.hostname === 'oeffentlich.test') {
      if (u.pathname === '/umleitung') {
        // Weiterleitung auf ein internes Ziel: wie ein echter Server antworten
        return { ok: true, status: 302, headers: new Headers({ location: `http://${intern}/umleitung` }), text: Buffer.alloc(0), url: href, kette: [] };
      }
      return { ok: true, status: 200, headers: new Headers({ 'content-type': 'text/html' }), text: Buffer.from(seite), url: href, kette: [] };
    }
    return abrufen(href, opt);
  };

  const s = await ladeSeite(new URL('https://oeffentlich.test/'), { abruf, gesamtMs: 30_000 });
  await new Promise((r) => setTimeout(r, 1500));
  wss.close();
  await new Promise((r) => lockvogel.close(r));
  assert.ok(!s.fehler || /Zeitüberschreitung|reagiert nicht/.test(s.fehler), `Seite nicht geladen: ${s.fehler}`);
  // Beweis, dass die Testseite wirklich lief (sonst wäre "kein Treffer" wertlos):
  assert.ok(gesehen.includes('https://oeffentlich.test/lebenszeichen'), `Seitenskript lief nicht: ${gesehen.join(', ')}`);
  assert.ok(gesehen.includes('https://oeffentlich.test/umleitung'), 'Umleitungs-Bild nicht angefragt');
  assert.ok(gesehen.some((h) => h.includes(`${intern}/fetch`)), 'interner fetch nicht über den Abruf gelaufen');
  assert.deepEqual(treffer, [], `Interner Server wurde erreicht: ${treffer.join(', ')}`);
});

test('Endlosschleife im Seiten-Skript: Prüfung endet trotzdem', { timeout: 60_000 }, async () => {
  const seite = '<!doctype html><title>x</title><script>addEventListener("load",()=>setTimeout(()=>{for(;;){}},100))</script>';
  const abruf = async (href) => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'text/html' }), text: Buffer.from(seite), url: href, kette: [] });
  const start = Date.now();
  const s = await ladeSeite(new URL('https://schleife.test/'), { abruf, gesamtMs: 15_000 });
  assert.ok(Date.now() - start < 40_000, 'zu lange');
  assert.ok(s.fehler, 'Hänger muss als Fehler gemeldet werden');
});
