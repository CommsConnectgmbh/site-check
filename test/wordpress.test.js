import { test } from 'node:test';
import assert from 'node:assert/strict';
import { erkenneWordPress, erzeugeWpVerzeichnis, pruefeWordPress, vergleicheVersionen } from '../src/checks/wordpress.js';
import { pruefe, punkte } from '../src/pruefen.js';
import { testOptionen } from './hilfen.js';

const generator = '<meta content="WordPress 6.7.2" name="Generator">';
const plugin = (slug, version = '1.2') => `/wp-content/plugins/${slug}/datei.js?ver=${version}`;
const verzeichnis = { kernAktuell: async () => '6.7.2', pluginAktuell: async () => '1.2' };

test('WordPress: jedes Signal genügt für sich', async () => {
  for (const [html, adressen] of [
    [generator, []],
    ['<script src="/wp-content/datei.js"></script>', []],
    ['<script src="/wp-includes/datei.js"></script>', []],
    ['<link href="https://beispiel.test/wp-json/" rel="alternate https://api.w.org/">', []],
    ['', ['https://cdn.test/wp-content/datei.css']],
    ['', ['https://cdn.test/wp-includes/datei.js']],
  ]) {
    assert.equal(erkenneWordPress(html, adressen).istWordPress, true);
  }
  assert.equal(erkenneWordPress(generator, []).kernVersion, '6.7.2');
  const html = '<title>Ohne WordPress</title><!-- <meta name="generator" content="WordPress 1.0"> -->';
  assert.equal(erkenneWordPress(html, ['/datei.js']).istWordPress, false);
  assert.deepEqual(await pruefeWordPress(html, ['/datei.js'], {
    verzeichnis: { kernAktuell: () => assert.fail(), pluginAktuell: () => assert.fail() },
  }), []);
});

test('WordPress: Plugins und Themes aus sichtbaren Adressen, mit Slug- und Versionsprüfung', () => {
  const html = generator + '<link href="/wp-content/themes/mein-theme/style.css?x=1&amp;ver=3.0" rel="stylesheet">';
  const adressen = [
    plugin('mein-plugin', '6.7.2'), plugin('mein-plugin'), plugin('mein-plugin'),
    plugin('anderes_plugin', '6.7.2'), plugin('datum', '2026-12-11'),
    plugin('zu-viele-teile', '1.2.3.4.5'), plugin('ein-teil', '7'),
    plugin('a'.repeat(80), '1.2.3.4'), plugin('a'.repeat(81)), plugin('Gross'), plugin('punkt.name'),
    plugin('a%2fb'), '/wp-content/themes/mein-theme/anderes.css',
    'https://cdn.test/fremd.js?pfad=/wp-content/plugins/query/datei.js&ver=1.2',
  ];
  assert.deepEqual(erkenneWordPress(html, adressen), {
    istWordPress: true, kernVersion: '6.7.2',
    plugins: [
      { slug: 'mein-plugin', version: '1.2' }, { slug: 'anderes_plugin', version: '' },
      { slug: 'datum', version: '' }, { slug: 'zu-viele-teile', version: '' },
      { slug: 'ein-teil', version: '7' }, { slug: 'a'.repeat(80), version: '1.2.3.4' },
    ],
    themes: [{ slug: 'mein-theme', version: '3.0' }],
  });
  assert.equal(erkenneWordPress('', Array.from({ length: 41 }, (_, i) => plugin(`plugin-${i}`))).plugins.length, 40);
});

test('WordPress: Versionsbestandteile werden numerisch verglichen', () => {
  assert.equal(vergleicheVersionen('6.10', '6.9.9'), 1);
  assert.equal(vergleicheVersionen('6.9.9', '6.10'), -1);
  assert.equal(vergleicheVersionen('6.1', '06.01.0.0'), 0);
  assert.equal(vergleicheVersionen('1.9007199254740992', '1.9007199254740993'), -1);
});

test('WordPress: Kernstand, sichtbare Version und erkannte Erweiterungen melden', async () => {
  const aktuell = await pruefeWordPress(generator, [plugin('sichtbar'), plugin('ohne-version', 'hash')], { verzeichnis });
  assert.deepEqual(aktuell.map(({ id, status, schwere, bereich }) => [id, status, schwere, bereich]), [
    ['wp-erkannt', 'hinweis', 'info', 'sicherheit'],
    ['wp-version-sichtbar', 'hinweis', 'niedrig', 'sicherheit'],
    ['wp-kern-aktuell', 'ok', 'info', 'sicherheit'],
    ['wp-plugins', 'hinweis', 'info', 'sicherheit'],
  ]);
  assert.equal(aktuell[0].titel, 'WordPress erkannt');
  assert.match(aktuell[0].detail, /2 Plugins und 0 Themes.*ausgelieferten Seitencode.*Weitere können installiert sein/);
  assert.match(aktuell[1].tipp, /Versionsangabe.*entfernen/);
  assert.match(aktuell[3].detail, /sichtbar, ohne-version.*ohne erkennbare Version: 1 von 2/);
  assert.equal(punkte([aktuell[0], aktuell[2], aktuell[3]]), 100);
  assert.equal(punkte([aktuell[0], aktuell[2], aktuell[3], { status: 'nicht_pruefbar' }]), null);

  const veraltet = await pruefeWordPress(generator, [], { verzeichnis: { kernAktuell: async () => '6.8' } });
  assert.equal(veraltet[2].id, 'wp-kern-veraltet');
  assert.equal(veraltet[2].status, 'problem');
  assert.equal(veraltet[2].schwere, 'mittel');
  assert.match(veraltet[2].detail, /6\.7\.2.*6\.8/);
  const neuer = await pruefeWordPress(generator, [], { verzeichnis: { kernAktuell: async () => '6.7.1' } });
  assert.deepEqual(neuer.map((b) => b.id), ['wp-erkannt', 'wp-version-sichtbar']);
});

test('WordPress: Plugin-Befunde sind vorsichtig, begrenzt und zählen fehlende Verzeichniseinträge', async () => {
  const adressen = [...Array.from({ length: 11 }, (_, i) => plugin(`alt-${i}`, '1.0')), plugin('kauf-plugin')];
  const befunde = await pruefeWordPress('', adressen, { verzeichnis: {
    pluginAktuell: async (slug) => slug === 'kauf-plugin' ? '' : '2.0',
  } });
  assert.deepEqual(befunde.map((b) => b.id), ['wp-erkannt', 'wp-plugins-veraltet']);
  const [, befund] = befunde;
  assert.equal(befund.titel, 'Vermutlich veraltete Plugins');
  assert.equal(befund.status, 'problem');
  assert.equal(befund.schwere, 'mittel');
  assert.match(befund.detail, /11 vermutlich veraltete Plugins/);
  assert.equal([...befund.detail.matchAll(/\(sichtbar 1\.0, aktuell 2\.0\)/g)].length, 10);
  assert.match(befund.detail, /Dateiadressen.*abweichen/);
  assert.match(befund.detail, /Für 1 der Plugins lieferte das Verzeichnis keine Version/);
  assert.match(befund.tipp, /aktualisieren.*ersetzen oder entfernen.*automatische Updates.*regelmäßige Wartung/);

  const nurKauf = await pruefeWordPress('', [plugin('kauf-plugin')], { verzeichnis: { pluginAktuell: async () => '' } });
  assert.equal(nurKauf[1].id, 'wp-plugins');
  assert.match(nurKauf[1].detail, /Für 1 der Plugins lieferte das Verzeichnis keine Version/);
});

test('WordPress: bei unerreichbarem Verzeichnis bleiben nur Beobachtungen', async () => {
  const offline = async () => { throw new Error('Verzeichnis nicht erreichbar'); };
  const befunde = await pruefeWordPress(generator, [plugin('eins')], {
    verzeichnis: { kernAktuell: offline, pluginAktuell: offline },
  });
  assert.deepEqual(befunde.map((b) => b.id), ['wp-erkannt', 'wp-version-sichtbar', 'wp-plugins']);
});

test('WordPress: maximal 15 Plugin-Abfragen, vier gleichzeitig und 20 Namen im Befund', async () => {
  let aktiv = 0;
  let maximal = 0;
  const aufrufe = [];
  const adressen = Array.from({ length: 25 }, (_, i) => plugin(`plugin-${i}`));
  const befunde = await pruefeWordPress('', adressen, { verzeichnis: { async pluginAktuell(slug) {
    aufrufe.push(slug);
    maximal = Math.max(maximal, ++aktiv);
    await new Promise((resolve) => setImmediate(resolve));
    aktiv--;
    return '1.2';
  } } });
  assert.deepEqual(aufrufe, Array.from({ length: 15 }, (_, i) => `plugin-${i}`));
  assert.equal(maximal, 4);
  assert.equal([...befunde[1].detail.matchAll(/plugin-\d+/g)].length, 20);
  assert.match(befunde[1].detail, /Bei 10 der Plugins blieb der Abgleich trotz sichtbarer Version offen/);
});

test('WordPress: Gesamtfrist gibt Teilbefunde zurück und startet keine weiteren Abfragen', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const aufrufe = [];
  let spaetFertig;
  const spaet = new Promise((resolve) => { spaetFertig = resolve; });
  const ergebnis = pruefeWordPress(generator, Array.from({ length: 8 }, (_, i) => plugin(`plugin-${i}`)), {
    verzeichnis: { ...verzeichnis, pluginAktuell: (slug) => { aufrufe.push(slug); return spaet; } },
  });
  await Promise.resolve();
  t.mock.timers.tick(7999);
  let fertig = false;
  ergebnis.then(() => { fertig = true; });
  await Promise.resolve();
  assert.equal(fertig, false);
  t.mock.timers.tick(1);
  const befunde = await ergebnis;
  assert.equal(aufrufe.length, 4);
  assert.ok(befunde.some((b) => b.id === 'wp-kern-aktuell'));
  assert.match(befunde.at(-1).detail, /Bei 8 der Plugins blieb der Abgleich trotz sichtbarer Version offen/);
  spaetFertig('9.9');
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(aufrufe.length, 4);
});

test('WordPress.org: feste Endpunkte, nur der Slug, keine Cookies oder Referer', async () => {
  const aufrufe = [];
  const geheim = 'gepruefte-domain.test';
  const wp = erzeugeWpVerzeichnis({ fetchImpl: async (href, optionen) => {
    const url = new URL(href);
    aufrufe.push({ url, optionen });
    return url.pathname.startsWith('/core/')
      ? Response.json({ offers: [{ current: '6.8' }] })
      : Response.json({ version: '1.8' });
  } });
  const befunde = await pruefeWordPress(generator, [`https://${geheim}${plugin('mein-plugin')}`], { verzeichnis: wp });
  assert.ok(befunde.some((b) => b.id === 'wp-plugins-veraltet'));
  assert.equal(await wp.pluginAktuell(`https://${geheim}/`), '');
  assert.deepEqual(aufrufe.map(({ url }) => url.origin), ['https://api.wordpress.org', 'https://api.wordpress.org']);
  const [kern, erweiterung] = aufrufe;
  assert.equal(kern.url.pathname, '/core/version-check/1.7/');
  assert.equal(kern.url.search, '');
  assert.equal(erweiterung.url.pathname, '/plugins/info/1.2/');
  assert.deepEqual(Object.fromEntries(erweiterung.url.searchParams), {
    action: 'plugin_information', 'request[slug]': 'mein-plugin', 'request[fields][versions]': '0',
  });
  for (const { url, optionen } of aufrufe) {
    assert.ok(!url.href.includes(geheim));
    assert.deepEqual([...new Headers(optionen.headers)], []);
    assert.equal(optionen.credentials, 'omit');
    assert.equal(optionen.referrer, '');
    assert.equal(optionen.referrerPolicy, 'no-referrer');
    assert.equal(optionen.redirect, 'error');
    assert.ok(optionen.signal instanceof AbortSignal);
  }
});

test('WordPress.org: alternative Kernversion, fehlende Einträge und ungültige Antworten', async () => {
  const wp = (antwort) => erzeugeWpVerzeichnis({ fetchImpl: async () => antwort });
  assert.equal(await wp(Response.json({ offers: [{ version: '6.8' }] })).kernAktuell(), '6.8');
  assert.equal(await wp(Response.json({ error: 'Plugin not found.' })).pluginAktuell('gekauft'), '');
  assert.equal(await wp(Response.json({ version: '1.2-beta' })).pluginAktuell('beta'), '');
  assert.equal(await wp(new Response('ungültig')).kernAktuell(), '');
  assert.equal(await wp(new Response('nicht gefunden', { status: 404 })).pluginAktuell('gekauft'), '');
});

test('WordPress.org: Leselimit bricht den Antwortstrom ab', async () => {
  let stuecke = 0;
  let abgebrochen = false;
  const antwort = new Response(new ReadableStream({
    pull(controller) { stuecke++; controller.enqueue(new Uint8Array(50_000)); },
    cancel() { abgebrochen = true; },
  }, { highWaterMark: 0 }));
  const wp = erzeugeWpVerzeichnis({ fetchImpl: async () => antwort });
  assert.equal(await wp.kernAktuell(), '');
  assert.equal(stuecke, 5);
  assert.equal(abgebrochen, true);
});

test('WordPress.org: Zeitüberschreitung ergibt eine leere Version', async () => {
  let abgebrochen = false;
  const wp = erzeugeWpVerzeichnis({ zeitMs: 10, fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Signal blieb aus')), 1000);
    signal.addEventListener('abort', () => {
      abgebrochen = true;
      clearTimeout(timer);
      reject(signal.reason);
    }, { once: true });
  }) });
  assert.equal(await wp.kernAktuell(), '');
  assert.equal(abgebrochen, true);
});

test('WordPress in pruefe(): HTML bei fehlendem Browser, keine zusätzlichen Ziel-Anfragen', async () => {
  const anfragen = [];
  const optionen = testOptionen({
    async abruf(href, { methode = 'GET' } = {}) {
      const url = new URL(href);
      anfragen.push(`${methode} ${url.href}`);
      const startseite = url.pathname === '/';
      const status = startseite && url.protocol === 'https:' ? 200 : 404;
      return { ok: true, url: url.href, status, headers: new Headers({ 'content-type': 'text/html' }),
        text: status === 200 ? generator + `<script src="${plugin('aus-html')}"></script>` : '', kette: [] };
    },
  }, { chromePfad: '/nicht-vorhandener-pruefbrowser', wpVerzeichnis: verzeichnis });
  const mit = await pruefe('https://wordpress.test/', optionen);
  const mitAnfragen = anfragen.splice(0).sort();
  const ohne = await pruefe('https://wordpress.test/', { ...optionen, wordpress: false });
  assert.ok(mitAnfragen.length > 0);
  assert.deepEqual(mitAnfragen, anfragen.sort());
  assert.ok(mit.befunde.some((b) => b.id === 'wp-plugins' && b.detail.includes('aus-html')));
  assert.ok(ohne.befunde.every((b) => !b.id.startsWith('wp-')));
});

test('WordPress in pruefe(): Bot-Schutz überspringt den Versionsabgleich', async () => {
  let abfragen = 0;
  const ergebnis = await pruefe('https://wordpress.test/', testOptionen({
    async abruf(href) {
      return { ok: true, url: String(href), status: 403, headers: new Headers({ 'x-vercel-mitigated': 'challenge' }),
        text: generator, kette: [] };
    },
  }, { wpVerzeichnis: { kernAktuell: async () => { abfragen++; return '6.8'; } } }));
  assert.equal(abfragen, 0);
  assert.ok(ergebnis.befunde.some((b) => b.id === 'bot-schutz'));
  assert.ok(ergebnis.befunde.every((b) => !b.id.startsWith('wp-')));
});
