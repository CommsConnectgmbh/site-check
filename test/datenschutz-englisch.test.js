import test from 'node:test';
import assert from 'node:assert/strict';
import { pruefeDatenschutzText } from '../src/checks/recht.js';

const angaben = (t) => pruefeDatenschutzText(t).find((x) => x.id === 'datenschutz-angaben');
const fehlend = (t) => {
  const { status, detail } = angaben(t);
  if (status === 'ok') return '';
  assert.equal(status, 'hinweis');
  const muster = /^Nicht gefunden: (.+)\.$/;
  assert.match(detail, muster);
  return detail.match(muster)[1];
};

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
  const vollRest = 'Legal basis: consent. Right of access. Supervisory authority. ';
  assert.equal(angaben(basis + vollRest).status, 'ok');
  for (const r of ['right of access', 'right to erasure', 'right to rectification', 'right to object', 'data subject rights', 'rights under GDPR', 'rights under the GDPR', 'your data protection rights', 'your privacy rights']) {
    assert.equal(angaben(`${basis}Lawful basis: contract. Supervisory authority. ${r}.`).status, 'ok', r);
  }
  for (const g of ['legal basis', 'lawful basis', 'legal bases', 'Article 6 GDPR', 'Art. 6 GDPR', 'Article 6(1)(f)', 'GDPR Article 6']) {
    assert.equal(angaben(`${basis}Right of access. Supervisory authority. ${g}.`).status, 'ok', g);
  }
  for (const s of ['supervisory authority', 'file a complaint with the data protection authority']) {
    assert.equal(angaben(`${basis}Right of access. Legal basis. ${s}.`).status, 'ok', s);
  }
});

test('Datenschutz englisch: „Rights of erasure“ zählt als Betroffenenrecht', () => {
  assert.equal(fehlend('Data controller. Legal basis. Supervisory authority. Rights of erasure.'), '');
});

test('Datenschutz englisch: Kundenrechte zählen nicht als Betroffenenrechte', () => {
  const t = 'Data controller. Legal basis. Supervisory authority. Learn about your rights as a customer.';
  assert.equal(fehlend(t), 'Betroffenenrechte');
});

test('Datenschutz englisch: Beschwerde beim Support zählt nicht als Beschwerderecht', () => {
  const t = 'Data controller. Legal basis. Right of access. ';
  for (const s of ['File a complaint with our support team.', 'Lodge a complaint.', 'Right to complain.']) {
    assert.equal(fehlend(t + s), 'Beschwerderecht bei der Aufsichtsbehörde', s);
  }
});

test('Datenschutz englisch: Artikel 6 der AGB zählt nicht als Rechtsgrundlage', () => {
  const t = 'Data controller. Right of access. Supervisory authority. ';
  for (const s of ['Article 6 of our Terms covers delivery.', 'Art. 6 of our Terms covers delivery.']) {
    assert.equal(fehlend(t + s), 'Rechtsgrundlagen', s);
  }
});

test('Datenschutz englisch: eine Datenkopie anfordern und Korrektur oder Löschung verlangen zählt', () => {
  const t = 'Data controller. Legal basis. Supervisory authority. ';
  for (const formulierung of ['request a copy of your personal data', 'request a copy of the personal data we hold', 'ask for a copy of your personal data']) {
    assert.equal(fehlend(t + `You can ${formulierung} and ask us to correct or delete it.`), '', formulierung);
  }
});

test('Datenschutz englisch: Beschwerde beim Information Commissioner zählt', () => {
  const t = "Data controller. Legal basis. Right of access. You can make a complaint to the Information Commissioner's Office (ICO).";
  assert.equal(fehlend(t), '');
});

test('Datenschutz englisch: Beschwerden zum ICO mit Plural oder Einschub zählen', () => {
  const t = 'Data controller. Legal basis. Right of access. ';
  for (const s of ['You can send complaints to the ICO.', 'You can lodge a complaint about our processing with the ICO.']) {
    assert.equal(fehlend(t + s), '', s);
  }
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
  assert.equal(fehlend('Your rights matter. The controller is X.'), 'Betroffenenrechte, Beschwerderecht bei der Aufsichtsbehörde, Rechtsgrundlagen');
});

test('Datenschutz deutsch: fehlende Angaben werden weiter gemeldet', () => {
  const t = 'Datenschutz. Wir erheben beim Besuch Daten. Alle Rechte vorbehalten.';
  assert.equal(fehlend(t), 'Verantwortlicher, Betroffenenrechte, Beschwerderecht bei der Aufsichtsbehörde, Rechtsgrundlagen');
  assert.equal(angaben('Verantwortlicher: X. Auskunft, Löschung. Aufsichtsbehörde. Rechtsgrundlage Art. 6 DSGVO.').status, 'ok');
});

test('Datenschutz deutsch: Art. 6 Abs. 1 lit. b DSGVO zählt als Rechtsgrundlage', () => {
  const t = 'Verantwortlicher: X. Auskunft. Aufsichtsbehörde. Die Verarbeitung erfolgt nach Art. 6 Abs. 1 lit. b DSGVO.';
  assert.equal(fehlend(t), '');
});
