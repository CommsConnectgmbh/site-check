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
  for (const g of ['legal basis', 'lawful basis', 'legal bases', 'Article 6 GDPR', 'Art. 6 GDPR', 'Article 6(1)(f) GDPR', 'GDPR Article 6']) {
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

test('Datenschutz englisch: Article 6 mit Absatzklammer und ohne Datenschutzbezug zählt nicht', () => {
  const t = 'Data controller. Right of access. Supervisory authority. ';
  for (const s of [
    'Article 6(1) of our Terms covers delivery.',
    'Article 6(1)(f).',
    'Art. 6(1) of our Terms covers delivery.',
    'Article 6(1). GDPR applies to this site.',
    'GDPR applies to this site. Article 6(1) of our Terms covers delivery.',
    'Article 6(1) ' + 'covers delivery and payment under our terms '.repeat(2) + 'GDPR.',
  ]) {
    assert.equal(fehlend(t + s), 'Rechtsgrundlagen', s);
  }
});

test('Datenschutz englisch: Article 6 zählt mit Datenschutzbezug im selben Satz', () => {
  const t = 'Data controller. Right of access. Supervisory authority. ';
  for (const gesetz of ['GDPR', 'General Data Protection Regulation', 'DSGVO', 'Datenschutz-Grundverordnung']) {
    for (const s of [`Article 6(1)(f) of the ${gesetz}.`, `Under the ${gesetz}, Article 6 applies.`]) {
      assert.equal(fehlend(t + s), '', s);
    }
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

test('Datenschutz deutsch: vollständige Kernangaben bleiben gegenüber c8872f6 vollständig', () => {
  // Erwartete Befunde aus pruefeDatenschutzText in c8872f6.
  const historisch = [
    ['Verantwortlicher: X. Sie haben ein Recht auf Auskunft. Sie können sich bei der Aufsichtsbehörde beschweren. Die Verarbeitung erfolgt nach Art. 6 der Datenschutz-Grundverordnung.', 'ok'],
    ['Die verantwortliche Stelle ist X. Sie können die Berichtigung Ihrer Daten verlangen. Ihnen steht ein Beschwerderecht zu. Wir verarbeiten Ihre Daten nach Art. 6 Abs. 1 lit. f.', 'ok'],
    ['Verantwortliche: X. Sie haben ein Recht auf Löschung. Beschwerden nimmt die zuständige Aufsichtsbehörde entgegen. Maßgeblich ist Art. 6 DSGVO.', 'ok'],
    ['Verantwortliche Stelle: X. Sie haben ein Recht auf Widerspruch. Es besteht ein Beschwerderecht. Die Verarbeitung erfolgt nach Art. 6.', 'ok'],
    ['Data controller: X. Ihre Rechte ergeben sich aus Art. 15. Beschwerden richten Sie an die supervisory authority. Wir verarbeiten Ihre Daten nach Art.6.', 'ok'],
  ];
  assert.deepEqual(historisch.map(([t]) => angaben(t).status), historisch.map(([, status]) => status));
});

test('Datenschutz deutsch: Artikel 6 zählt ausgeschrieben als Rechtsgrundlage', () => {
  const t = 'Verantwortlicher: X. Auskunft. Aufsichtsbehörde. Die Verarbeitung erfolgt nach ';
  for (const fundstelle of ['Artikel 6.', 'Artikel 6 der Datenschutz-Grundverordnung.']) {
    assert.equal(fehlend(t + fundstelle), '', fundstelle);
  }
});

const DEUTSCH_OHNE_RECHTSGRUNDLAGE = 'Verantwortlicher: X. Sie haben ein Recht auf Auskunft. Beschwerden nimmt die Aufsichtsbehörde entgegen. ';

for (const fundstelle of [
  'Es gilt Artikel 6 unserer AGB.',
  'Artikel 6 der Allgemeinen Geschäftsbedingungen',
  'Artikel 6 unserer Nutzungsbedingungen',
  'Artikel 6 des Vertrags',
  'Art. 6 unserer AGB',
  'Art. 6 der Nutzungsbedingungen',
  'Art. 6 Abs. 1 der Lizenzbedingungen',
  'Artikel 6 Absatz 1 Buchstabe b der Satzung',
  'Art. 6 of our Terms',
  'Zur DSGVO siehe Art. 6 unserer AGB.',
  'Artikel 6 dieses Vertrags',
  'Art. 6 unseres Vertrags',
  'Art. 6.2 der AGB',
  'Artikel 6.2 unserer AGB',
  'Art. 6 Ziffer 2 unserer AGB',
  'Art. 6 Abs. 1 S. 1 der AGB',
  'Art. 6 der Allgemeinen Nutzungsbedingungen',
  'Art. 6 der jeweils geltenden AGB',
]) {
  test(`Explicit contractual citation does not supply a legal basis: ${fundstelle}`, () => {
    const befund = angaben(DEUTSCH_OHNE_RECHTSGRUNDLAGE + fundstelle);
    assert.equal(befund.status, 'hinweis');
    assert.equal(befund.detail, 'Nicht gefunden: Rechtsgrundlagen.');
  });
}

for (const fundstelle of [
  'Art. 6 der Datenschutz-Grundverordnung',
  'Art. 6 Abs. 1 lit. f DSGVO',
  'Artikel 6 Absatz 1 Buchstabe b',
  'Artikel 6 DSGVO',
  'gemäß Artikel 6 Abs. 1 lit. b DSGVO zur Erfüllung des Vertrags',
  'Artikel 6 Abs. 1 lit. f der Datenschutz-Grundverordnung, siehe auch unsere AGB',
  'Artikel 6 unserer AGB regelt die Lieferung. Die Verarbeitung erfolgt nach Art. 6 Abs. 1 lit. a DSGVO.',
  'Artikel 6. Unsere AGB sind separat abrufbar.',
  'Rechtsgrundlage',
]) {
  test(`Legal basis remains detectable: ${fundstelle}`, () => {
    assert.equal(angaben(DEUTSCH_OHNE_RECHTSGRUNDLAGE + fundstelle).status, 'ok');
  });
}

const ENGLISH_WITHOUT_LEGAL_BASIS = 'Data controller. Right of access. Supervisory authority. ';

for (const citation of [
  'Article 6(1) of our Terms',
  'In line with the GDPR, Article 6 of our Terms applies.',
  'Article 6 of our Terms applies under the GDPR.',
  'Under GDPR Article 6(1) of our Terms and Conditions governs payments.',
  'Article 6 of the Terms of Service applies under GDPR.',
  'GDPR requires Article 6 of our Terms of Use to apply.',
  'Art. 6 of our Terms applies under GDPR.',
  'Under GDPR, Article 6.2 of this Agreement governs payments.',
  'Under GDPR, Article 6 of the Contract governs payments.',
  'Under GDPR, Art. 6 of this Agreement governs payments.',
  'Under GDPR, Article 6 of these Terms governs payments.',
  'Under GDPR, Article 6 of your Terms governs payments.',
  'Under GDPR, Article 6 para. 2 of our Terms governs payments.',
  'Under GDPR, Article 6 para 2 of our Terms governs payments.',
  'Under GDPR, Article 6, paragraph 2, of our Terms governs payments.',
  'Under GDPR, Article 6 sentence 2 of our Terms governs payments.',
  'Under GDPR, Article 6 of the Service Agreement governs payments.',
  'Under GDPR, Article 6 of our User Agreement governs payments.',
  'Under GDPR, Article 6 of the Master Services Agreement governs payments.',
  'Under GDPR, Article 6 of our General Terms and Conditions governs payments.',
  'Under GDPR, Article 6 of our Customer Terms governs payments.',
  'Under GDPR, Article 6 of our T&Cs governs payments.',
  'Under GDPR, Article 6 of the EULA governs payments.',
  'Nach der DSGVO gilt Artikel 6 unserer AGB.',
  'Artikel 6 unserer AGB gilt neben der DSGVO.',
]) {
  test(`Contractual citation alone leaves the legal basis missing: ${citation}`, () => {
    const finding = angaben(ENGLISH_WITHOUT_LEGAL_BASIS + citation);
    assert.equal(finding.detail, 'Nicht gefunden: Rechtsgrundlagen.');
    assert.equal(finding.status, 'hinweis');
  });
}

for (const citation of [
  'Article 6(1)(f) GDPR',
  'Article 6 of the GDPR',
  'Article 6 of the General Data Protection Regulation',
  'Article 6(1)(b) of the General Data Protection Regulation',
  'Article 6(1)(b) GDPR (performance of a contract)',
  'on the basis of Article 6(1)(b) of the GDPR, as described in our Terms',
  'Article 6 of our Terms governs delivery. We process data under Article 6(1)(a) GDPR.',
  'Article 6 of our Terms governs payments, while Article 6(1)(a) GDPR governs processing.',
  'Article 6(1)(b) GDPR is mentioned in Article 6 of our Terms.',
]) {
  test(`GDPR citation supplies the legal basis: ${citation}`, () => {
    assert.equal(angaben(ENGLISH_WITHOUT_LEGAL_BASIS + citation).status, 'ok');
  });
}
