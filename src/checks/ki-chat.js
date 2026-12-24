// Bekannte Chat-Dienste und ein KI-Hinweis im sichtbaren Text der Startseite.
// Wertet nur aus, was der Prüf-Browser ohnehin geladen hat: keine eigene Anfrage, kein Klick.
import { befund, ok, nichtPruefbar } from '../befund.js';
import { istAbfrageText, abfrageGrund } from '../abfrage.js';
import { normalisiereText } from '../text.js';
import { attribute } from './wordpress.js';

const ID = 'ki-chat-hinweis';
const BEREICH = 'recht';
export const KI_CHAT_TITEL = 'Chat-Dienste und KI-Hinweise';

// Nur Adressen aus Einbau-Anleitungen oder Quelltext der Anbieter (geprüft am 24.12.2026).
const DIENSTE = [
  // https://developers.intercom.com/installing-intercom/web/installation
  { name: 'Intercom', host: /^widget\.intercom\.io$/, pfad: /^\/widget\// },
  // https://docs.crisp.chat/guides/chatbox-sdks/web-sdk/
  { name: 'Crisp', host: /^client\.crisp\.chat$/, pfad: /^\/l\.js$/ },
  // https://developers.tidio.com/docs/widget-code-snipets
  { name: 'Tidio', host: /^code\.tidio\.co$/, pfad: /^\// },
  // https://developer.zendesk.com/documentation/zendesk-web-widget-sdks/sdks/web/messaging-show-web-widget/
  { name: 'Zendesk', host: /^static\.zdassets\.com$/, pfad: /^\/ekr\/snippet\.js$/ },
  // https://knowledge.hubspot.com/chatflows/chat-widget-is-not-appearing-on-your-pages
  // Nur das Chat-Skript; das Tracking (hs-scripts.com, hs-analytics.net) zählt nicht.
  { name: 'HubSpot-Chat', host: /(^|\.)usemessages\.com$/, pfad: /^\/conversations-embed\.js$/ },
  // https://docs.lime-connect.com/setup/widget-integration/content-security-policy
  { name: 'Userlike (Lime Connect)', host: /^userlike-cdn-widgets\.(s3-eu-west-1\.amazonaws|userlike)\.com$/, pfad: /^\// },
  // https://devdocs.drift.com/docs/installation
  { name: 'Drift', host: /^js\.driftt\.com$/, pfad: /^\/include\// },
  // https://platform.text.com/docs/extending-chat-widget/javascript-api
  { name: 'LiveChat', host: /^cdn\.livechatinc\.com$/, pfad: /^\/tracking\.js$/ },
  // https://github.com/tawk/tawk-wordpress/blob/master/tawkto/templates/widget.php
  { name: 'Tawk.to', host: /^embed\.tawk\.to$/, pfad: /^\// },
  // https://docs.botpress.com/webchat/get-started/embedding-webchat/
  { name: 'Botpress', host: /^cdn\.botpress\.cloud$/, pfad: /^\/webchat\// },
  // https://www.voiceflow.com/docs/documentation/deploy/widget/web-chat-api
  { name: 'Voiceflow', host: /^cdn\.voiceflow\.com$/, pfad: /^\/widget-next\/bundle\.mjs$/ },
  // https://www.chatbase.co/blog/how-to-embed-chatgpt-on-your-website (embed.min.js)
  // https://www.chatbase.com/docs/developer-guides/website-integration/iframe (chatbot-iframe)
  { name: 'Chatbase', host: /^www\.chatbase\.com?$/, pfad: /^\/(embed\.min\.js$|chatbot-iframe\/)/ },
  // https://docs.cloud.google.com/dialogflow/cx/docs/concept/integration/dialogflow-messenger (df-messenger.js)
  // https://www.gstatic.com/dialogflow-console/fast/messenger/bootstrap.js (Lader von Google für Dialogflow ES)
  { name: 'Dialogflow Messenger', host: /^www\.gstatic\.com$/, pfad: /^\/dialogflow-console\/fast\/(df-)?messenger\// },
  // https://dev.landbot.io/sdks/widgets/introduction
  { name: 'Landbot', host: /^cdn\.landbot\.io$/, pfad: /^\/landbot-3\// },
];

/** Position des „>“, das ein Element schließt; „>“ in Anführungszeichen zählt nicht. -1, wenn es fehlt. */
function tagEnde(quelle, ab) {
  const zeichen = /["'>]/g;
  zeichen.lastIndex = ab;
  for (let m; (m = zeichen.exec(quelle));) {
    if (m[0] === '>') return m.index;
    const zu = quelle.indexOf(m[0], m.index + 1);
    if (zu < 0) return -1;
    zeichen.lastIndex = zu + 1;
  }
  return -1;
}

// Kommentare in Skripten; Zeichenketten werden mitgelesen, damit „//“ in Adressen nicht als Kommentar gilt.
const SKRIPT_TEILE = /\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*|"(?:[^"\\\n]+|\\[\s\S])*"?|'(?:[^'\\\n]+|\\[\s\S])*'?|`(?:[^`\\]+|\\[\s\S])*`?/g;
// Nur Stellen, die etwas einbinden: src = "…", src: "…", setAttribute('src', "…"), import "…", from "…", import("…")
const EINBINDUNG = /(?:\bsrc["']?\s*[=:]\s*|\bsetAttribute\(\s*["']src["']\s*,\s*|\bimport\s*\(\s*|\b(?:import|from)\s*)["'`]((?:https?:)?\/\/[^\s"'`<>\\]+)/gi;

/**
 * Adressen aus Skripten und Rahmen im HTML, auch aus zurückgehaltenen (data-src u. Ä.), die erst nach
 * einer Einwilligung laden. Links, Texte, Kommentare, reine Daten und Inhalte, die der Browser nicht
 * ausführt (template, noscript), zählen nicht. Läuft einmal in Dokumentreihenfolge durch, ohne
 * zurückzuspringen: Der Aufwand bleibt auch bei präparierten Seiten linear.
 */
function adressenImHtml(html) {
  const adressen = [];
  const quelle = String(html ?? '');
  const anfang = /<!--|<(\/?)(template|script|iframe|noscript|style|textarea|title|xmp|noembed|noframes)(?=[\s/>])/gi;
  let vorlagen = 0; // Tiefe der offenen template-Elemente
  for (let m; (m = anfang.exec(quelle));) {
    if (!m[2]) {
      const zu = quelle.indexOf('-->', m.index + 4);
      if (zu < 0) break;
      anfang.lastIndex = zu + 3;
      continue;
    }
    const element = m[2].toLowerCase();
    if (m[1]) {
      if (element === 'template' && vorlagen) vorlagen--;
      continue;
    }
    const tagStart = anfang.lastIndex;
    const tagZu = tagEnde(quelle, tagStart);
    if (tagZu < 0) break;
    anfang.lastIndex = tagZu + 1;
    if (element === 'template') { vorlagen++; continue; }

    // Der Inhalt der übrigen Elemente ist reiner Text bis zum schließenden Element.
    const schluss = new RegExp(`</${element}(?=[\\s/>])`, 'gi');
    schluss.lastIndex = tagZu + 1;
    const ende = schluss.exec(quelle)?.index ?? quelle.length;
    anfang.lastIndex = ende;
    if (vorlagen || (element !== 'script' && element !== 'iframe')) continue;

    const a = attribute(quelle.slice(tagStart, tagZu));
    for (const [name, wert] of Object.entries(a)) if (/(^|-)src$/.test(name)) adressen.push(wert);
    if (element === 'script' && !/json/i.test(a.type || '')) {
      const inhalt = quelle.slice(tagZu + 1, ende).replace(SKRIPT_TEILE, (s) => (s[0] === '/' ? ' ' : s)).replaceAll('\\/', '/');
      for (const [, adresse] of inhalt.matchAll(EINBINDUNG)) adressen.push(adresse);
    }
  }
  return adressen;
}

// Ein Chat kommt als Skript oder als Rahmen (document); Bilder und andere Dateien zählen nicht.
const CHAT_TYPEN = new Set(['script', 'document']);

/** Namen der erkannten Chat-Dienste, jeder einmal, in fester Reihenfolge. */
export function erkenneChatDienste({ html = '', anfragen = [], skripte = [] } = {}) {
  const gefunden = new Set();
  for (const adresse of [...anfragen.filter((a) => CHAT_TYPEN.has(a.typ)).map((a) => a.url), ...skripte, ...adressenImHtml(html)]) {
    if (!URL.canParse(adresse, 'https://seite.invalid/')) continue; // ohne teure Ausnahme je Adresse
    const url = new URL(adresse, 'https://seite.invalid/');
    if (!['http:', 'https:'].includes(url.protocol)) continue;
    const dienst = DIENSTE.find((d) => d.host.test(url.hostname) && d.pfad.test(url.pathname));
    if (dienst) gefunden.add(dienst.name);
  }
  return DIENSTE.map((d) => d.name).filter((name) => gefunden.has(name));
}

// --- KI-Hinweis ---------------------------------------------------------------------------
// Gesucht wird eine Aussage über den Chat, den Assistenten oder das Gespräch selbst. „KI“
// allein und Werbung („KI-Beratung“, „KI-Chatbots für Ihr Unternehmen“) zählen nicht. Im Zweifel
// lieber kein klarer Treffer: Der Hinweis dazu ist ohne Einfluss auf den Punktwert.
const VOR = '(?<![\\p{L}\\p{N}-])';
const KI = `${VOR}(?:KI|AI|künstliche[nr]? Intelligenz|artificial intelligence)`;
const BOT = '(?:system|assistent(?:en|in)?|assistant|chat-?bot|chat|bot|agent(?:en)?|(?:sprach)?modell|model|tool)';
const ENDE = '(?![\\p{L}\\p{N}]|-\\p{L})(?! (?:expert|berat|spezialist|fach|team|agentur|consult|specialist|engineer|professional|strateg|advis|profi|coach|trainer|unternehmen|compan))';
const ART_KI = '(?:[- ](?:gestützt|basiert|generiert|betrieben|powered|based|driven|generated)(?:e[nmrs]?)?)?';
const KI_ANGABE = `${KI}${ART_KI}(?:[- ]${BOT})?${ENDE}`;
const KI_BOT = `${KI}${ART_KI}[- ]${BOT}${ENDE}`;
const ADJ = '(?:(?:virtuelle|digitale|automatische|automatisierte|intelligente|generative|virtual|digital|automated|generative|friendly)[nmrs]? ){0,2}';
const ARTIKEL = '(?:einer|einem|unserer|unserem|dieser|diesem|der|dem|an?|our|the|this)';
const MIT_KI = `(?:mit|with|to) (?:\\p{L}+, )?${ARTIKEL} ${ADJ}${KI_ANGABE}`;
const LUECKE = '(?: [^\\n]{0,80}?)? ';
// Nur diese Wörter dürfen zwischen „Chat ist/antwortet …“ und der KI-Angabe stehen.
const BINDEWORT = '(?:(?:Ihnen|Sie|dir|dich|euch|eine?[mnr]?|unsere?[mr]?|von|durch|mit|mithilfe|auf|vollständig|teilweise|automatisch|an?|our|by|with|on|powered|operated|run|provided|generated|written|based|built|fully|partly|automatically) ){0,5}';
const CHAT = `${VOR}(?:dieser|diesem|unser|unserem|der|im|this|our|the) (?:[\\p{L}]+[- ])?(?:chat|chat-?bot|bot|(?:chat-?)?assistent|(?:chat )?assistant)`;

const HINWEISE = [
  // Sie chatten/schreiben … mit einer KI
  `${VOR}(?:Sie|du|ihr) (?:chatt|kommunizier|interagier|sprech|sprich|schreib|unterhalt|unterhält|rede)\\p{L}*${LUECKE}${MIT_KI}`,
  `${VOR}(?:chatten|kommunizieren|interagieren|sprechen|unterhalten) Sie${LUECKE}${MIT_KI}`,
  `${VOR}(?:hier|im (?:live-?)?chat) schreiben Sie${LUECKE}${MIT_KI}`,
  `${VOR}(?:Sie|du|ihr) (?:chatten|chattest|chattet|interagieren|interagierst|kommunizieren|kommunizierst) (?:hier |gerade )?mit ${KI_ANGABE}`,
  `${VOR}dass (?:Sie|du|ihr)${LUECKE}${MIT_KI} (?:chatt|kommunizier|interagier|sprech|sprich|schreib|unterhalt|rede)`,
  `${VOR}(?:chatte|sprich|schreibe?|rede) mit ${ARTIKEL} ${ADJ}${KI_BOT}`,
  `${VOR}frag(?:e|en Sie)? (?:unseren|den|diesen) ${ADJ}${KI_BOT}`,
  // You are chatting with an AI
  `${VOR}you(?: are|'re| will be) (?:\\p{L}+ ){0,2}(?:chatting|talking|speaking|interacting|communicating|conversing|messaging)${LUECKE}(?:${MIT_KI}|with ${KI_ANGABE})`,
  `${VOR}you(?: are|'re) not (?:chatting|talking|speaking) (?:with|to) an? (?:real |live )?(?:human|person)(?: being)?,? but ${ARTIKEL} ${ADJ}${KI_ANGABE}`,
  `${VOR}(?:chat|talk|speak) (?:with|to) ${ARTIKEL} ${ADJ}${KI_BOT}`,
  `${VOR}ask (?:our|the|this) ${ADJ}${KI_BOT}`,
  // Der Chat selbst: „Unser Chat ist KI-gestützt“, „Im Chat antwortet eine KI“
  `${CHAT} (?:wird|ist|nutzt|verwendet|basiert|läuft|arbeitet|antwortet|schreibt|hilft|unterstützt|berät|is|uses|runs|relies) ${BINDEWORT}${KI_ANGABE}`,
  `${VOR}hier (?:antwortet|schreibt) ${BINDEWORT}${KI_ANGABE}`,
  // Die Antworten
  `${VOR}(?:(?:chat-?)?antworten|answers|responses|replies)(?: (?:im|in diesem|in unserem|in this|in the|in our|from this|from our) (?:live-?)?(?:chat-?bot|chat|assistenten|assistant|bot))? (?:werden|sind|stammen|kommen|are|come from) ${BINDEWORT}${KI_ANGABE}`,
  `${KI}[- ](?:generierte|erzeugte|generated)n? (?:chat-?)?(?:antworten|answers|responses|replies)`,
  // Der Assistent stellt sich vor
  `${VOR}(?:ich bin|I am|I'm) (?:(?:eine?|Ihre?|deine?|der|die|an?|your|the) )?${ADJ}${KI_ANGABE}`,
  `${VOR}(?:dies|das|this) (?:ist|is) (?:ein|an) ${ADJ}${KI_BOT}`,
  `${VOR}(?:unsere|diese|our) ${ADJ}${KI_ANGABE} (?:beantwortet|antwortet|answers)`,
  `${VOR}(?:unser|dieser|our|this) ${ADJ}${KI_BOT} (?:beantwortet|antwortet|answers|responds|(?:kann|can|may)\\b[^\\n]{0,30} (?:Fehler|irren|mistakes|errors))`,
].map((muster) => new RegExp(muster, 'giu'));

const KI_WORT = new RegExp(KI, 'iu');
// Jede Verneinung im Satz macht die Angabe unklar, egal worauf sie sich bezieht. Einzige Ausnahme ist die
// übliche Formel „nicht mit einem Menschen, sondern mit einer KI“.
const VERNEINUNG = /(?<![\p{L}-])(?:nicht|nie|niemals|nirgends|weder|ohne|kein(?:e[nmrs]?|erlei)?|not|never|no|none|neither|without|cannot|\p{L}+n't)(?![\p{L}])/iu;
const KEIN_MENSCH = new RegExp(
  `(?<![\\p{L}-])(?:nicht mit (?:einem |einer )?(?:echten |realen )?(?:Menschen|Person|Mitarbeiter(?:in)?),? sondern|not (?:\\p{L}+ )?(?:with|to) an? (?:real |live )?(?:human|person)(?: being)?,? but) (?=${MIT_KI}|${ARTIKEL} ${ADJ}${KI_ANGABE})`, 'giu');
// Zitate dürfen über Zeilen gehen. Einfache Anführungszeichen zählen nur paarweise am Wortrand, sonst sind es
// Apostrophe. Gefundene Zitate kommen auf eine Zeile und bekommen eine Marke, die im Auszug wieder entfällt.
const MARKE = '\ue000';
const ZITATE = /[„“"«»][^„“”"«»]{0,600}[“”"«»]|(?<![\p{L}\p{N}])['‚‘](?=[\p{L}\p{N}])(?:[^'‚‘’]|(?<=\p{L})['’](?=\p{L})){0,600}['‘’](?![\p{L}\p{N}])/gu;
const ZITAT = /["„“”«»\ue000]/;
// Satzzeichen in Abkürzungen und vor einem schließenden Anführungszeichen beenden keinen Satz. Sie werden
// zum Trennen ersetzt und im Zitat wiederhergestellt.
const ABKUERZUNG = /(?<![\p{L}\p{N}])(?:z\. ?B|d\. ?h|u\. ?a|i\. ?d\. ?R|bzw|inkl|ggf|evtl|ca|vgl|e\. ?g|i\. ?e)\./giu;
// „usw.“ kann einen Satz beenden: Es trennt nur nicht, wenn es klein weitergeht.
const USW = /(?<![\p{L}\p{N}])(?:usw|etc)\.(?=[,;)]| \p{Ll})/gu;
const VOR_ZITATENDE = /[.!?]{1,3}(?=["“”»'])/g;
const ERSATZ = { '.': '\u2024', '!': '\ufe57', '?': '\ufe56' };
const schuetze = (s) => s.replace(/[.!?]/g, (z) => ERSATZ[z]);
const stelleHer = (s) => s.replaceAll(MARKE, '').replaceAll(ERSATZ['.'], '.').replaceAll(ERSATZ['!'], '!').replaceAll(ERSATZ['?'], '?');
const istVerneint = (satz) => VERNEINUNG.test(satz.replace(KEIN_MENSCH, ''));

const GANZ = 400;
const UMFELD = 60;
const MAX_STELLE = 90;

/** Der ganze Satz, bei Überlänge die Fundstelle mit etwas Umfeld, damit auch ein sehr langer „Satz“ (Menüs ohne Punkt) lesbar bleibt. */
function auszug(satz, start, ende) {
  if (satz.length <= GANZ) return satz.trim();
  const von = start > UMFELD ? satz.indexOf(' ', start - UMFELD) + 1 : 0;
  const grenze = Math.min(ende, start + MAX_STELLE) + UMFELD;
  const bis = grenze < satz.length ? satz.lastIndexOf(' ', grenze) : satz.length;
  return `${von ? '… ' : ''}${satz.slice(von, bis).trim()}${bis < satz.length ? ' …' : ''}`;
}

/**
 * Sucht im sichtbaren Text eine Aussage über KI im Chat, im Assistenten oder im Gespräch.
 * null = nichts gefunden, klar = Aussage. Steht sie in einer Frage, neben einer Verneinung oder
 * einem Zitat, ist sie nicht klar: Was gemeint ist, lässt sich an Wörtern nicht sicher ablesen, das entscheidet der Leser.
 */
export function findeKiAngabe(text) {
  const saetze = normalisiereText(text).replaceAll(MARKE, '')
    .replace(ZITATE, (z) => MARKE + z.replaceAll('\n', ' ')).replace(/[’‘]/g, "'")
    .replace(ABKUERZUNG, schuetze).replace(USW, schuetze).replace(VOR_ZITATENDE, schuetze)
    // Ein Zitat kann mehrere Sätze umfassen und davor oder danach zurückgenommen werden: Absatz ganz lassen.
    .split('\n').flatMap((absatz) => (ZITAT.test(absatz) ? [absatz] : absatz.match(/[^.!?]+[.!?]*/g) || []));
  let unklar = null;
  for (const satz of saetze) {
    if (!KI_WORT.test(satz)) continue;
    const klar = !/[?\ufe56]/.test(satz) && !istVerneint(satz) && !ZITAT.test(satz);
    for (const re of HINWEISE) {
      for (const m of satz.matchAll(re)) {
        const angabe = { klar, satz: stelleHer(auszug(satz, m.index, m.index + m[0].length)) };
        if (klar) return angabe;
        unklar ??= angabe;
      }
    }
  }
  return unklar;
}

export const kiChatNichtPruefbar = (grund) => nichtPruefbar(ID, BEREICH, KI_CHAT_TITEL, grund);

/** Wertet das Ergebnis von ladeSeite aus. */
export function pruefeKiChat(seite) {
  if (seite.fehler) return kiChatNichtPruefbar(seite.fehler);
  const abfrage = seite.abfrage || (istAbfrageText(seite.titel, seite.text) ? 'Browser-Abfrage' : null);
  if (abfrage) return kiChatNichtPruefbar(abfrageGrund(abfrage));

  const dienste = erkenneChatDienste(seite);
  if (!dienste.length) return ok(ID, BEREICH, 'Kein bekannter Chat-Dienst erkannt');
  const angabe = findeKiAngabe(seite.textVoll ?? seite.text);
  if (angabe?.klar) {
    return ok(ID, BEREICH, 'Möglicher KI-Hinweis im sichtbaren Text der Startseite gefunden',
      `Der Check hat auf Ihrer Startseite ${dienste.join(', ')} erkannt und die Stelle „${angabe.satz}“ im sichtbaren Text gefunden. Der Check kann den Zusammenhang nicht beurteilen. Bitte prüfen Sie, ob die Stelle für diesen Chat gilt und vor Beginn des Chats sichtbar ist.`);
  }
  if (angabe) {
    return befund({
      id: ID, bereich: BEREICH, schwere: 'info', status: 'hinweis',
      titel: 'Chat-Dienst erkannt, KI-Angabe auf der Startseite nicht eindeutig',
      detail: `Der Check hat auf Ihrer Startseite ${dienste.join(', ')} erkannt und den Satz „${angabe.satz}“ gefunden. Er kann die Formulierung nicht sicher deuten. Er kann auch nicht erkennen, ob eine KI oder ein Mensch antwortet.`,
      tipp: 'Prüfen Sie die Stelle auf Ihrer Startseite. Falls eine KI antwortet und das für Ihre Besucher nicht offensichtlich ist, weisen Sie spätestens zu Beginn des Chats mit einer eindeutigen Aussage darauf hin (Art. 50 Abs. 1 und 5 der KI-VO).',
    });
  }
  return befund({
    id: ID, bereich: BEREICH, schwere: 'info', status: 'hinweis',
    titel: 'Chat-Dienst erkannt, kein KI-Hinweis auf der Startseite gefunden',
    detail: `Der Check hat einen Chat-Dienst erkannt (${dienste.join(', ')}) und im sichtbaren Text der Startseite keinen KI-Hinweis gefunden. Er kann weder erkennen, ob eine KI oder ein Mensch antwortet, noch Hinweise im geöffneten Chatfenster erfassen.`,
    tipp: 'Falls eine KI antwortet und das für Ihre Besucher nicht offensichtlich ist, weisen Sie spätestens zu Beginn des Chats darauf hin. Maßgeblich für diese Information ist Art. 50 Abs. 1 und 5 der KI-VO.',
  });
}
