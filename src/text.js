// Sichtbarer, normalisierter Text aus HTML bzw. aus dem Prüf-Browser.
// Ziel: derselbe Text, den ein Besucher liest. Inline-Elemente (<span>, <strong> …) trennen
// keine Wörter, Block-Elemente beginnen eine neue Zeile, Entities werden aufgelöst,
// weiche Trennstriche und Null-Breite-Zeichen verschwinden.

const BENANNT = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", commat: '@', shy: '',
  auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß',
  eacute: 'é', egrave: 'è', aacute: 'á', agrave: 'à', ccedil: 'ç', euml: 'ë', iuml: 'ï', oslash: 'ø', aring: 'å',
  sect: '§', copy: '©', reg: '®', euro: '€', middot: '·', hellip: '…', ndash: '–', mdash: '—',
  bdquo: '„', ldquo: '“', rdquo: '”', sbquo: '‚', lsquo: '‘', rsquo: '’', laquo: '«', raquo: '»',
  thinsp: ' ', ensp: ' ', emsp: ' ', zwnj: '', zwj: '', lrm: '', rlm: '', period: '.', colon: ':', num: '#',
};

export function entitiesAufloesen(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m; } catch { return m; }
    }
    return BENANNT[e] ?? BENANNT[e.toLowerCase()] ?? m;
  });
}

/** Normalisiert sichtbaren Text: NFC, Leerzeichen-Varianten, unsichtbare Zeichen, Zeilen. */
export function normalisiereText(text) {
  return String(text ?? '')
    .normalize('NFC')
    .replace(/[­​-‍⁠﻿]/g, '')          // weicher Trennstrich, Null-Breite
    .replace(/[  -   　\t\f\v]/g, ' ') // geschützte und schmale Leerzeichen, Tabs
    .replace(/\r\n?/g, '\n')
    .replace(/ +/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

const INLINE = 'a|abbr|b|bdi|bdo|cite|code|data|dfn|em|font|i|kbd|mark|q|s|samp|small|span|strong|sub|sup|time|u|var|wbr|nobr';
const BLOCK = 'br|p|div|li|h[1-6]|tr|td|th|dt|dd|section|article|header|footer|address|table|thead|tbody|ul|ol|dl|nav|main|aside|blockquote|pre|hr|figure|figcaption|form|fieldset|legend|caption';

// Beliebige Seiten dürfen den Check nicht ausbremsen: Fehlt das schließende Zeichen, sucht ein regulärer Ausdruck
// von jedem Anfang aus bis zum Textende (quadratischer Aufwand). Hinter dem letzten Schluss gibt es keinen Treffer.
const bisLetztes = (s, schluss, ersetze) => {
  const ende = s.lastIndexOf(schluss) + schluss.length;
  return ende < schluss.length ? s : ersetze(s.slice(0, ende)) + s.slice(ende);
};

/** Ersetzt script, style, noscript, template und svg samt Inhalt durch ein Leerzeichen. */
function ohneUnsichtbare(s) {
  const auf = /<(script|style|noscript|template|svg)\b/gi;
  const zu = {}; // je Element die Suche nach dem Schluss; null, sobald keiner mehr folgt
  let text = '';
  let ab = 0;
  for (let m; (m = auf.exec(s));) {
    const name = m[1].toLowerCase();
    if (zu[name] === null) continue;
    zu[name] ??= new RegExp(`</${name}\\s*>`, 'gi');
    zu[name].lastIndex = auf.lastIndex;
    if (!zu[name].exec(s)) { zu[name] = null; continue; }
    text += `${s.slice(ab, m.index)} `;
    ab = auf.lastIndex = zu[name].lastIndex;
  }
  return text + s.slice(ab);
}

const INLINE_TAG = new RegExp(`<\\/?(?:${INLINE})\\b[^>]*>`, 'gi');
const BLOCK_TAG = new RegExp(`<\\/?(?:${BLOCK})\\b[^>]*>`, 'gi');

export function htmlZuText(html) {
  let s = bisLetztes(String(html ?? ''), '-->', (t) => t.replace(/<!--[\s\S]*?-->/g, ''));
  // Zeilenumbrüche im Quelltext sind nur Leerraum; Zeilen entstehen durch Block-Elemente.
  s = ohneUnsichtbare(s).replace(/\s+/g, ' ');
  s = bisLetztes(s, '>', (t) => t.replace(INLINE_TAG, ''));
  s = bisLetztes(s, '>', (t) => t.replace(BLOCK_TAG, '\n'));
  s = bisLetztes(s, '>', (t) => t.replace(/<[^>]+>/g, ' '));
  return normalisiereText(entitiesAufloesen(s));
}

/**
 * Links aus rohem HTML als { href, html }, für Seiten, die der Prüf-Browser nicht laden konnte. Entspricht
 * <a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>, aber mit linearem Aufwand: Jeder Abschnitt bis zum nächsten
 * „>“ wird nur einmal nach Adressen durchsucht. Die Adresse selbst darf ein „>“ enthalten.
 */
export function linksAusHtml(html) {
  const s = String(html ?? '');
  const links = [];
  const auf = /<a\b/gi;
  const zitat = /["']/g;
  const zu = /<\/a>/gi;
  let letztesZu = -1; // im Original gesucht: Kleinschreibung kann den Text verlängern (İ)
  for (const m of s.matchAll(zu)) letztesZu = m.index;
  for (let m; (m = auf.exec(s)) && m.index < letztesZu;) {
    const abschnitt = s.indexOf('>', auf.lastIndex);
    if (abschnitt < 0) break;
    let treffer = null;
    let tagEnde = -1;
    for (const h of s.slice(auf.lastIndex, abschnitt).matchAll(/href=["']/gi)) {
      const von = auf.lastIndex + h.index + h[0].length;
      zitat.lastIndex = von;
      const bis = zitat.exec(s)?.index ?? -1;
      if (bis <= von) continue;
      if (tagEnde < bis) tagEnde = s.indexOf('>', bis);
      if (tagEnde < 0) break;
      if (tagEnde < letztesZu) treffer = { href: s.slice(von, bis), ab: tagEnde + 1 };
    }
    if (!treffer) { auf.lastIndex = abschnitt + 1; continue; }
    zu.lastIndex = treffer.ab;
    links.push({ href: treffer.href, html: s.slice(treffer.ab, zu.exec(s).index) });
    auf.lastIndex = zu.lastIndex;
  }
  return links;
}
