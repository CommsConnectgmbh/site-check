import test from 'node:test';
import assert from 'node:assert/strict';
import { pruefeDatenschutzText } from '../src/checks/recht.js';

const angaben = (t) => pruefeDatenschutzText(t).find((x) => x.id === 'datenschutz-angaben');
const fehlend = (t) => (angaben(t).detail.match(/Nicht gefunden: (.*)\.$/) || [, ''])[1];

const ENGLISCH_VOLL = `Privacy Policy
The data controller responsible for this website is Example Ltd.
Legal basis: we process data on the basis of Art. 6(1)(f) GDPR. Our lawful basis is legitimate interest.
Your rights: you have the right of access, rectification and erasure of your personal data.
You may lodge a complaint with a supervisory authority.`;

test('Datenschutz englisch: übliche englische Kernangaben werden erkannt', () => {
  assert.equal(angaben(ENGLISCH_VOLL).status, 'ok');
});

test('Datenschutz englisch: einzelne Formulierungen zählen je Angabe', () => {
  const basis = 'The controller is Example Ltd. ';
  const ok = (extra) => assert.equal(fehlend(basis + extra), '', extra);
  const vollRest = 'Legal basis: consent. Right of access. Supervisory authority. ';
  assert.equal(angaben(basis + vollRest).status, 'ok');
  for (const r of ['right of access', 'right to erasure', 'right to rectification', 'right to object', 'data subject rights', 'Your rights']) {
    assert.equal(angaben(`${basis}Lawful basis: contract. Supervisory authority. ${r}.`).status, 'ok', r);
  }
  for (const g of ['legal basis', 'lawful basis', 'legal bases', 'Article 6 GDPR', 'Art. 6 GDPR']) {
    assert.equal(angaben(`${basis}Right of access. Supervisory authority. ${g}.`).status, 'ok', g);
  }
  for (const s of ['lodge a complaint', 'right to complain', 'supervisory authority', 'file a complaint with the data protection authority']) {
    assert.equal(angaben(`${basis}Right of access. Legal basis. ${s}.`).status, 'ok', s);
  }
  ok('Legal basis. Right of access. Supervisory authority.');
});

test('Datenschutz englisch: fehlende Angaben werden weiter gemeldet', () => {
  const t = 'Privacy Policy. We collect some data when you visit this website. Contact us at any time. All rights reserved.';
  const a = angaben(t);
  assert.equal(a.status, 'hinweis');
  assert.equal(fehlend(t), 'Verantwortlicher, Betroffenenrechte, Beschwerderecht bei der Aufsichtsbehörde, Rechtsgrundlagen');
});

test('Datenschutz englisch: "All rights reserved" ist kein Betroffenenrecht', () => {
  const t = 'The controller is Example Ltd. Legal basis: consent. Supervisory authority. Copyright 2026. All rights reserved. Rights and obligations of the parties.';
  assert.equal(fehlend(t), 'Betroffenenrechte');
});

test('Datenschutz englisch: nur eine Angabe vorhanden meldet die übrigen', () => {
  assert.equal(fehlend('Our data controller is Example Ltd. We value your privacy.'), 'Betroffenenrechte, Beschwerderecht bei der Aufsichtsbehörde, Rechtsgrundlagen');
  assert.equal(fehlend('Your rights matter. The controller is X.'), 'Beschwerderecht bei der Aufsichtsbehörde, Rechtsgrundlagen');
});

test('Datenschutz deutsch: fehlende Angaben werden weiter gemeldet', () => {
  const t = 'Datenschutz. Wir erheben beim Besuch Daten. Alle Rechte vorbehalten.';
  assert.equal(fehlend(t), 'Verantwortlicher, Betroffenenrechte, Beschwerderecht bei der Aufsichtsbehörde, Rechtsgrundlagen');
  assert.equal(angaben('Verantwortlicher: X. Auskunft, Löschung. Aufsichtsbehörde. Rechtsgrundlage Art. 6 DSGVO.').status, 'ok');
});
