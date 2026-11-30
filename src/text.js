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

export function htmlZuText(html) {
  const ohne = String(html ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    // Zeilenumbrüche im Quelltext sind nur Leerraum; Zeilen entstehen durch Block-Elemente.
    .replace(/\s+/g, ' ')
    .replace(new RegExp(`<\\/?(?:${INLINE})\\b[^>]*>`, 'gi'), '')
    .replace(new RegExp(`<\\/?(?:${BLOCK})\\b[^>]*>`, 'gi'), '\n')
    .replace(/<[^>]+>/g, ' ');
  return normalisiereText(entitiesAufloesen(ohne));
}
