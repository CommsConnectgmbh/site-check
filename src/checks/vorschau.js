// Link-Vorschau (LinkedIn, WhatsApp, Slack, Teams …): og:image, og:title, og:description.
// Gelesen wird das ausgelieferte HTML, denn Vorschau-Dienste führen kein JavaScript aus.
// Das Bild wird nur über den gepinnten, geprüften Abruf geholt und höchstens die ersten
// 64 KB gelesen: genug für Typ und Maße, nie das ganze Bild.
import { abrufen, geliefert, gesamtGroesse, beginntMitMarkup, istSvgDokument } from '../http.js';
import { normalisiere } from '../ziel.js';
import { befund, ok, problem, hinweis, nichtPruefbar } from '../befund.js';
import { botSchutz, abfrageGrund } from '../abfrage.js';
import { entitiesAufloesen } from '../text.js';

export const EMPFOHLEN = { breite: 1200, hoehe: 630 };
const MAX_BILD_BYTES = 65_536;

function attribute(tag) {
  const a = {};
  for (const m of tag.matchAll(/([a-zA-Z:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
    a[m[1].toLowerCase()] = entitiesAufloesen(m[3] ?? m[4] ?? m[5] ?? '').trim();
  }
  return a;
}

/** Liest Open-Graph-Angaben aus HTML (nur <head>-Bereich bzw. die ersten 500 KB). */
export function leseOpenGraph(html) {
  const og = {};
  const kopf = String(html || '').slice(0, 500_000).split(/<\/head\s*>/i)[0];
  for (const m of kopf.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attribute(m[0]);
    const name = (a.property || a.name || '').toLowerCase();
    if (!name || a.content === undefined || a.content === '') continue;
    if (!(name in og)) og[name] = a.content;
  }
  return {
    bild: og['og:image'] || og['og:image:url'] || og['og:image:secure_url'] || null,
    titel: og['og:title'] || null,
    beschreibung: og['og:description'] || null,
    breite: Number(og['og:image:width']) || null,
    hoehe: Number(og['og:image:height']) || null,
  };
}

/** Typ und Maße aus den ersten Bytes eines Bildes (PNG, JPEG, GIF, WebP, AVIF) oder null. */
export function bildMasse(buf) {
  const b = Buffer.from(buf || []);
  if (b.length >= 24 && b.readUInt32BE(0) === 0x89504e47 && b.toString('latin1', 12, 16) === 'IHDR') {
    return { typ: 'PNG', breite: b.readUInt32BE(16), hoehe: b.readUInt32BE(20) };
  }
  if (b.length >= 10 && b.toString('latin1', 0, 4) === 'GIF8') {
    return { typ: 'GIF', breite: b.readUInt16LE(6), hoehe: b.readUInt16LE(8) };
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const marker = b[i + 1];
      if (marker === 0xff) { i++; continue; }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
      const laenge = b.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { typ: 'JPEG', breite: b.readUInt16BE(i + 7), hoehe: b.readUInt16BE(i + 5) };
      }
      i += 2 + laenge;
    }
    return { typ: 'JPEG', breite: null, hoehe: null };
  }
  if (b.length >= 30 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    const chunk = b.toString('latin1', 12, 16);
    if (chunk === 'VP8 ') return { typ: 'WebP', breite: b.readUInt16LE(26) & 0x3fff, hoehe: b.readUInt16LE(28) & 0x3fff };
    if (chunk === 'VP8L') {
      const bits = b.readUInt32LE(21);
      return { typ: 'WebP', breite: (bits & 0x3fff) + 1, hoehe: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (chunk === 'VP8X') return { typ: 'WebP', breite: b.readUIntLE(24, 3) + 1, hoehe: b.readUIntLE(27, 3) + 1 };
    return { typ: 'WebP', breite: null, hoehe: null };
  }
  if (b.length >= 12 && b.toString('latin1', 4, 8) === 'ftyp' && /avif|avis/.test(b.toString('latin1', 8, 12))) {
    const p = b.indexOf('ispe', 0, 'latin1');
    return p > 0 && p + 16 <= b.length ? { typ: 'AVIF', breite: b.readUInt32BE(p + 8), hoehe: b.readUInt32BE(p + 12) } : { typ: 'AVIF', breite: null, hoehe: null };
  }
  // Gleiche Regel wie überall: nur ein echtes SVG-Dokument (Wurzelelement <svg>, nicht <svg-error> o. Ä.).
  if (istSvgDokument(b)) return { typ: 'SVG', breite: null, hoehe: null };
  return null;
}

const info = (id, titel, vorhanden, wert, tipp) => befund({
  id, bereich: 'vorschau', schwere: 'info', status: vorhanden ? 'ok' : 'hinweis', titel: vorhanden ? `${titel} gesetzt` : `${titel} fehlt`,
  detail: vorhanden ? `„${wert.slice(0, 120)}“` : 'Link-Vorschauen greifen dann auf den Seitentitel bzw. einen beliebigen Textausschnitt zurück.',
  tipp: vorhanden ? '' : tipp,
});

/**
 * Prüft die Link-Vorschau. rohHtml: ausgeliefertes HTML; browserHtml: HTML nach JavaScript (optional,
 * nur für den Hinweis, dass Angaben erst per JavaScript entstehen).
 */
export async function pruefeVorschau(seitenUrl, rohHtml, browserHtml = '', { abruf = abrufen } = {}) {
  const b = [];
  const og = leseOpenGraph(rohHtml);
  const ogBrowser = browserHtml ? leseOpenGraph(browserHtml) : {};
  const tippBild = `Ein Bild mit ${EMPFOHLEN.breite}×${EMPFOHLEN.hoehe} px per <meta property="og:image" content="https://…"> direkt im ausgelieferten HTML setzen.`;

  if (!og.bild) {
    b.push(hinweis('og-image', 'vorschau', 'Kein Vorschaubild (og:image)',
      ogBrowser.bild
        ? 'og:image entsteht erst per JavaScript; Link-Vorschauen (LinkedIn, WhatsApp …) führen kein JavaScript aus und sehen es nicht.'
        : 'Beim Teilen des Links erscheint kein oder ein zufälliges Bild.',
      tippBild));
  } else {
    b.push(await pruefeBild(seitenUrl, og, abruf, tippBild));
  }
  b.push(info('og-title', 'og:title', !!og.titel, og.titel || '', 'og:title mit einem prägnanten Seitentitel setzen.'));
  b.push(info('og-description', 'og:description', !!og.beschreibung, og.beschreibung || '', 'og:description mit ein bis zwei Sätzen zum Inhalt setzen.'));
  return b;
}

/** Weitere Bitmap-Formate an ihrer Signatur (ohne Maße). */
export function bitmapSignatur(inhalt) {
  const b = Buffer.isBuffer(inhalt) || inhalt instanceof Uint8Array ? Buffer.from(inhalt.subarray(0, 32)) : Buffer.alloc(0);
  if (b.length < 4) return null;
  const ascii = (von, bis) => b.subarray(von, bis).toString('latin1');
  if (b.length >= 12 && ascii(4, 8) === 'ftyp' && /^(avif|avis|heic|heix|heim|heis|hevc|mif1|msf1)$/.test(ascii(8, 12))) return 'AVIF/HEIF';
  if (ascii(0, 2) === 'BM' && b.length >= 14) return 'BMP';
  if (b[0] === 0 && b[1] === 0 && (b[2] === 1 || b[2] === 2) && b[3] === 0) return 'ICO';
  if ((ascii(0, 4) === 'II*\0') || (b[0] === 0x4d && b[1] === 0x4d && b[2] === 0 && b[3] === 0x2a)) return 'TIFF';
  if ((b[0] === 0xff && b[1] === 0x0a) || (b.length >= 12 && b.readUInt32BE(0) === 12 && ascii(4, 8) === 'JXL ')) return 'JPEG XL';
  return null;
}

async function pruefeBild(seitenUrl, og, abruf, tippBild) {
  const titel = 'Vorschaubild (og:image)';
  const kaputt = (detail) => problem('og-image', 'vorschau', 'niedrig', 'Vorschaubild nicht abrufbar', detail,
    'og:image auf eine öffentlich erreichbare, absolute https-Adresse eines Bildes setzen.');
  let url;
  try {
    url = new URL(og.bild, seitenUrl);
  } catch {
    return kaputt(`og:image ist keine gültige Adresse: ${og.bild.slice(0, 120)}`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return kaputt(`og:image ist keine http(s)-Adresse (${url.protocol}).`);
  try {
    normalisiere(url.href); // gleiche Zielregeln wie für die Seite selbst (keine IPs, Ports, lokalen Namen)
  } catch (e) {
    return kaputt(`${url.href.slice(0, 160)} wird nicht abgerufen: ${e.message}`);
  }
  const r = await abruf(url.href, { maxBytes: MAX_BILD_BYTES, zeitlimitMs: 10_000, binaer: true, kopfzeilen: { accept: 'image/*,*/*;q=0.5' } });
  if (!r.ok) return kaputt(`${url.href.slice(0, 160)} nicht erreichbar (${r.fehler}).`);
  if (botSchutz(r)) return nichtPruefbar('og-image', 'vorschau', titel, `${abfrageGrund(botSchutz(r))} Link-Vorschauen scheitern daran vermutlich ebenso.`);
  if (!geliefert(r)) return kaputt(`${url.href.slice(0, 160)} antwortet mit Status ${r.status}.`);

  const typHeader = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const masse = bildMasse(r.text);
  // Ohne erkennbare Bildsignatur: Bild nur, wenn der Typ ein Bild nennt und der Inhalt nicht mit
  // Markup beginnt (Ausnahme: als SVG deklariert, das ist selbst Markup).
  // Bild ist nur, was an seiner Signatur als Bild erkannt wird: bildMasse (PNG/JPEG/GIF/WebP und
  // echte SVG-Dokumente mit Wurzel <svg>) oder weitere Bitmap-Formate (AVIF/HEIC, BMP, ICO, TIFF,
  // JPEG XL). Ohne Signatur ist ein Inhalt nie ein Bild, egal welcher Typ im Header steht
  // (z. B. „Not Found“ als image/png oder image/svg+xml).
  const markup = !masse && beginntMitMarkup(r.text);
  const weitereSignatur = !masse ? bitmapSignatur(r.text) : null;
  if (!masse && !weitereSignatur) {
    return problem('og-image', 'vorschau', 'niedrig', 'Vorschaubild ist kein Bild',
      markup
        ? `${url.href.slice(0, 160)} liefert eine HTML-Seite statt eines Bildes (z. B. eine Fehlerseite).`
        : `${url.href.slice(0, 160)} liefert ${typHeader ? `${typHeader}, aber keinen Bildinhalt` : 'keinen Inhaltstyp und keinen Bildinhalt'}.`, 'og:image auf eine Bilddatei (JPEG, PNG oder WebP) zeigen lassen.');
  }
  const breite = masse?.breite || og.breite;
  const hoehe = masse?.hoehe || og.hoehe;
  const groesse = gesamtGroesse(r.headers);
  const teile = [
    masse?.typ || weitereSignatur || typHeader,
    breite && hoehe ? `${breite}×${hoehe} px${masse?.breite ? '' : ' (laut og:image:width/height)'}` : 'Maße nicht ermittelbar',
    groesse ? `${Math.round(groesse / 1024)} KB` : null,
  ].filter(Boolean);
  const detail = `${url.href.slice(0, 160)} (${teile.join(', ')})`;
  if (breite && hoehe && (breite < EMPFOHLEN.breite || hoehe < EMPFOHLEN.hoehe)) {
    return hinweis('og-image', 'vorschau', 'Vorschaubild kleiner als empfohlen', `${detail}; empfohlen sind ${EMPFOHLEN.breite}×${EMPFOHLEN.hoehe} px.`, tippBild);
  }
  return ok('og-image', 'vorschau', 'Vorschaubild (og:image) erreichbar', detail);
}
