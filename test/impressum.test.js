// Impressum: Erkennung auf normalisiertem sichtbarem Text, ohne leere Impressen durchzulassen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pruefeImpressumText, vertretungMitName } from '../src/checks/recht.js';
import { htmlZuText } from '../src/text.js';

const angaben = (t) => pruefeImpressumText(t).find((b) => b.id === 'impressum-angaben');

// Aufbau wie ein typisches React-Impressum: Bezeichnungen in eigenen <span>, Straße ohne Endung.
const REACT_IMPRESSUM = `<h1>Impressum</h1><div>
  <p><span class="font-semibold">Muster GmbH</span><br/>Tal<!-- --> <!-- -->30<br/>80331 M&uuml;nchen</p>
  <p><span class="font-semibold">Handelsregister:</span> HRB 123456, Amtsgericht M&uuml;nchen<br/>
     <span class="font-semibold">Vertreten durch:</span>
     Max Muster</p>
  <p><span>Telefon:</span> <a href="tel:+49891234">+49 89 1234 5678</a><br/><span>E-Mail:</span> <a href="mailto:info@muster.example">info@muster.example</a></p>
  <p><span>Umsatzsteuer-Identifikationsnummer gemäß § 27a UStG:</span><br/>DE123456789</p></div>`;

test('Impressum: Straße ohne Endung ("Tal 30") und Vertretung in getrenntem Tag werden erkannt', () => {
  const t = htmlZuText(REACT_IMPRESSUM);
  const b = pruefeImpressumText(t);
  assert.equal(angaben(t).status, 'ok', JSON.stringify(b));
  assert.deepEqual(b.filter((x) => x.status !== 'ok').map((x) => x.id), []);
  // derselbe Inhalt als Browser-Text (innerText: Tabs, geschützte Leerzeichen)
  const browser = 'Muster GmbH\nTal 30\n80331 München\nHandelsregister:\tHRB 123456, Amtsgericht München\nVertreten durch:\nMax Muster\nE-Mail: info@muster.example\nTelefon: +49 89 1234';
  assert.equal(angaben(browser).status, 'ok');
});

test('Impressum: Straßen ohne Endung im Anschriftblock, auch mit Komma, Zusatz und Bereich', () => {
  for (const s of ['Tal 30\n80331 München', 'Tal 30, 80331 München', 'Neuer Wall 10\n20354 Hamburg', 'Zeil 5a\n60313 Frankfurt', 'Kö 12-14\n40212 Düsseldorf']) {
    const t = `Max Muster\n${s}\nE-Mail: a@b.de\nTel. 089 123456`;
    assert.equal(angaben(t).status, 'ok', s);
  }
});

test('Impressum: Vertretung über Tags, Entities und weiche Trennstriche getrennt', () => {
  const html = [
    '<dl><dt>Gesch&auml;fts&shy;f&uuml;hrer</dt><dd><span>Max</span> <span>Muster</span></dd></dl>',
    '<p><strong>Vertreten durch den Geschäftsführer (CEO):</strong></p><p>Dr. Erika M. Muster-Schmidt</p>',
    '<p>Geschäftsführende Gesellschafter: <b>Max von Muster</b>, Erika Muster</p>',
    '<p>Vertretungsberechtigte Geschäftsführerin:<br>Erika&nbsp;Muster</p>',
  ];
  for (const h of html) assert.equal(vertretungMitName(htmlZuText(h)), true, h);
});

test('Impressum: wirklich fehlende Angaben fallen weiterhin durch', () => {
  // leeres Impressum mit nur Bezeichnungen
  const leer = 'Muster GmbH\n80331 München\nHandelsregister:\nRegistergericht:\nGeschäftsführer:\nTelefon: 089 1234\nE-Mail: info@muster.example';
  const p = angaben(leer);
  assert.equal(p.status, 'problem');
  for (const k of ['Straße und Hausnummer', 'Registernummer', 'Name der vertretungsberechtigten Person']) assert.match(p.detail, new RegExp(k));
  // Bezeichnung gefolgt von Feldnamen statt eines Namens
  assert.equal(vertretungMitName('Geschäftsführer\nHandelsregister Amtsgericht München'), false);
  assert.equal(vertretungMitName('Vertreten durch:\nTelefon Kontakt'), false);
  assert.equal(vertretungMitName('Vertreten durch:'), false);
  // Postfach und Registernummer sind keine Straße
  for (const s of ['Postfach 1234\n80331 München', 'HRB 1234\n80331 München']) {
    assert.match(angaben(`Max Muster\n${s}\nE-Mail: a@b.de`).detail, /Straße und Hausnummer/, s);
  }
  // Einzeiler ohne Hausnummer bleibt ein Problem (Codex-Fall)
  assert.equal(angaben('Beispiel GmbH, 10115 Berlin, info@example.org, Handelsregister, Geschäftsführer').status, 'problem');
});
