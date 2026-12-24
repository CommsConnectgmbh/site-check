import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hatWarenkorb, hatWiderrufsfunktion, findeUmweltbegriffe, pruefeWiderruf, pruefeUmwelt } from '../src/checks/wettbewerb.js';
import { ladeSeite } from '../src/checks/browser.js';
import { normalisiereText } from '../src/text.js';
import { pruefe, punkte } from '../src/pruefen.js';
import { starteServer, testOptionen } from './hilfen.js';

const link = (text, pfad = '/x') => ({ text, sichtbar: text, href: `https://shop.test${pfad}` });
const KORB = link('Warenkorb', '/warenkorb');
const seite = (extra = {}) => ({ links: [], text: '', ...extra });

test('Widerruf: Warenkorb-Link an Text oder Pfad erkannt', () => {
  for (const l of [KORB, link('Zum Warenkorb'), link('Mein Warenkorb (2)'), link('Warenkorb 0 Artikel 0,00 €'), link('Einkaufswagen'), link('Cart'), link('Basket 3'),
    link('', '/cart'), link('', '/de/cart/'), link('', '/checkout/cart/'), link('', '/warenkorb.html'), link('', '/shop/warenkorb?x=1')]) {
    assert.equal(hatWarenkorb([l]), true, JSON.stringify(l));
  }
  for (const l of [link('Shop'), link('Warenkorbabbrecher zurückgewinnen'), link('Cart abandonment software'), link('So füllen Sie Ihren Warenkorb richtig'), link('Go-Kart', '/kart'),
    link('', '/cartoon'), link('', '/blog/2026/12/cart'), link('', '/produkte/warenkorb-software'), { ...KORB, href: 'javascript:void(0)' }, { ...link(''), href: 'kein link/cart' }, { ...link(''), text: 'Warenkorb' }]) {
    assert.equal(hatWarenkorb([l]), false, JSON.stringify(l));
  }
});

test('Widerruf: typische Beschriftungen in Link, Knopf oder Text', () => {
  for (const t of ['Vertrag widerrufen', 'VERTRAG WIDERRUFEN', 'Vertrag hier widerrufen', 'Vertrag jetzt online widerrufen', 'Bestellung widerrufen', 'Kauf widerrufen', 'Widerruf erklären',
    'Widerruf einreichen', 'Online-Widerruf', 'Withdraw from contract here', 'Withdraw from the contract']) {
    assert.equal(hatWiderrufsfunktion({ links: [link(t)] }), true, `Link ${t}`);
    assert.equal(hatWiderrufsfunktion({ knoepfe: [t] }), true, `Knopf ${t}`);
    assert.equal(hatWiderrufsfunktion({ text: `Start\n${t}\nImpressum` }), true, `Text ${t}`);
  }
  for (const t of ['Widerrufsbelehrung', 'Widerruf', 'Widerrufsrecht', 'Muster-Widerrufsformular', 'Sie können Ihre Einwilligung jederzeit widerrufen.', 'Cookie-Einwilligung hier widerrufen',
    'Vertrag kündigen', 'Withdraw consent', 'Unser Vertrag. Einwilligung widerrufen']) {
    assert.equal(hatWiderrufsfunktion({ links: [link(t)], knoepfe: [t], text: t }), false, t);
  }
});

test('Widerruf: Ergebnisse mit festem Wortlaut, nie „ok“ bei gefundener Beschriftung', () => {
  const kurz = (b) => [b.id, b.bereich, b.schwere, b.status, b.titel];
  assert.deepEqual(kurz(pruefeWiderruf(seite({ links: [link('Start')] }))), ['widerruf-funktion', 'recht', 'info', 'ok', 'Kein Warenkorblink auf der Startseite gefunden']);
  // Eine gefundene Beschriftung zählt auch ohne Warenkorb, zum Beispiel in einem Vertragsportal.
  for (const extra of [{ text: 'Vertrag widerrufen' }, { knoepfe: ['Vertrag widerrufen'] }]) {
    assert.equal(pruefeWiderruf(seite(extra)).status, 'nicht_pruefbar', JSON.stringify(extra));
  }
  const fehlt = pruefeWiderruf(seite({ links: [KORB, link('Widerrufsbelehrung')] }));
  assert.deepEqual(kurz(fehlt), ['widerruf-funktion', 'recht', 'info', 'hinweis', 'Warenkorb erkannt, keine Widerrufsfunktion auf der Startseite gefunden']);
  assert.match(fehlt.detail, /kann anders beschriftet sein oder sich in einem zugeklappten Menü, im Kundenkonto oder auf einer anderen Seite befinden/);
  assert.match(fehlt.tipp, /^Wenn Verbraucher .* ein Widerrufsrecht haben,.*§ 356a BGB\.$/);
  const da = pruefeWiderruf(seite({ links: [KORB], text: 'Vertrag widerrufen' }));
  assert.deepEqual(kurz(da), ['widerruf-funktion', 'recht', 'info', 'nicht_pruefbar', 'Mögliche Widerrufsfunktion auf der Startseite gefunden']);
  assert.match(da.detail, /kann nicht feststellen, ob die Funktion funktioniert und für Ihre Verträge gilt/);
});

test('Umwelt: Begriffe gebeugt erkannt, je einmal und in fester Schreibweise', () => {
  for (const [t, erwartet] of [
    ['Unsere umweltfreundlichen Verpackungen', ['umweltfreundlich']], ['KLIMANEUTRALER Versand', ['klimaneutral']], ['Umweltschonendere Reinigung', ['umweltschonend']],
    ['CO₂-neutral geliefert, CO2-neutrale Produktion', ['CO2-neutral']], ['CO2 neutral', ['CO2-neutral']], ['Klimapositives Hosting', ['klimapositiv']], ['biologisch abbaubare Folie', ['biologisch abbaubar']],
    ['Eco-friendly and carbon neutral', ['eco-friendly', 'carbon neutral']], ['umwelt\u00adfreundlich', ['umweltfreundlich']],
    ['klimaneutral, umweltfreundlich, klimaneutral', ['umweltfreundlich', 'klimaneutral']],
    ['Nachhaltiger Erfolg', []], ['Klimaneutralität ist ein Ziel der EU', []], ['Klimaanlage neutral bewertet', []], ['Unklimaneutral', []], ['Umweltrecht und Umweltberatung', []], ['', []],
  ]) assert.deepEqual(findeUmweltbegriffe(t), erwartet, t);
});

test('Umwelt: Ergebnisse mit festem Wortlaut, ohne Text der Seite', () => {
  const ok = pruefeUmwelt(seite({ text: 'Hallo' }));
  assert.deepEqual([ok.id, ok.bereich, ok.schwere, ok.status, ok.titel], ['umwelt-aussage', 'recht', 'info', 'ok', 'Keiner der gesuchten Umweltbegriffe auf der Startseite gefunden']);
  const b = pruefeUmwelt(seite({ text: 'Passwort: geheim klimaneutraler umweltfreundlicher geheim2' }));
  assert.deepEqual([b.status, b.schwere, b.titel], ['hinweis', 'info', 'Hinweis auf eine Umweltaussage auf der Startseite gefunden']);
  assert.equal(b.detail, 'Im Text Ihrer Startseite wurden folgende Begriffe gefunden: „umweltfreundlich“, „klimaneutral“. Der Check kann nicht beurteilen, worauf sich die Aussagen beziehen, ob sie verneint werden oder ob Nachweise vorliegen.');
  assert.match(b.tipp, /Anhang zu § 3 Abs\. 3 UWG, Nr\. 4a bis 4c\.$/);
  // Der volle Text zählt, nicht nur der Anfang.
  assert.equal(pruefeUmwelt(seite({ text: 'Hallo', textVoll: 'Hallo klimaneutral' })).status, 'hinweis');
});

test('Widerruf und Umwelt: Browserfehler und Abfrageseite sind nicht prüfbar', () => {
  for (const s of [{ fehler: 'Zeitüberschreitung' }, seite({ abfrage: 'Cloudflare' }), seite({ titel: 'Just a moment...', text: 'Checking your browser' })]) {
    for (const f of [pruefeWiderruf, pruefeUmwelt]) { const b = f(s); assert.equal(b.status, 'nicht_pruefbar'); assert.ok(b.detail); }
  }
});

test('Widerruf und Umwelt verändern keinen Punktwert', () => {
  const gut = { id: 'y', status: 'ok', schwere: 'info' };
  const np = { id: 'x', status: 'nicht_pruefbar', schwere: 'info' };
  for (const basis of [[], [gut], [np], [gut, np], [gut, gut, np]]) for (const id of ['widerruf-funktion', 'umwelt-aussage']) for (const status of ['ok', 'hinweis', 'nicht_pruefbar']) {
    assert.equal(punkte([...basis, { id, bereich: 'recht', schwere: 'info', status }]), punkte(basis), `${id} ${status}`);
  }
});

test('Widerruf und Umwelt: lange präparierte Texte kosten linearen Aufwand', () => {
  for (const teil of ['vertrag ', 'vertrag a ', 'widerruf ', 'withdraw from ', 'CO2 ', 'umwelt', 'klima', 'biologisch ', 'a', ' ', 'online-']) {
    const text = teil.repeat(500_000 / teil.length);
    const t = performance.now();
    hatWiderrufsfunktion({ links: [], text }); findeUmweltbegriffe(text);
    const ms = performance.now() - t;
    assert.ok(ms < 8000, `${teil}: ${Math.round(ms)} ms`);
  }
});

const kopf = { 'content-type': 'text/html; charset=utf-8' };
async function laufe(html) {
  const server = await starteServer((req, res, { host, pfad }) => {
    if (host === 'shop.test' && pfad === '/') { res.writeHead(200, kopf); return res.end(html); }
    res.writeHead(404, kopf); return res.end('');
  });
  try {
    const { befunde } = await pruefe('https://shop.test/', testOptionen(server));
    return ['widerruf-funktion', 'umwelt-aussage'].map((id) => befunde.filter((b) => b.id === id).map((b) => b.status));
  } finally { await server.schliessen(); }
}

// Alles, was ein Besucher nicht als Beschriftung oder Text der Seite sieht.
const UNSICHTBAR = (w) => {
  const felder = ['password', 'hidden', 'text', 'search'].map((t) => `<input type="${t}" role="button" value="${w}">`).join('') + `<input role="button" value="${w}"><textarea role="button">${w}</textarea><textarea>${w}</textarea>`;
  const versteckt = `<a href="/x">${w}</a><button>${w}</button><div role="button">${w}</div><input type="submit" value="${w}"><select role="button"><option>${w}</option></select><div contenteditable><a href="/y">${w}</a><b role="button">${w}</b></div><div role="textbox"><button>${w}</button></div>`;
  return `${felder}<button>${felder}</button><a href="/z">${felder}<span style="display:none">${w}</span></a><a href="/hilfe"><script type="text/x">${w}</script><span style="display:none">${w}</span></a><button><script type="text/x">${w}</script><style>/* ${w} */</style></button>
    <a href="/s"><style>/* ${w} */</style></a><div style="display:none">${versteckt}</div><div style="visibility:hidden">${versteckt}</div>`;
};

test('Widerruf und Umwelt in pruefe(): im echten Browser', async () => {
  const faelle = [
    ['<a href="/warenkorb"><svg></svg></a><p>Klimaneutraler Versand</p>', [['hinweis'], ['hinweis']]],
    ['<a href="/cart">Cart</a><button>Vertrag widerrufen</button>', [['nicht_pruefbar'], ['ok']]],
    ['<a href="/cart">Cart</a><input type="submit" value="Bestellung widerrufen">', [['nicht_pruefbar'], ['ok']]],
    // li.value ist eine Zahl; ein leerer Eintrag mit Knopf-Rolle darf die Auswertung nicht abbrechen.
    ['<ol><li role="button" value="7"></li></ol><button></button><button>Vertrag widerrufen</button><p>klimaneutral</p>', [['nicht_pruefbar'], ['hinweis']]],
    // Feldinhalte sind keine Beschriftung.
    [['password', 'hidden', 'text'].map((t) => `<input type="${t}" role="button" value="Vertrag widerrufen">`).join('') + '<input role="button" value="Vertrag widerrufen"><a href="/cart">Cart</a>', [['hinweis'], ['ok']]],
    // Unsichtbares und Feldinhalte zählen nicht, auch nicht verschachtelt.
    [UNSICHTBAR('Vertrag widerrufen') + '<a href="/cart">Cart</a>', [['hinweis'], ['ok']]],
    // Der Warenkorb zählt nur mit sichtbarem Linktext oder passendem Pfad, nicht mit einem Auswahlpunkt.
    [UNSICHTBAR('Warenkorb') + '<a href="/hilfe"><select><option>Warenkorb</option></select></a>', [['ok'], ['ok']]],
    // Auswahlpunkte einer Liste sind kein Text der Seite, sichtbarer Text daneben schon.
    ['<a href="/cart">Cart</a><select><option selected>Bitte wählen</option><option>Vertrag widerrufen</option><option>klimaneutral</option></select>', [['hinweis'], ['ok']]],
    ['<a href="/cart">Cart</a><select><option>Vertrag widerrufen</option></select><p>Vertrag widerrufen</p><p>klimaneutral</p>', [['nicht_pruefbar'], ['hinweis']]],
    ['<a href="/x1">Zum <b>Warenkorb</b> (0)<input value="Hilfe"></a>', [['hinweis'], ['ok']]],
    ['<p style="display:none">klimaneutral</p><p>Hallo</p>', [['ok'], ['ok']]],
  ];
  assert.deepEqual(await Promise.all(faelle.map(([html]) => laufe(`<body>${html}</body>`))), faelle.map(([, e]) => e));
});

test('ladeSeite: Beschriftung sichtbarer Knöpfe, ohne Feldinhalte, Verstecktes, Skript und Stil', async () => {
  const server = await starteServer((req, res) => {
    res.writeHead(200, kopf);
    res.end(`<body>${UNSICHTBAR('geheim')}<svg><a href="/svg"><text>Logo</text></a></svg><input type="submit" value="Senden"><INPUT TYPE="BUTTON" VALUE="Los"><button value="geheim">Weiter</button><div role="button">Mehr</div><a href="/k">Kasse<input value="geheim"></a><a href="/m">Menü<span style="display:none">geheim</span></a></body>`);
  });
  try {
    const { abruf, chromePfad } = testOptionen(server);
    const { knoepfe, links, textVoll, fehler } = await ladeSeite(new URL('https://shop.test/'), { abruf, chromePfad });
    assert.equal(fehler, undefined);
    assert.deepEqual(knoepfe, ['Senden', 'Los', 'Weiter', 'Mehr']);
    assert.deepEqual(links.map((l) => l.sichtbar).filter(Boolean), ['Kasse', 'Menü']);
    assert.match(textVoll, /Weiter/);
    assert.doesNotMatch(textVoll, /geheim/);
  } finally { await server.schliessen(); }
});

// Absätze, Umbrüche, Inline-Text, Verstecktes und Felder rund um Auswahllisten.
const UM_LISTEN = (liste) => `<body>Anfang <b>fett</b>er Text ${liste} danach<br>neue Zeile<p>Ab<i>satz</i> <span>mit </span>Wort</p>
  <div>Außen<div>Innen ${liste}</div>Rest</div><table><tr><td>Zelle1</td><td>${liste}Zelle2</td></tr></table><label>Größe ${liste}</label><ul><li>Eins</li><li>Zwei${liste}</li></ul>
  <div style="display:none">weg1${liste}</div><div style="visibility:hidden">weg2 ${liste}<p style="visibility:visible">da</p></div><div style="display:contents">Durch${liste}<p>gereicht</p></div>
  <section>${liste}<script type="text/x">weg3</script><style>.weg4{}</style><textarea>weg5</textarea><input value="weg6"><p style="display:none">weg7</p><p>klima&shy;neutral</p></section>
  <details><summary>Mehr${liste}</summary>weg8<p>weg9 ${liste}</p></details><form>${liste}<button>Los</button></form>Ende</body>`;

test('ladeSeite: Text ohne Auswahllisten ist derselbe wie auf der Seite ohne Listen', async () => {
  const LISTE = '<select><option>Punkt eins</option><optgroup label="G"><option>Punkt zwei</option></optgroup></select>';
  const server = await starteServer((req, res, { pfad }) => { res.writeHead(200, kopf); res.end(UM_LISTEN(pfad === '/mit' ? LISTE : '')); });
  try {
    const { abruf, chromePfad } = testOptionen(server);
    const [mit, ohne] = await Promise.all(['mit', 'ohne'].map((p) => ladeSeite(new URL(`https://shop.test/${p}`), { abruf, chromePfad })));
    const glatt = (t) => normalisiereText(t).split(/\s+/);
    assert.match(mit.textVoll, /Punkt zwei/);
    assert.doesNotMatch(ohne.textVoll, /weg\d/);
    assert.deepEqual(glatt(mit.textOhneAuswahl), glatt(ohne.textVoll));
    assert.equal(ohne.textOhneAuswahl, ohne.textVoll);
  } finally { await server.schliessen(); }
});

test('ladeSeite: Auswerten verändert die fremde Seite nicht und löst keine Anfrage aus', async () => {
  const server = await starteServer((req, res, { pfad }) => {
    res.writeHead(200, kopf);
    res.end(pfad === '/' ? `<style>select[style*="none"] + p { display: none } p.b { display: none } select[style*="none"] + p.b { display: block }</style>
      <select><option>eins</option></select><p>klimaneutral</p><select style="color:RED"><option>zwei</option></select><p class="b">umweltfreundlich</p>
      <script>new MutationObserver(() => { new Image().src = '/geaendert'; }).observe(document.documentElement, { attributes: true, childList: true, subtree: true, characterData: true });</script>` : '');
  });
  try {
    const { abruf, chromePfad } = testOptionen(server);
    const s = await ladeSeite(new URL('https://shop.test/'), { abruf, chromePfad });
    assert.deepEqual(findeUmweltbegriffe(s.textOhneAuswahl), ['klimaneutral']);
    assert.deepEqual(s.anfragen.filter((a) => a.url.includes('geaendert')), []);
  } finally { await server.schliessen(); }
});

test('ladeSeite: Auswahlpunkte in Sonderfällen, Wortgrenzen und Treffer daneben bleiben erhalten', async () => {
  const LISTE = '<select><option>Bitte wählen</option><option>Vertrag widerrufen</option><option>klimaneutral</option></select>';
  const NEBEN_BODY = `<script>const d = document.createElement('div'); d.innerHTML = '${LISTE}'; document.documentElement.append(d);</script>`;
  const NAMEN = ['matches', 'checkVisibility', 'childNodes', 'firstElementChild', 'parentElement', 'innerText', 'textContent', 'querySelector', 'getClientRects', 'style'];
  const faelle = {
    // Von einem Skript tief verschachtelt, der Treffer steht nur in der Liste oder auch daneben.
    tief: [`<p>eco-friendly</p><script>let e = document.body; for (let i = 0; i < 2500; i++) { const d = document.createElement('span'); e.append(d); e = d; } e.innerHTML = '${LISTE}';</script>`, ['eco-friendly'], false],
    // Felder eines Formulars verdecken dessen gleichnamige Eigenschaften.
    formular: [`<form role="button">${NAMEN.map((n) => `<input name="${n}">`).join('')}${LISTE}<p>umweltfreundlich</p></form>`, ['umweltfreundlich'], false],
    trenner: [`<p>klima${LISTE}neutral</p><p>Vertrag ${LISTE} widerrufen</p>`, [], false],
    umbruch: ['<p>klima<br style="display:none">neutral, <span style="display:inline-block">umwelt</span><b>freundlich</b></p><p>Vertrag <i>wider</i>rufen</p><select><option>x</option></select>', ['umweltfreundlich', 'klimaneutral'], true],
    doppelt: [`${LISTE}<p>klimaneutral</p><p>Vertrag widerrufen</p>${LISTE}`, ['klimaneutral'], true],
    versteckt: [`<div style="display:none">${LISTE}</div><div style="visibility:hidden">${LISTE}</div><details>${LISTE}</details><p>klimaneutral</p><p>Vertrag widerrufen</p>`, ['klimaneutral'], true],
    // Ein Skript hängt eine sichtbare Liste neben den body: Sie gehört nicht zu dessen Text und darf dort nichts abziehen.
    nebenBody: [`<p>klimaneutral</p><p>Vertrag widerrufen</p>${NEBEN_BODY}`, ['klimaneutral'], true],
    nurNebenBody: [`<p>Hallo</p>${LISTE}${NEBEN_BODY}`, [], false],
    mehrfach: [LISTE.replace('<select', '<select multiple').replace('<option>klima', '<optgroup label="klimapositiv"><option selected>  klima&shy;'), [], false],
  };
  const server = await starteServer((req, res, { pfad }) => { res.writeHead(200, kopf); res.end(`<!doctype html><body>${faelle[pfad.slice(1)]?.[0] ?? ''}</body>`); });
  try {
    const { abruf, chromePfad } = testOptionen(server);
    const ist = {};
    for (const [name] of Object.entries(faelle)) {
      const s = await ladeSeite(new URL(`https://shop.test/${name}`), { abruf, chromePfad });
      ist[name] = [s.fehler, findeUmweltbegriffe(s.textOhneAuswahl), hatWiderrufsfunktion({ text: s.textOhneAuswahl })];
    }
    assert.deepEqual(ist, Object.fromEntries(Object.entries(faelle).map(([n, [, u, w]]) => [n, [undefined, u, w]])));
  } finally { await server.schliessen(); }
});

test('ladeSeite: gleichlautende Texte und Auswahlpunkte beiderseits der Zeichengrenze', async () => {
  const LISTE = '<select><option>Vertrag widerrufen</option><option>klimaneutral</option></select>';
  const SICHTBAR = '<p>Vertrag widerrufen</p><p>klimaneutral</p>';
  const LANG = `<p>${'wort '.repeat(110_000)}</p>`;
  const faelle = {
    sichtbarVorn: [SICHTBAR + LANG + LISTE, true],
    // Der Text steht sichtbar auf der Seite, wenn auch hinter der Grenze: Der Treffer ist richtig.
    sichtbarHinten: [LISTE + LANG + SICHTBAR, true],
    mehrfach: [LISTE + SICHTBAR + LISTE + LANG + LISTE + SICHTBAR + LISTE, true],
    nurListen: [LISTE + LISTE + LANG + LISTE, false],
    listenVorn: [LISTE + LISTE + LANG, false],
  };
  const server = await starteServer((req, res, { pfad }) => { res.writeHead(200, kopf); res.end(`<!doctype html><body>${faelle[pfad.slice(1)]?.[0] ?? ''}</body>`); });
  try {
    const { abruf, chromePfad } = testOptionen(server);
    const ist = {};
    for (const name of Object.keys(faelle)) {
      const s = await ladeSeite(new URL(`https://shop.test/${name}`), { abruf, chromePfad });
      assert.equal(s.fehler, undefined);
      assert.equal(s.textOhneAuswahl.length, 500_000);
      ist[name] = [pruefeWiderruf({ ...s, links: [KORB] }).status, pruefeUmwelt(s).status];
    }
    assert.deepEqual(ist, Object.fromEntries(Object.entries(faelle).map(([n, [, da]]) => [n, da ? ['nicht_pruefbar', 'hinweis'] : ['hinweis', 'ok']])));
  } finally { await server.schliessen(); }
});

test('Widerruf und Umwelt: Text ohne Auswahllisten vor Volltext vor gekürztem Text', () => {
  const t = 'Vertrag widerrufen, klimaneutral';
  const status = (extra) => [pruefeWiderruf, pruefeUmwelt].map((f) => f(seite({ links: [KORB], ...extra })).status);
  assert.deepEqual(status({ text: 'Hallo', textVoll: t }), ['nicht_pruefbar', 'hinweis']);
  assert.deepEqual(status({ text: t }), ['nicht_pruefbar', 'hinweis']);
  assert.deepEqual(status({ text: t, textVoll: t, textOhneAuswahl: '' }), ['hinweis', 'ok']);
});

test('pruefe() ohne Prüf-Browser: Impressum und Datenschutz auch bei „>“ in der Adresse gefunden', async () => {
  const server = await starteServer((req, res, { pfad }) => {
    res.writeHead(200, kopf);
    res.end(pfad === '/' ? `İİİİ<a href="/impressum?x=a>b">Impressum</a><a href='/datenschutz?x=a>b'>Datenschutz</a><a href="/offen">` : '');
  });
  try {
    const { befunde } = await pruefe('https://shop.test/', testOptionen(server, { chromePfad: '/nicht-vorhanden' }));
    assert.deepEqual(['impressum-link', 'datenschutz-link'].map((id) => befunde.find((b) => b.id === id)?.status), ['ok', 'ok']);
  } finally { await server.schliessen(); }
});

test('Widerruf und Umwelt in pruefe(): Bot-Schutz ergibt nicht prüfbar', async () => {
  const e = await pruefe('https://shop.test/', testOptionen({
    abruf: async (href) => ({ ok: true, url: String(href), status: 403, headers: new Headers({ 'x-vercel-mitigated': 'challenge' }), text: '<a href="/cart">', kette: [] }),
  }));
  assert.deepEqual(e.befunde.filter((b) => ['widerruf-funktion', 'umwelt-aussage'].includes(b.id)).map((b) => b.status), ['nicht_pruefbar', 'nicht_pruefbar']);
});
