import { befundZeilen } from '../src/befund.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { erkenneChatDienste, findeKiAngabe, pruefeKiChat } from '../src/checks/ki-chat.js';
import { attribute, erkenneWordPress } from '../src/checks/wordpress.js';
import { pruefe, punkte } from '../src/pruefen.js';
import { starteServer, testOptionen } from './hilfen.js';

const skript = (src) => `<script async src="${src}"></script>`;
const anfrage = (url, typ = 'script') => ({ url, typ, host: new URL(url).hostname });
const seite = (extra = {}) => ({ html: '', text: '', anfragen: [], skripte: [], ...extra });
const INTERCOM = 'https://widget.intercom.io/widget/abc123';

// Adressen aus den offiziellen Einbau-Anleitungen (Fundstellen in src/checks/ki-chat.js).
const OFFIZIELL = [
  ['Intercom', INTERCOM],
  ['Crisp', 'https://client.crisp.chat/l.js'],
  ['Tidio', 'https://code.tidio.co/oeffentlicherschluessel.js'],
  ['Zendesk', 'https://static.zdassets.com/ekr/snippet.js?key=1234567890'],
  ['HubSpot-Chat', 'https://js.usemessages.com/conversations-embed.js'],
  ['HubSpot-Chat', 'https://js-eu1.usemessages.com/conversations-embed.js'],
  ['Userlike (Lime Connect)', 'https://userlike-cdn-widgets.s3-eu-west-1.amazonaws.com/76d9.js'],
  ['Userlike (Lime Connect)', 'https://userlike-cdn-widgets.userlike.com/76d9.js'],
  ['Drift', 'https://js.driftt.com/include/1700000000000/abc.js'],
  ['LiveChat', 'https://cdn.livechatinc.com/tracking.js'],
  ['Tawk.to', 'https://embed.tawk.to/5f0000000000/default'],
  ['Botpress', 'https://cdn.botpress.cloud/webchat/v3.6/inject.js'],
  ['Voiceflow', 'https://cdn.voiceflow.com/widget-next/bundle.mjs'],
  ['Chatbase', 'https://www.chatbase.co/embed.min.js'],
  ['Chatbase', 'https://www.chatbase.com/embed.min.js'],
  ['Dialogflow Messenger', 'https://www.gstatic.com/dialogflow-console/fast/messenger/bootstrap.js?v=1'],
  ['Dialogflow Messenger', 'https://www.gstatic.com/dialogflow-console/fast/df-messenger/prod/v1/df-messenger.js'],
  ['Landbot', 'https://cdn.landbot.io/landbot-3/landbot-3.0.0.mjs'],
];

test('KI-Chat: jeder Dienst wird an Anfrage, Skript-Adresse und HTML erkannt', () => {
  for (const [name, url] of OFFIZIELL) {
    assert.deepEqual(erkenneChatDienste(seite({ anfragen: [anfrage(url)] })), [name], `Anfrage ${url}`);
    assert.deepEqual(erkenneChatDienste(seite({ skripte: [url] })), [name], `Skript ${url}`);
    assert.deepEqual(erkenneChatDienste(seite({ html: skript(url) })), [name], `HTML ${url}`);
  }
});

test('KI-Chat: Einbau-Schnipsel, noch nicht freigegebene Skripte und Chat-Rahmen im HTML', () => {
  const faelle = [
    ['Tawk.to', `<!--Start of Tawk.to Script-->${skript('https://embed.tawk.to/1/2')}<!--End-->`],
    ['Landbot', `<script type="module" src="https://cdn.landbot.io/landbot-3/landbot-3.0.0.mjs"></script>`],
    ['LiveChat', `<script type="text/plain" data-src="//cdn.livechatinc.com/tracking.js"></script>`],
    ['Chatbase', `<iframe src="https://www.chatbase.co/chatbot-iframe/abc?a=1&amp;b=2"></iframe>`],
  ];
  for (const [name, html] of faelle) assert.deepEqual(erkenneChatDienste(seite({ html })), [name], html);
  const zwei = seite({ html: skript(INTERCOM), anfragen: [anfrage(INTERCOM), anfrage('https://client.crisp.chat/l.js')] });
  assert.deepEqual(erkenneChatDienste(zwei), ['Intercom', 'Crisp']);
});

test('KI-Chat: Tracking, Links, Texte, Kommentare und ähnliche Hosts sind kein Chat', () => {
  const adressen = [
    'https://js.hs-scripts.com/123.js', 'https://js.hs-analytics.net/analytics/1/123.js', 'https://js.hsforms.net/forms/v2.js',
    'https://track.hubspot.com/__ptq.gif', 'https://js.usemessages.com/anderes.js',
    'https://widget.intercom.io.boese.test/widget/abc', 'https://meinwidget-intercom.io/widget/abc',
    'https://boese.test/?u=https://widget.intercom.io/widget/abc', 'https://static.zdassets.com/hc/assets/bild.js',
    'https://www.gstatic.com/recaptcha/releases/x.js', 'https://www.chatbase.co/blog', 'https://landbot.io/',
  ];
  assert.deepEqual(erkenneChatDienste(seite({ anfragen: adressen.map((u) => anfrage(u)), html: adressen.map(skript).join('') })), []);
  for (const html of [
    `<a href="${INTERCOM}">Intercom</a>`,
    `<pre>&lt;script src="${INTERCOM}"&gt;&lt;/script&gt;</pre>`,
    `<!-- ${skript(INTERCOM)} -->`,
    `<script type="application/ld+json">{"url":"${INTERCOM}"}</script>`,
    `<script type="application/json">{"text":"${INTERCOM}"}</script>`,
    // Skripttext zählt nie: Ob er etwas einbindet, zeigt erst die beobachtete Anfrage.
    ...[`// s.src = '${INTERCOM}';`, `/* s.src = '${INTERCOM}'; */`, `var frueher = '${INTERCOM}';`, `var c = { src: '${INTERCOM}' };`,
      `var beispiel = "s.src = '${INTERCOM}'";`, `var b = 's.setAttribute("src", "${INTERCOM}")';`, `var b = \`import("${INTERCOM}")\`;`,
      `s.src = '${INTERCOM}';`].map((js) => `<script>${js}</script>`),
  ]) assert.deepEqual(erkenneChatDienste(seite({ html })), [], html);
});

test('KI-Chat: Hinweise auf KI im Chat (de/en)', () => {
  for (const t of [
    'Sie schreiben mit einem KI-System, dessen Antworten Fehler enthalten können, daher prüfen Sie diese bitte.',
    'You’re chatting with an AI system, so please check its answers for errors.',
    'Sie chatten mit einer KI.', 'SIE CHATTEN MIT EINER KI', 'Du chattest hier mit unserem KI-Assistenten.',
    'Bitte beachten Sie, dass Sie mit einer künstlichen Intelligenz kommunizieren.',
    'Sie chatten nicht mit einem Menschen, sondern mit einer KI.',
    'Im Chat antwortet Ihnen eine KI.', 'Unser Chat ist KI-gestützt.', 'Dieser Chat wird von einer KI beantwortet.',
    'Die Antworten im Chat werden von einer KI erzeugt.', 'Unser KI-Assistent beantwortet Ihre Fragen.',
    'Ich bin ein KI-Assistent.', 'Fragen Sie unseren KI-Assistenten.',
    'You are talking to an AI assistant.', 'This chat is powered by AI.', 'Our chatbot uses artificial intelligence.',
    'Chat with our AI assistant', "I'm an AI assistant.", 'Responses are generated by AI.',
    'You are not chatting with a human but with an AI.',
    'Sie sprechen mit Mila, unserer KI-Assistentin.', 'Im Chat unterstützt Sie ein KI-Assistent.',
    'Unsere KI beantwortet Ihre Fragen im Chat.', 'Dies ist ein KI-Chatbot.', 'This is an AI chatbot.',
  ]) assert.equal(findeKiAngabe(`Start\n${t}\nKontakt`), t.replace(/’/g, "'"), t);
});

test('KI-Chat: Werbung mit KI und Text ohne Aussage über den Chat ergeben keine Stelle', () => {
  for (const t of [
    '', 'KI', 'KI-Beratung', 'Wir bieten KI-Beratung für den Mittelstand.', 'Chat\nKI-Beratung', 'Chat starten. KI für Ihr Unternehmen.',
    'Schreiben Sie mit KI bessere Texte.', 'So schreiben Sie mit einer KI bessere Texte.',
    'Sprechen Sie mit unseren KI-Experten.', 'Sprechen Sie mit einer KI-Agentur.', 'Sie sprechen mit einem KI Berater.',
    'Sprechen Sie mit uns über KI.', 'Wir entwickeln KI-Chatbots für Ihr Unternehmen.',
    'Unser Chat ist ohne KI.', 'In unserem Chat antwortet keine KI.', 'Brauchen Sie KI?',
    'Sie schreiben uns bei Fragen zu Bestellungen, Retouren usw. Mit einer KI arbeiten wir nur intern.',
    'Unser Chat ist für Fragen zur KI-Beratung da.',
    'Talk to our AI experts.', 'You are talking to an AI consultant.', 'AI consulting', 'We build AI chatbots for companies.',
    'This chat is not powered by AI.', 'Our chat works without AI.',
    'Unser Mais-Assistent hilft.', 'Kiel: Sie chatten mit einer Kieler Beraterin.',
  ]) assert.equal(findeKiAngabe(t), null, t);
});

test('KI-Chat: ungenutzte Vorlagen und noscript zählen nicht, zurückgehaltene Skripte daneben schon', () => {
  const s = skript(INTERCOM);
  for (const html of [
    `<template>${s}</template>`, `<TEMPLATE id="a">${s}</TEMPLATE>`,
    `<template><template></template>${s}</template>`,
    `<template><script>var x = "</template>";</script>${s}</template>`,
    `<template><iframe src="https://www.chatbase.co/chatbot-iframe/abc"></iframe></template>`,
    `<noscript>${s}</noscript>`, `<noscript><iframe src="https://www.chatbase.co/chatbot-iframe/abc"></iframe></noscript>`,
    `<style>/* ${s} */</style>`,
  ]) assert.deepEqual(erkenneChatDienste(seite({ html })), [], html);
  for (const html of [
    `<template><p>x</p></template>${s}`, `<noscript>x</noscript>${s}`, `<style>a{content:"<!--"}</style>${s}`,
    `<iframe srcdoc="${'x'.repeat(9000)}<template>"></iframe>${s}`,
    `<template></template><script type="text/plain" data-src="${INTERCOM}"></script>`,
  ]) assert.deepEqual(erkenneChatDienste(seite({ html })), ['Intercom'], html.slice(0, 80));
});

test('KI-Chat: nur Skript- und Rahmen-Anfragen zählen', () => {
  for (const typ of ['image', 'stylesheet', 'font', 'media', 'fetch', 'xhr', 'other']) {
    assert.deepEqual(erkenneChatDienste(seite({ anfragen: [anfrage(INTERCOM, typ)] })), [], typ);
  }
  assert.deepEqual(erkenneChatDienste(seite({ anfragen: [anfrage('https://www.chatbase.co/chatbot-iframe/abc', 'document')] })), ['Chatbase']);
});

test('KI-Chat: Der Check urteilt nicht über Fragen, Verneinungen, Zitate und Demos, sondern zeigt die Stelle', () => {
  const demo = "Our users' notice: ‘Hi!\nYou’re chatting with an AI.\nPlease wait.’ is outdated.";
  for (const [text, stelle = text] of [
    ['Sie chatten mit einer KI – möchten Sie fortfahren?'], ['Sie chatten mit einer KI? Nein, hier antwortet ein Mensch.'],
    ['Sie chatten nicht mit einer KI, sondern mit unserem Team.'], ['Unser Chat nutzt KI nicht ausschließlich lokal, sondern überhaupt nicht.'],
    ['Der Hinweis „Willkommen! Sie chatten mit einer KI. Antworten können Fehler enthalten.“ gilt hier nicht.'],
    ['Sie chatten mit einer KI, z. B. in der Produktdemo, aber nie im Kundendienst.'],
    ['Our chat uses AI (for shipping, returns, etc.) in the demo only.'], ['You are not talking to a human but an AI assistant.'],
    [demo, "You're chatting with an AI."],
  ]) {
    assert.equal(findeKiAngabe(text), stelle, text);
    const b = pruefeKiChat({ ...seite({ skripte: [INTERCOM] }), text });
    assert.equal(b.status, 'nicht_pruefbar', text);
    assert.ok(b.detail.includes(`„${stelle}“`) && b.detail.includes('kann den Zusammenhang nicht beurteilen'), b.detail);
  }
});

test('KI-Chat: Die gezeigte Stelle enthält immer die ganze Fundstelle, auch ohne Leerzeichen drumherum', () => {
  const kern = 'Sie chatten mit einer KI';
  const weit = `Sie chatten hier ${'gern '.repeat(14)}mit einer virtuellen digitalen künstlichen Intelligenz`;
  const lang = '.,'.repeat(1000);
  for (const [text, treffer] of [
    [`${'Menü '.repeat(500)}${kern} ${'Fuß '.repeat(500)}`, kern], [`${lang}${kern}${lang}`, kern], [`${kern}.${'a'.repeat(5000)}`, kern],
    [`${kern}.${'a,'.repeat(3000)}`, kern], [`${'a,'.repeat(3000)}${kern}`, kern], [`x ${lang}${kern}${lang} x`, kern], [`${lang}${weit}${lang}`, weit],
  ]) {
    const stelle = findeKiAngabe(text);
    assert.ok(stelle.includes(treffer), stelle);
    assert.ok(stelle.length <= treffer.length + 310, String(stelle.length));
  }
  assert.match(findeKiAngabe(`${'Menü '.repeat(500)}${kern} ${'Fuß '.repeat(500)}`), /^… (Menü )+Sie chatten mit einer KI (Fuß )+…$/);
});

test('KI-Chat: Zugangsdaten und Adressparameter neben oder in der Stelle erscheinen in keinem Bericht', () => {
  // Synthetisch und zusammengesetzt, damit der Secret-Scanner nicht anschlägt.
  const zufall = 'Q7w'.repeat(14);
  const geheim = [
    ['sk', 'live', zufall].join('_'), ['AK', 'IA', 'ABCDEFGH', '12345678'].join(''), ['gh', 'p_', zufall].join(''), ['xo', 'xb-', zufall].join(''),
    ['ey', `J${zufall}`, '.ey', `J${zufall}`, '.', zufall].join(''), 'QwErTzUiOpAsDfGhJkLyXcVb', '0a1b2c3d4e5f60718293a4b5c6d7e8f9',
  ];
  const teile = [
    ...geheim.map((g) => [g, g.slice(0, 12)]),
    ['https://nutzer:gehezwerg@a.test/pfad?token=kurz1#x', 'kurz1', 'gehezwerg'], ['www.a.test/?sid=kurz2', 'kurz2'], ['a.test/x?key=kurz3&b=kurz4', 'kurz3', 'kurz4'],
    ['Passwort: kurz5', 'kurz5'], ['password = "kurz6"', 'kurz6'], ['API-Key: kurz7', 'kurz7'], ['Token=kurz8', 'kurz8'], ['Zugangscode lautet kurz9', 'kurz9'],
  ];
  for (const [teil, ...verboten] of teile) {
    for (const text of [
      `Sie chatten mit einer KI. ${teil}`, `${teil} Sie chatten mit einer KI.`, `Sie chatten hier ${teil} mit einer KI.`,
      `${'Menü '.repeat(300)}${teil} Sie chatten mit einer KI ${teil} ${'Fuß '.repeat(300)}`,
    ]) {
      const b = pruefeKiChat({ ...seite({ skripte: [INTERCOM] }), text });
      const ausgabe = JSON.stringify(b) + befundZeilen(b).join('\n');
      for (const v of verboten) assert.ok(!ausgabe.includes(v), `${v} in ${b.detail}`);
    }
    assert.match(findeKiAngabe(`Sie chatten mit einer KI. ${teil}`), /^Sie chatten mit einer KI\. .*\[gekürzt\]/);
  }
  // Normaler Text bleibt unverändert.
  for (const t of ['Sie chatten mit einer KI. Montag/Dienstag 08:00-18:30 Uhr, Tel. +49 (30) 123456-0.', 'Sie chatten mit einer KI (Donaudampfschifffahrtsgesellschaft).']) assert.equal(findeKiAngabe(t), t);
});

/** Führt fn aus und verlangt, dass der Event-Loop dafür höchstens grenzeMs steht. */
function zuegig(name, fn, grenzeMs = 1500) {
  const beginn = performance.now();
  fn();
  const ms = Math.round(performance.now() - beginn);
  assert.ok(ms < grenzeMs, `${name}: ${ms} ms`);
}

test('Attribute: lange Leerraumfolgen kosten linearen Aufwand, Ergebnis unverändert', () => {
  const n = 1_500_000;
  const leer = ' '.repeat(n);
  zuegig('nur Leerraum', () => assert.deepEqual({ ...attribute(leer) }, {}));
  zuegig('Name, Leerraum', () => assert.deepEqual({ ...attribute(` a${leer}b`) }, {}));
  zuegig('Gleichheitszeichen, Leerraum', () => assert.deepEqual({ ...attribute(` a=${leer}`) }, {}));
  zuegig('Wert nach Leerraum', () => assert.deepEqual({ ...attribute(`${leer}src${leer}=${leer}"x"`) }, { src: 'x' }));
  zuegig('WordPress', () => assert.equal(erkenneWordPress(`<link${leer}>`).istWordPress, false));
  // Eingabe aus dem Review: viele Rahmen mit langem Leerraum in einem CSS-Kommentar und einzeln.
  const rahmen = `<iframe${' '.repeat(4990)}>`;
  zuegig('Rahmen im CSS', () => assert.deepEqual(erkenneChatDienste(seite({ html: `<style>/*${rahmen.repeat(294)}*/</style>` })), []));
  zuegig('Rahmen', () => assert.deepEqual(erkenneChatDienste(seite({ html: rahmen.repeat(294) })), []));
  zuegig('ein Rahmen', () => assert.deepEqual(erkenneChatDienste(seite({ html: `<iframe${leer}>` })), []));
  assert.deepEqual({ ...attribute(` A = 'x' b=y  c="1 &amp; 2" d a="zweites"\n e\t=\n"z"`) }, { a: 'x', b: 'y', c: '1 & 2', e: 'z' });
});

test('KI-Chat: präparierte Seiten blockieren die Auswertung nicht', () => {
  for (const teil of ['<script>', `<iframe '"`, `<iframe "'>`, '<!--', '<script a="', '<script>https://', '<script>//a ', '<template>', '<noscript>', '</script', '<iframe a ', '<script a=b></script>']) {
    zuegig(teil, () => assert.deepEqual(erkenneChatDienste(seite({ html: teil.repeat(1_500_000 / teil.length) })), []), 3000);
  }
  for (const teil of [
    'Sie chatten ', 'KI ', 'Sie chatten mit einer KI-x ', 'Unser Chat ist von KI-x ', 'you are KI ', 'a', ' ', '\n ', '.', '? ',
    'du rede ', 'Sie rede mit ', 'mit a, ', 'dass Sie mit einer KI ', 'im chat schreiben Sie ', 'nicht ', 'nicht a-', 'kein x ', 'KI-', 'KI-gestützte ',
    'Sie chatten nicht mit einer KI ', 'Sie chatten nicht mit einer KI, ', 'Unser Chat nutzt KI nicht ', 'you are a chatting with ', 'unser virtuelle ', 'unser a-', 'unser Chat ist eine von durch ',
    'antworten im chat werden ', '."', '!?" ', "KI '", 'KI z. B. ', 'our AI chat can ', '?a', '?a=', '&a=b', 'www.', 'http://', 'Token ', 'Token: ', 'a1', 'A-', "'", " '", '„', '„a ', "a' 'b ", '‚', 'künstliche ', 'ich bin eine virtuelle ', '‘',
  ]) {
    // Mit KI-Wort am Ende, damit auch die eigentlichen Muster laufen und nicht nur der Vorfilter.
    const text = `${teil.repeat(500_000 / teil.length)}ende KI-x`;
    zuegig(teil, () => findeKiAngabe(text), 3000);
  }
  for (const teil of [', wie ', ' - a b', ': a b', ', was a b c', ' -', 'a ', ', ']) {
    const text = `KI-x ${teil.repeat(500_000 / teil.length)}?`;
    zuegig(teil, () => findeKiAngabe(text), 3000);
  }
  // Nie geschlossene Anführungszeichen vor langem Text
  for (const auf of ["'", '‚', '‘', '„', '"', "' a'b"]) {
    for (const teil of ['a', 'wort ', "a'b ", 'a\n']) {
      zuegig(`offen ${auf}${teil}`, () => assert.equal(findeKiAngabe(`${auf}${teil.repeat(500_000 / teil.length)}`), null), 3000);
    }
  }
  const liste = `KI-x ${'Ersatzfilter - Modell 10000 '.repeat(18_000)}– Fragen zur Verfügbarkeit?`;
  zuegig('Produktliste', () => assert.equal(findeKiAngabe(liste), null), 3000);
});

test('KI-Chat: Ergebnisse mit festem Wortlaut', () => {
  assert.deepEqual(pruefeKiChat(seite()), {
    id: 'ki-chat-hinweis', bereich: 'recht', schwere: 'info', status: 'ok', titel: 'Kein bekannter Chat-Dienst erkannt', detail: '', tipp: '',
  });
  const mit = seite({ skripte: [INTERCOM, 'https://client.crisp.chat/l.js'] });
  assert.deepEqual(pruefeKiChat(mit), {
    id: 'ki-chat-hinweis', bereich: 'recht', schwere: 'info', status: 'hinweis',
    titel: 'Chat-Dienst erkannt, kein KI-Hinweis auf der Startseite gefunden',
    detail: 'Der Check hat einen Chat-Dienst erkannt (Intercom, Crisp) und im sichtbaren Text der Startseite keinen KI-Hinweis gefunden. Er kann weder erkennen, ob eine KI oder ein Mensch antwortet, noch Hinweise im geöffneten Chatfenster erfassen.',
    tipp: 'Falls eine KI antwortet und das für Ihre Besucher nicht offensichtlich ist, weisen Sie spätestens zu Beginn des Chats darauf hin. Maßgeblich für diese Information ist Art. 50 Abs. 1 und 5 der KI-VO.',
  });
  const gefunden = pruefeKiChat({ ...mit, text: 'Sie chatten mit einer KI.' });
  assert.equal(gefunden.status, 'nicht_pruefbar');
  assert.equal(gefunden.tipp, pruefeKiChat(mit).tipp);
  assert.equal(gefunden.titel, 'Möglicher KI-Hinweis im sichtbaren Text der Startseite gefunden');
  assert.equal(gefunden.detail, 'Der Check hat auf Ihrer Startseite Intercom, Crisp erkannt und die Stelle „Sie chatten mit einer KI.“ im sichtbaren Text gefunden. Der Check kann den Zusammenhang nicht beurteilen. Bitte prüfen Sie, ob die Stelle für diesen Chat gilt und vor Beginn des Chats sichtbar ist.');
  // Der lesbare Bericht zeigt Fundstelle, Prüfbitte und Tipp.
  assert.deepEqual(befundZeilen(gefunden), [`? ${gefunden.titel} – ${gefunden.detail}`, `    → ${gefunden.tipp}`]);
  // Ein Hinweis, der nur im Quelltext steht, ist für Besucher nicht sichtbar.
  assert.equal(pruefeKiChat({ ...mit, html: '<p hidden>Sie chatten mit einer KI.</p>' }).status, 'hinweis');
});

test('KI-Chat: Browserfehler und Abfrageseite sind nicht prüfbar', () => {
  for (const s of [
    { fehler: 'Zeitüberschreitung' },
    seite({ abfrage: 'Cloudflare' }),
    seite({ titel: 'Just a moment...', text: 'Checking your browser' }),
  ]) {
    const b = pruefeKiChat(s);
    assert.equal(b.id, 'ki-chat-hinweis');
    assert.equal(b.status, 'nicht_pruefbar');
    assert.ok(b.detail);
  }
});

test('KI-Chat: Der Prüfpunkt verändert keinen Punktwert', () => {
  const np = { id: 'x', status: 'nicht_pruefbar', schwere: 'info' };
  const gut = { id: 'y', status: 'ok', schwere: 'info' };
  const schlecht = { id: 'z', status: 'problem', schwere: 'mittel' };
  for (const basis of [[], [gut], [np], [gut, np], [gut, gut, np], [gut, schlecht], [gut, gut, schlecht, np, np]]) {
    for (const status of ['ok', 'hinweis', 'nicht_pruefbar']) {
      const b = { id: 'ki-chat-hinweis', bereich: 'recht', schwere: 'info', status };
      assert.equal(punkte([...basis, b]), punkte(basis), `${status} bei ${basis.map((x) => x.status)}`);
    }
  }
});

const kopf = { 'content-type': 'text/html; charset=utf-8' };
const FUELLTEXT = '<p>Beispieltext ohne Bezug zum Thema.</p>'.repeat(900); // über 20.000 sichtbare Zeichen

async function laufe(html, extra) {
  const server = await starteServer((req, res, { host, pfad }) => {
    if (host === 'widget.intercom.io') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(''); }
    if (host === 'chat.test' && pfad === '/') { res.writeHead(200, kopf); return res.end(html); }
    res.writeHead(404, kopf); return res.end('');
  });
  try {
    const e = await pruefe('https://chat.test/', testOptionen(server, extra));
    return { e, b: e.befunde.filter((x) => x.id === 'ki-chat-hinweis'), anfragen: server.stat.anfragen };
  } finally { await server.schliessen(); }
}

test('KI-Chat in pruefe(): Dienst ohne und mit Hinweis am Ende einer langen Seite, Skript nur einmal geladen', async () => {
  const lader = `<script>var s=document.createElement('script');s.src='https://widget.intercom.io/widget/'+'abc';document.head.append(s)</script>`;
  const ohne = await laufe(`<body>${lader}${FUELLTEXT}<footer>KI-Beratung</footer>`);
  assert.deepEqual(ohne.b.map((x) => [x.status, x.schwere, x.bereich]), [['hinweis', 'info', 'recht']]);
  assert.match(ohne.b[0].detail, /\(Intercom\)/);
  assert.equal(ohne.anfragen.filter((a) => a.startsWith('widget.intercom.io')).length, 1);
  assert.equal(punkte(ohne.e.befunde), punkte(ohne.e.befunde.filter((x) => x.id !== 'ki-chat-hinweis')));

  const mit = await laufe(`<body>${lader}${FUELLTEXT}<footer>Sie chatten mit einer <b>KI</b>.</footer>`);
  assert.deepEqual(mit.b.map((x) => x.titel), ['Möglicher KI-Hinweis im sichtbaren Text der Startseite gefunden']);
});

test('KI-Chat in pruefe(): ohne Dienst ok, ohne Browser nicht prüfbar', async () => {
  const ohne = await laufe('<body><p>Hallo</p>');
  assert.deepEqual(ohne.b.map((x) => x.titel), ['Kein bekannter Chat-Dienst erkannt']);
  const fehler = await laufe(`<body>${skript(INTERCOM)}`, { chromePfad: '/nicht-vorhandener-pruefbrowser' });
  assert.deepEqual(fehler.b.map((x) => x.status), ['nicht_pruefbar']);
});

test('KI-Chat in pruefe(): Bot-Schutz ergibt nicht prüfbar', async () => {
  const e = await pruefe('https://chat.test/', testOptionen({
    abruf: async (href) => ({ ok: true, url: String(href), status: 403, headers: new Headers({ 'x-vercel-mitigated': 'challenge' }), text: skript(INTERCOM), kette: [] }),
  }));
  assert.deepEqual(e.befunde.filter((x) => x.id === 'ki-chat-hinweis').map((x) => x.status), ['nicht_pruefbar']);
});

test('Bericht: Zeilen je Befund', () => {
  const b = { titel: 'T', detail: '', tipp: '', schwere: 'hoch' };
  assert.deepEqual(befundZeilen({ ...b, status: 'ok' }), ['✓ T']);
  assert.deepEqual(befundZeilen({ ...b, status: 'ok', detail: 'D', tipp: 'X' }), ['✓ T – D']);
  assert.deepEqual(befundZeilen({ ...b, status: 'problem', detail: 'D', tipp: 'X' }), ['✗ T [hoch] – D', '    → X']);
  assert.deepEqual(befundZeilen({ ...b, status: 'hinweis', tipp: 'X' }), ['! T', '    → X']);
  assert.deepEqual(befundZeilen({ ...b, status: 'nicht_pruefbar', detail: 'D' }), ['? T – D']);
  // Text der geprüften Seite darf keine eigene Zeile und keine Steuerzeichen (Terminal) erzeugen.
  assert.deepEqual(befundZeilen({ titel: 'T\n1', detail: 'a\r\n✗ falsch\u2028b\u001b[2Jc\u009bd\u202ee', tipp: 'x\ny', schwere: 'hoch', status: 'hinweis' }),
    ['! T 1 – a ✗ falsch b [2Jc d e', '    → x y']);
});
