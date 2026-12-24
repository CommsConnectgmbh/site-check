// Präparierte Seiten dürfen den Check nicht ausbremsen: Aufwand linear zur Länge, Ergebnis wie zuvor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { htmlZuText, linksAusHtml } from '../src/text.js';
import { erkenneWordPress } from '../src/checks/wordpress.js';

const LANG = 1_500_000; // Obergrenze für den Text einer Seite
// Grenze mit Luft für belastete Rechner: Der frühere quadratische Aufwand läge bei dieser Länge über 20 Sekunden.
function zuegig(name, fn, grenzeMs = 8000) {
  const t = performance.now(); fn(); const ms = Math.round(performance.now() - t);
  assert.ok(ms < grenzeMs, `${name}: ${ms} ms`);
}

test('htmlZuText: nie geschlossene Kommentare, Elemente und Tags', () => {
  for (const teil of ['<!--', '<script>', '<style ', '<svg></script', '</script ', '<a ', '<div ', '<x ', '<', '<script></style>', '<!--<a <div <x ']) {
    zuegig(teil, () => htmlZuText(teil.repeat(LANG / teil.length)));
    zuegig(`${teil} mit Schluss`, () => htmlZuText(`${teil.repeat(LANG / teil.length)}--></script></svg>>`));
  }
});

test('linksAusHtml: nie geschlossene Links, Adressen und Anführungszeichen', () => {
  for (const teil of ['<a ', '<a href="', '<a href="x">', '<a href=" ', "<a href='x' ", '<a href="x"></b>', 'href="x"', '<a href=">', '<a href="x>', '<a href="x" href="', '<a href="">']) {
    zuegig(teil, () => linksAusHtml(teil.repeat(LANG / teil.length)));
    zuegig(`${teil} mit Schluss`, () => linksAusHtml(`${teil.repeat(LANG / teil.length)}"></a>`));
  }
});

test('WordPress: lange Leerraumfolgen im Tag', () => {
  const leer = ' '.repeat(LANG);
  zuegig('Leerraum', () => assert.equal(erkenneWordPress(`<link${leer}>`).istWordPress, false));
  zuegig('Attribut nach Leerraum', () => assert.equal(erkenneWordPress(`<link${leer}rel${leer}=${leer}"https://api.w.org/">`).istWordPress, true));
});

test('htmlZuText: Ergebnis bei gewöhnlichem und kaputtem HTML', () => {
  for (const [html, text] of [
    ['<p>Hallo <b>We</b>lt</p><!-- weg --><script>x</script><p>Zwei</p>', 'Hallo Welt\nZwei'],
    ['a<!-- offen', 'a<!-- offen'], ['a<script>x', 'a x'], ['a<SCRIPT>x</script >b', 'a b'], ['a<style>x</script>y</style>b', 'a b'], ['1 < 2 <b', '1 < 2 <b'], ['', ''],
  ]) assert.equal(htmlZuText(html), text, html);
});

test('linksAusHtml: Adresse und Inhalt', () => {
  assert.deepEqual(linksAusHtml('<a class="x" href="/a">A <b>1</b></a><a name="n">kein Link</a><A HREF=\'/b\' id=2></A><a href="/c">offen'), [
    { href: '/a', html: 'A <b>1</b>' }, { href: '/b', html: '' },
  ]);
  for (const [html, erwartet] of [
    ['<a href="/x?a>b">I</a>', ['/x?a>b', 'I']], ["<a class='k' href='/x?a>b>c' id=1>I</a>", ['/x?a>b>c', 'I']], ['<a href="/x>I</a><p title="b">', null],
    ['İİİİİİİİ<a href="/x">I</a><a href="/y">offen', ['/x', 'I']], ['İİİİİİİİ<a href="/x">I</a><a href="/y', ['/x', 'I']], ['İ<A HREF="/x">İ</A><a ', ['/x', 'İ']], ['<a </a', null],
    ['<a href="">I</a>', null], ['<a href="/x>I</a>', null], ['<a href="/1" data-href="/2">I</a>', ['/2', 'I']], ['<a <a href="/x">I</a>', ['/x', 'I']],
  ]) assert.deepEqual(linksAusHtml(html).map((l) => [l.href, l.html]), erwartet ? [erwartet] : [], html);
});
