import { test } from 'node:test';
import assert from 'node:assert/strict';
import { erkenneChatDienste, hatKiAngabe, pruefeKiChat } from '../src/checks/ki-chat.js';
import { chromium } from 'playwright-core';
import { sammleEinbindungen } from '../src/checks/browser.js';
import { pruefe, punkte } from '../src/pruefen.js';
import { starteServer, testOptionen } from './hilfen.js';

const skript = (src) => `<script async src="${src}"></script>`;
const anfrage = (url, typ = 'script') => ({ url, typ, host: new URL(url).hostname });
const seite = (extra = {}) => ({ einbindungen: [], text: '', anfragen: [], skripte: [], ...extra });
const INTERCOM = 'https://widget.intercom.io/widget/abc123';

/** Erkannte Dienste je HTML-Schnipsel, vom echten Browser zerlegt. Ohne Netz: Jede Anfrage wird abgebrochen und nicht gewertet. */
async function diensteImHtml(schnipsel) {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PFAD || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', proxy: { server: 'http://127.0.0.1:9' } });
  try {
    const page = await browser.newPage();
    await page.route('**/*', (route) => route.abort());
    const ergebnis = [];
    for (const html of schnipsel) {
      await page.setContent(html, { waitUntil: 'domcontentloaded' });
      ergebnis.push([html.slice(0, 200), erkenneChatDienste({ einbindungen: await page.evaluate(sammleEinbindungen) })]);
    }
    return ergebnis;
  } finally { await browser.close(); }
}
const erwarte = async (faelle) => assert.deepEqual(await diensteImHtml(faelle.map(([html]) => html)), faelle.map(([html, namen]) => [html.slice(0, 200), namen]));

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

test('KI-Chat: jeder Dienst wird an Anfrage, Skript-Adresse und HTML erkannt', async () => {
  for (const [name, url] of OFFIZIELL) {
    assert.deepEqual(erkenneChatDienste(seite({ anfragen: [anfrage(url)] })), [name], `Anfrage ${url}`);
    assert.deepEqual(erkenneChatDienste(seite({ skripte: [url] })), [name], `Skript ${url}`);
  }
  await erwarte(OFFIZIELL.map(([name, url]) => [skript(url), [name]]));
});

test('KI-Chat: Einbau-Schnipsel, noch nicht freigegebene Skripte und Chat-Rahmen im HTML', async () => {
  const faelle = [
    ['Tawk.to', `<!--Start of Tawk.to Script-->${skript('https://embed.tawk.to/1/2')}<!--End-->`],
    ['Landbot', `<script type="module" src="https://cdn.landbot.io/landbot-3/landbot-3.0.0.mjs"></script>`],
    ['LiveChat', `<script type="text/plain" data-src="//cdn.livechatinc.com/tracking.js"></script>`],
    ['Chatbase', `<iframe src="https://www.chatbase.co/chatbot-iframe/abc?a=1&amp;b=2"></iframe>`],
  ];
  await erwarte(faelle.map(([name, html]) => [html, [name]]));
  const zwei = seite({ einbindungen: [INTERCOM], anfragen: [anfrage(INTERCOM), anfrage('https://client.crisp.chat/l.js')] });
  assert.deepEqual(erkenneChatDienste(zwei), ['Intercom', 'Crisp']);
});

test('KI-Chat: Tracking, Links, Texte, Kommentare und ähnliche Hosts sind kein Chat', async () => {
  const adressen = [
    'https://js.hs-scripts.com/123.js', 'https://js.hs-analytics.net/analytics/1/123.js', 'https://js.hsforms.net/forms/v2.js',
    'https://track.hubspot.com/__ptq.gif', 'https://js.usemessages.com/anderes.js',
    'https://widget.intercom.io.boese.test/widget/abc', 'https://meinwidget-intercom.io/widget/abc',
    'https://boese.test/?u=https://widget.intercom.io/widget/abc', 'https://static.zdassets.com/hc/assets/bild.js',
    'https://www.gstatic.com/recaptcha/releases/x.js', 'https://www.chatbase.co/blog', 'https://landbot.io/',
  ];
  assert.deepEqual(erkenneChatDienste(seite({ anfragen: adressen.map((u) => anfrage(u)), einbindungen: adressen })), []);
  await erwarte([
    adressen.map(skript).join(''),
    `<a href="${INTERCOM}">Intercom</a>`,
    `<pre>&lt;script src="${INTERCOM}"&gt;&lt;/script&gt;</pre>`,
    `<!-- ${skript(INTERCOM)} -->`,
    `<script type="application/ld+json">{"url":"${INTERCOM}"}</script>`,
    `<script type="application/json">{"text":"${INTERCOM}"}</script>`,
    // Skripttext zählt nie: Ob er etwas einbindet, zeigt erst die beobachtete Anfrage.
    ...[`// s.src = '${INTERCOM}';`, `/* s.src = '${INTERCOM}'; */`, `var frueher = '${INTERCOM}';`, `var c = { src: '${INTERCOM}' };`,
      `var beispiel = "s.src = '${INTERCOM}'";`, `var b = 's.setAttribute("src", "${INTERCOM}")';`, `var b = \`import("${INTERCOM}")\`;`,
      `s.src = '${INTERCOM}';`].map((js) => `<script>${js}</script>`),
  ].map((html) => [html, []]));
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
  ]) {
    assert.equal(hatKiAngabe(`Start\n${t}\nKontakt`), true, t);
  }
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
  ]) assert.equal(hatKiAngabe(t), false, t);
});

test('KI-Chat: Nur src und data-src binden einen Dienst ein, gespeicherte Altadressen nicht', async () => {
  const rahmen = 'https://www.chatbase.co/chatbot-iframe/abc';
  const faelle = [];
  for (const [element, url, dienst] of [['script', INTERCOM, 'Intercom'], ['iframe', rahmen, 'Chatbase']]) {
    const html = (attribut) => `<${element} ${attribut}="${url}"></${element}>`;
    for (const a of ['src', 'data-src', 'SRC', 'type="text/plain" data-src']) faelle.push([html(a), [dienst]]);
    for (const a of ['data-old-src', 'data-original-src', 'data-backup-src', 'old-src', 'data-src-old', 'srcdoc', 'title', 'data-url', 'src="/eigenes.js" data-old-src']) faelle.push([html(a), []]);
  }
  await erwarte(faelle);
});

test('KI-Chat: Ein Rahmen mit srcdoc zeigt nie seine Adresse', async () => {
  const url = 'https://www.chatbase.co/chatbot-iframe/abc';
  const faelle = [];
  for (const a of ['src', 'data-src']) {
    for (const doc of ['srcdoc', 'srcdoc=""', 'srcdoc="<p>Hallo</p>"', 'SRCDOC=x']) {
      faelle.push([`<iframe ${doc} ${a}="${url}"></iframe>`, []], [`<iframe ${a}="${url}" ${doc}></iframe>`, []]);
    }
    faelle.push([`<iframe title="srcdoc" ${a}="${url}"></iframe>`, ['Chatbase']]);
  }
  await erwarte(faelle);
});

test('KI-Chat: ungenutzte Vorlagen, noscript und Kommentare zählen nicht, zurückgehaltene Skripte daneben schon', async () => {
  const s = skript(INTERCOM);
  await erwarte([
    ...[
      `<template>${s}</template>`, `<TEMPLATE id="a">${s}</TEMPLATE>`,
      `<template><template></template>${s}</template>`,
      `<template><iframe src="https://www.chatbase.co/chatbot-iframe/abc"></iframe></template>`,
      `<noscript>${s}</noscript>`, `<noscript><iframe src="https://www.chatbase.co/chatbot-iframe/abc"></iframe></noscript>`,
      `<style>/* ${s} */</style>`, `<textarea>${s}</textarea>`, `<!-- > ${s} -->`, `<p title='${s}'>x</p>`,
    ].map((html) => [html, []]),
    ...[
      `<template><p>x</p></template>${s}`, `<noscript>x</noscript>${s}`, `<style>a{content:"<!--"}</style>${s}`,
      `<iframe srcdoc="${'x'.repeat(9000)}<template>"></iframe>${s}`,
      `<template></template><script type="text/plain" data-src="${INTERCOM}"></script>`,
    ].map((html) => [html, ['Intercom']]),
  ]);
});

test('KI-Chat: nur Skript- und Rahmen-Anfragen zählen', () => {
  for (const typ of ['image', 'stylesheet', 'font', 'media', 'fetch', 'xhr', 'other']) {
    assert.deepEqual(erkenneChatDienste(seite({ anfragen: [anfrage(INTERCOM, typ)] })), [], typ);
  }
  assert.deepEqual(erkenneChatDienste(seite({ anfragen: [anfrage('https://www.chatbase.co/chatbot-iframe/abc', 'document')] })), ['Chatbase']);
});

test('KI-Chat: Der Check urteilt nicht über Fragen, Verneinungen, Zitate und Demos, nie „ok“', () => {
  for (const text of [
    'Sie chatten mit einer KI – möchten Sie fortfahren?',
    'Sie chatten nicht mit einer KI, sondern mit unserem Team.',
    'Der Hinweis „Willkommen! Sie chatten mit einer KI.“ gilt hier nicht.',
    'Unser Support-Chat nutzt KI.',
    'You are not talking to a human but an AI assistant.',
    'Hi!\nYou’re chatting with an AI.\nPlease wait.',
    `${'Menü '.repeat(2000)}Sie chatten mit einer KI.${'a'.repeat(5000)}`,
  ]) {
    const b = pruefeKiChat({ ...seite({ skripte: [INTERCOM] }), text });
    assert.equal(b.status, 'nicht_pruefbar', text);
    assert.match(b.detail, /kann weder den Zusammenhang beurteilen noch feststellen, ob Besucher die Stelle sehen/);
  }
});

test('KI-Chat: Kein Text der Seite erscheint im Befund, auch nicht aus Wörtern der Suchmuster', () => {
  // Synthetisch und zusammengesetzt, damit der Secret-Scanner nicht anschlägt.
  const zufall = 'Q7w'.repeat(14);
  const teile = [
    ['sk', 'live', zufall].join('_'), ['AK', 'IA', 'ABCDEFGH', '12345678'].join(''), ['ey', `J${zufall}`, '.ey', `J${zufall}`].join(''),
    'QwErTzUiOp', 'https://nutzer:gehezwerg@a.test/pfad?token=kurz1#x', 'nutzer:gehezwerg@a.test/x', 'a.test/x?key=kurz3&b=kurz4',
    'Passwort: blaue Katze springt weit', 'Authorization: Bearer kurz5', 'Token=kurz6', 'PIN 4711', 'max@muster.test', 'Max Muster', '"kurz7"', 'kurz-acht',
    // Zugangsdaten nur aus Wörtern, die auch in den Suchmustern stehen
    'Digital', 'KI', 'Digital Chat Agent', 'dIgItAl cHaT aGeNt', 'Digital-Chat-Agent', 'Passwort: Digital Chat Agent', 'Bearer Chat-Bot', 'mit-einer-ki', 'Token=Agent',
  ];
  // Je Satz: Text und ob die Suche mit dem eingesetzten Teil noch eine Stelle finden muss.
  const lueckeOffen = (x) => !/[.!?]/.test(x) && x.length <= 80;
  const saetze = [
    [(x) => `Sie chatten hier ${x} mit einer KI.`, lueckeOffen],
    [(x) => `Sie chatten mit einer KI. ${x}`, () => true],
    [(x) => `${x} Sie chatten mit einer KI.`, () => true],
    [(x) => `You are chatting ${x} with an AI.`, lueckeOffen],
    [(x) => `Unser KI-Chatbot kann ${x} Fehler machen.`, (x) => x.length <= 29],
    [(x) => `${'Menü '.repeat(300)}${x} Sie chatten ${x} mit einer KI ${x} ${'Fuß '.repeat(300)}`, lueckeOffen],
    [(x) => `Bitte beachten Sie, ${x}`, () => false],
  ];
  const mit = seite({ skripte: [INTERCOM] });
  const ja = pruefeKiChat({ ...mit, text: 'Sie chatten mit einer KI.' });
  const nein = pruefeKiChat(mit);
  assert.deepEqual([ja.status, nein.status], ['nicht_pruefbar', 'hinweis']);
  for (const teil of teile) {
    for (const [satz, gefunden] of saetze) {
      const text = satz(teil);
      // Der ganze Befund ist einer von zwei festen Texten; JSON und Kommandozeile geben nur ihn aus.
      assert.deepEqual(pruefeKiChat({ ...mit, text }), gefunden(teil) ? ja : nein, text.slice(-200));
    }
  }
});

/** Führt fn aus und verlangt, dass der Event-Loop dafür höchstens grenzeMs steht. */
function zuegig(name, fn, grenzeMs = 1500) {
  const beginn = performance.now();
  fn();
  const ms = Math.round(performance.now() - beginn);
  assert.ok(ms < grenzeMs, `${name}: ${ms} ms`);
}

test('KI-Chat: präparierte Seiten blockieren die Auswertung nicht', () => {
  for (const teil of [
    'Sie chatten ', 'KI ', 'Sie chatten mit einer KI-x ', 'Unser Chat ist von KI-x ', 'you are KI ', 'a', ' ', '\n ', '.', '? ',
    'du rede ', 'Sie rede mit ', 'mit a, ', 'dass Sie mit einer KI ', 'im chat schreiben Sie ', 'nicht ', 'nicht a-', 'kein x ', 'KI-', 'KI-gestützte ',
    'Sie chatten nicht mit einer KI ', 'Sie chatten nicht mit einer KI, ', 'Unser Chat nutzt KI nicht ', 'you are a chatting with ', 'unser virtuelle ', 'unser a-', 'unser Chat ist eine von durch ',
    'antworten im chat werden ', '."', '!?" ', "KI '", 'KI z. B. ', 'our AI chat can ', '?a', '?a=', '&a=b', 'www.', 'http://', 'Token ', 'Token: ', 'a1', 'A-', "'", " '", '„', '„a ', "a' 'b ", '‚', 'künstliche ', 'ich bin eine virtuelle ', '‘',
  ]) {
    // Mit KI-Wort am Ende, damit auch die eigentlichen Muster laufen und nicht nur der Vorfilter.
    const text = `${teil.repeat(500_000 / teil.length)}ende KI-x`;
    zuegig(teil, () => hatKiAngabe(text), 3000);
  }
  for (const teil of [', wie ', ' - a b', ': a b', ', was a b c', ' -', 'a ', ', ']) {
    const text = `KI-x ${teil.repeat(500_000 / teil.length)}?`;
    zuegig(teil, () => hatKiAngabe(text), 3000);
  }
  // Nie geschlossene Anführungszeichen vor langem Text
  for (const auf of ["'", '‚', '‘', '„', '"', "' a'b"]) {
    for (const teil of ['a', 'wort ', "a'b ", 'a\n']) {
      zuegig(`offen ${auf}${teil}`, () => assert.equal(hatKiAngabe(`${auf}${teil.repeat(500_000 / teil.length)}`), false), 3000);
    }
  }
  const liste = `KI-x ${'Ersatzfilter - Modell 10000 '.repeat(18_000)}– Fragen zur Verfügbarkeit?`;
  zuegig('Produktliste', () => assert.equal(hatKiAngabe(liste), false), 3000);
});

test('KI-Chat: Ergebnisse mit festem Wortlaut', () => {
  assert.deepEqual(pruefeKiChat(seite()), {
    id: 'ki-chat-hinweis', bereich: 'recht', schwere: 'info', status: 'ok', titel: 'Kein bekannter Chat-Dienst erkannt', detail: '', tipp: '',
  });
  const mit = seite({ skripte: [INTERCOM, 'https://client.crisp.chat/l.js'] });
  assert.deepEqual(pruefeKiChat(mit), {
    id: 'ki-chat-hinweis', bereich: 'recht', schwere: 'info', status: 'hinweis',
    titel: 'Chat-Dienst erkannt, kein KI-Hinweis auf der Startseite gefunden',
    detail: 'Der Check hat einen Chat-Dienst erkannt (Intercom, Crisp) und im Text der Startseite keinen KI-Hinweis gefunden. Die automatische Suche kann vorhandene Hinweise übersehen, zum Beispiel bei anderer Formulierung. Der Check kann weder erkennen, ob eine KI oder ein Mensch antwortet, noch Hinweise im geöffneten Chatfenster erfassen.',
    tipp: 'Falls eine KI antwortet und das für Ihre Besucher nicht offensichtlich ist, weisen Sie spätestens zu Beginn des Chats darauf hin. Maßgeblich für diese Information ist Art. 50 Abs. 1 und 5 der KI-VO.',
  });
  const gefunden = pruefeKiChat({ ...mit, text: 'Sie chatten mit einer KI.' });
  assert.equal(gefunden.status, 'nicht_pruefbar');
  assert.equal(gefunden.tipp, pruefeKiChat(mit).tipp);
  assert.equal(gefunden.titel, 'Möglicher KI-Hinweis im Text der Startseite gefunden');
  assert.equal(gefunden.detail, 'Der Check hat auf Ihrer Startseite Intercom, Crisp erkannt und im Text eine Stelle gefunden, die ein KI-Hinweis zum Chat sein kann. Der Check kann weder den Zusammenhang beurteilen noch feststellen, ob Besucher die Stelle sehen. Bitte prüfen Sie, ob die Stelle für diesen Chat gilt und vor Beginn des Chats sichtbar ist.');
  // Quelltext allein zählt nicht, nur der Text.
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
  assert.deepEqual(mit.b.map((x) => x.titel), ['Möglicher KI-Hinweis im Text der Startseite gefunden']);
});

test('KI-Chat in pruefe(): Ein übersehener Hinweis wird nicht als fehlend behauptet', async () => {
  const lang = `<p>${'Beispieltext ohne Bezug. '.repeat(21_000)}</p>`; // über 500.000 Zeichen
  for (const [name, text] of [
    ['hinter der Textgrenze', `${lang}<p>Sie chatten mit einer KI.</p>`],
    ['andere Formulierung', '<p>Hinter diesem Fenster steckt Software, kein Mensch.</p>'],
  ]) {
    const { b } = await laufe(`<body>${skript(INTERCOM)}${text}</body>`);
    assert.equal(b[0].status, 'hinweis', name);
    assert.match(b[0].detail, /Die automatische Suche kann vorhandene Hinweise übersehen/, name);
  }
});

test('KI-Chat in pruefe(): nicht dargestellter Text zählt nicht, bei durchsichtigem bleibt das Urteil offen', async () => {
  const satz = 'Sie chatten mit einer KI.';
  const inhalt = `${skript(INTERCOM)}<p>${satz}</p><script>var hinweis = "${satz}";</script>`;
  const faelle = [
    ['body ausgeblendet', `<html><body style="display:none">${inhalt}</body></html>`, 'hinweis'],
    ['html ausgeblendet', `<html style="display:none"><body>${inhalt}</body></html>`, 'hinweis'],
    ['body unsichtbar', `<html><body style="visibility:hidden">${inhalt}</body></html>`, 'hinweis'],
    ['Inhalt übersprungen', `<html><body style="content-visibility:hidden">${inhalt}</body></html>`, 'hinweis'],
    ['nur Absatz ausgeblendet', `<html><body>${inhalt.replace('<p>', '<p style="display:none">')}<p>Hallo</p></body></html>`, 'hinweis'],
    ['sichtbar', `<html><body>${inhalt}</body></html>`, 'nicht_pruefbar'],
    ['sichtbar ohne eigene Box', `<html><body style="display:contents">${inhalt}</body></html>`, 'nicht_pruefbar'],
    // Durchsichtig heißt nicht unsichtbar: Viele Seiten blenden Inhalte erst beim Scrollen ein. „Kein Hinweis gefunden“
    // wäre dort falsch. Deshalb bleibt es bei „nicht prüfbar“ mit der Bitte, die Sichtbarkeit selbst zu prüfen.
    ['html durchsichtig', `<html style="opacity:0"><body>${inhalt}</body></html>`, 'nicht_pruefbar'],
    ['body durchsichtig', `<html><body style="opacity:0">${inhalt}</body></html>`, 'nicht_pruefbar'],
    ['Rahmen durchsichtig', `<html><body><div style="opacity:0">${inhalt}</div></body></html>`, 'nicht_pruefbar'],
    ['Absatz durchsichtig', `<html><body>${inhalt.replace('<p>', '<p style="opacity:0">')}</body></html>`, 'nicht_pruefbar'],
    ['Einblendung beim Scrollen', `<html><body><div style="height:4000px"></div><div id="e" style="opacity:0">${inhalt}</div><script>new IntersectionObserver((x)=>{if(x[0].isIntersecting)e.style.opacity=1}).observe(e)</script></body></html>`, 'nicht_pruefbar'],
  ];
  const ergebnisse = [];
  for (const [name, html] of faelle) {
    const { b } = await laufe(html);
    assert.match(b[0].detail, /Intercom/, name);
    if (b[0].status === 'nicht_pruefbar') assert.match(b[0].detail, /noch feststellen, ob Besucher die Stelle sehen\. Bitte prüfen Sie/, name);
    ergebnisse.push([name, b[0].status]);
  }
  assert.deepEqual(ergebnisse, faelle.map(([name, , status]) => [name, status]));
});

test('KI-Chat in pruefe(): ohne Dienst ok, ohne Browser nicht prüfbar', async () => {
  const ohne = await laufe('<body><p>Hallo</p>');
  assert.deepEqual(ohne.b.map((x) => x.titel), ['Kein bekannter Chat-Dienst erkannt']);
  const fehler = await laufe(`<body>${skript(INTERCOM)}`, { chromePfad: '/nicht-vorhandener-pruefbrowser' });
  assert.deepEqual(fehler.b.map((x) => x.status), ['nicht_pruefbar']);
});

test('KI-Chat in pruefe(): zurückgehaltenes Skript zählt, Ausweichadresse neben srcdoc nicht', async () => {
  const url = 'https://www.chatbase.co/chatbot-iframe/abc';
  for (const [html, titel] of [
    [`<script type="text/plain" data-src="${INTERCOM}"></script>`, 'Chat-Dienst erkannt, kein KI-Hinweis auf der Startseite gefunden'],
    [`<iframe srcdoc="" src="${url}"></iframe><iframe srcdoc="<p>x</p>" data-src="${url}"></iframe>`, 'Kein bekannter Chat-Dienst erkannt'],
    [`<iframe srcdoc="<script src='${INTERCOM}'></script>" src="${url}"></iframe>`, 'Chat-Dienst erkannt, kein KI-Hinweis auf der Startseite gefunden'],
  ]) {
    const { b } = await laufe(`<body>${html}<p>Hallo</p></body>`);
    assert.deepEqual(b.map((x) => x.titel), [titel], html);
    assert.doesNotMatch(b[0].detail, /Chatbase/);
  }
});

test('KI-Chat in pruefe(): Bot-Schutz ergibt nicht prüfbar', async () => {
  const e = await pruefe('https://chat.test/', testOptionen({
    abruf: async (href) => ({ ok: true, url: String(href), status: 403, headers: new Headers({ 'x-vercel-mitigated': 'challenge' }), text: skript(INTERCOM), kette: [] }),
  }));
  assert.deepEqual(e.befunde.filter((x) => x.id === 'ki-chat-hinweis').map((x) => x.status), ['nicht_pruefbar']);
});
