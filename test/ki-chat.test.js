import { test } from 'node:test';
import assert from 'node:assert/strict';
import { erkenneChatDienste, hatKiChatHinweis, pruefeKiChat } from '../src/checks/ki-chat.js';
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
    ['Intercom', `<script>(function(){var s=d.createElement('script');s.src='https://widget.intercom.io/widget/' + APP_ID;})()</script>`],
    ['Drift', `<script>o.src = "https://js.driftt.com/include/" + n + "/" + t + ".js";</script>`],
    ['Crisp', `<script>s.src="https:\\/\\/client.crisp.chat\\/l.js";</script>`],
    ['Tawk.to', `<!--Start of Tawk.to Script--><script>s1.src='https://embed.tawk.to/1/2';</script><!--End-->`],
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
  ]) assert.equal(hatKiChatHinweis(`Start\n${t}\nKontakt`), true, t);
});

test('KI-Chat: Werbung mit KI, Verneinungen und getrennte Fundstellen sind kein Hinweis', () => {
  for (const t of [
    '', 'KI', 'KI-Beratung', 'Wir bieten KI-Beratung für den Mittelstand.', 'Chat\nKI-Beratung', 'Chat starten. KI für Ihr Unternehmen.',
    'Schreiben Sie mit KI bessere Texte.', 'So schreiben Sie mit einer KI bessere Texte.',
    'Sprechen Sie mit unseren KI-Experten.', 'Sprechen Sie mit einer KI-Agentur.', 'Sie sprechen mit einem KI Berater.',
    'Sprechen Sie mit uns über KI.', 'Wir entwickeln KI-Chatbots für Ihr Unternehmen.',
    'Sie chatten nicht mit einer KI, sondern mit unserem Team.', 'Unser Chat ist ohne KI.', 'In unserem Chat antwortet keine KI.',
    'Unser Chat ist für Fragen zur KI-Beratung da.',
    'Talk to our AI experts.', 'You are talking to an AI consultant.', 'AI consulting', 'We build AI chatbots for companies.',
    'You are not chatting with an AI.', 'This chat is not powered by AI.', 'Our chat works without AI.',
    'Unser Mais-Assistent hilft.', 'Kiel: Sie chatten mit einer Kieler Beraterin.',
  ]) assert.equal(hatKiChatHinweis(t), false, t);
});

test('KI-Chat: präparierte Seiten blockieren die Auswertung nicht', () => {
  const beginn = Date.now();
  for (const teil of ['<script>', `<iframe '"`, '<!--', '<script a="', '<script>https://']) {
    assert.deepEqual(erkenneChatDienste(seite({ html: teil.repeat(1_500_000 / teil.length) })), []);
  }
  for (const teil of ['Sie chatten ', 'KI ', 'Sie chatten mit einer KI-x ', 'Unser Chat ist von KI-x ', 'you are KI ', 'a']) {
    assert.equal(hatKiChatHinweis(teil.repeat(500_000 / teil.length)), false);
  }
  assert.ok(Date.now() - beginn < 5000, `${Date.now() - beginn} ms`);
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
    tipp: 'Falls eine KI antwortet und das für Ihre Besucher nicht offensichtlich ist, weisen Sie spätestens zu Beginn des Chats darauf hin. Maßgeblich für diese Information ist Art. 50 Abs. 1 der KI-VO.',
  });
  const gefunden = pruefeKiChat({ ...mit, text: 'Sie chatten mit einer KI.' });
  assert.equal(gefunden.status, 'ok');
  assert.equal(gefunden.titel, 'KI-Hinweis im sichtbaren Text der Startseite gefunden');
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
  assert.deepEqual(mit.b.map((x) => x.titel), ['KI-Hinweis im sichtbaren Text der Startseite gefunden']);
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
