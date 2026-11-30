// Drosselung pro Host: die Prüfung darf die Bot-Abfrage nicht selbst auslösen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { erzeugeDrossel } from '../src/drossel.js';
import { pruefe } from '../src/pruefen.js';
import { starteServer, testOptionen, warte } from './hilfen.js';

test('Drossel: höchstens 2 gleichzeitig pro Host, Mindestabstand zwischen Starts, andere Hosts unabhängig', async () => {
  const server = await starteServer(async (req, res) => { await warte(60); res.end('ok'); });
  try {
    const aufrufe = [];
    const abruf = erzeugeDrossel({ gleichzeitig: 2, abstandMs: 40 }).umhuelle((href, o) => {
      aufrufe.push({ host: new URL(href).hostname, t: performance.now() });
      return server.abruf(href, o);
    });
    const ergebnisse = await Promise.all([
      ...Array.from({ length: 8 }, (_, i) => abruf(`https://a.test/${i}`)),
      abruf('https://b.test/x'),
    ]);
    assert.ok(ergebnisse.every((r) => r.ok && r.status === 200));
    assert.ok(server.stat.maxAktiv.get('a.test') <= 2, `max gleichzeitig: ${server.stat.maxAktiv.get('a.test')}`);
    const starts = aufrufe.filter((s) => s.host === 'a.test').map((s) => s.t).sort((x, y) => x - y);
    assert.equal(starts.length, 8);
    for (let i = 1; i < starts.length; i++) assert.ok(starts[i] - starts[i - 1] >= 38, `Abstand ${starts[i] - starts[i - 1]} ms`);
    // b.test stand nicht in der Schlange von a.test: Start vor dem dritten a.test-Start
    const b = aufrufe.find((s) => s.host === 'b.test').t;
    assert.ok(b < starts[2], 'b.test musste auf a.test warten');
  } finally {
    await server.schliessen();
  }
});

test('Drossel: Warten ist begrenzt und abbrechbar, das Zeitlimit des Abrufs bleibt hart', async () => {
  const server = await starteServer(async (req, res) => { await warte(req.url === '/haengt' ? 3000 : 10); res.end('ok'); });
  try {
    const abruf = erzeugeDrossel({ gleichzeitig: 1, abstandMs: 0, maxWarteMs: 300 }).umhuelle(server.abruf);
    const t0 = Date.now();
    const erster = abruf('https://a.test/haengt', { zeitlimitMs: 1000 });
    const zweiter = await abruf('https://a.test/danach');
    assert.equal(zweiter.ok, false);
    assert.match(zweiter.fehler, /Warteschlange/);
    assert.ok(Date.now() - t0 < 900, 'Warteschlange hat das Limit überschritten');
    const r1 = await erster;
    assert.equal(r1.ok, false, 'Zeitlimit des hängenden Abrufs greift trotz Drossel');
    assert.ok(Date.now() - t0 < 2500);
    // Platz wurde freigegeben: der nächste Abruf läuft sofort
    assert.equal((await abruf('https://a.test/frei')).status, 200);
    // Abbruch per Signal während des Wartens
    const ctrl = new AbortController();
    const blockiert = abruf('https://a.test/haengt', { zeitlimitMs: 1000 });
    const wartend = abruf('https://a.test/x', { signal: ctrl.signal });
    ctrl.abort();
    assert.equal((await wartend).fehler, 'Abgebrochen');
    await blockiert;
  } finally {
    await server.schliessen();
  }
});

test('Gesamtprüfung: kein Host bekommt mehr als 2 Anfragen gleichzeitig (auch vom Prüf-Browser)', { timeout: 120_000 }, async () => {
  const bilder = Array.from({ length: 12 }, (_, i) => `<img src="/bild${i}.png">`).join('');
  const skripte = Array.from({ length: 6 }, (_, i) => `<script src="/s${i}.js"></script>`).join('');
  const server = await starteServer(async (req, res, { pfad }) => {
    await warte(30);
    if (pfad === '/' ) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(`<!doctype html><title>Start</title>${bilder}${skripte}<a href="/impressum">Impressum</a><a href="/datenschutz">Datenschutz</a>`);
    }
    if (pfad.endsWith('.js')) { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end('1'); }
    res.writeHead(404); res.end('nicht da');
  });
  try {
    const e = await pruefe('drossel.test', testOptionen(server));
    assert.ok(e.befunde.length > 5);
    assert.ok(server.stat.anfragen.some((a) => a.includes('/bild11.png')), 'Browser hat die Seite nicht geladen');
    assert.ok(server.stat.maxAktiv.get('drossel.test') <= 2, `max gleichzeitig: ${server.stat.maxAktiv.get('drossel.test')}`);
  } finally {
    await server.schliessen();
  }
});
