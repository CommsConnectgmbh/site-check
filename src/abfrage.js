// Erkennung von Bot-Abfragen (Vercel Security Checkpoint, Cloudflare Challenge u. Ä.).
// Eine Abfrageseite ist nicht die echte Seite: Ihre Header, ihr Inhalt und ihr Status
// dürfen nie als Prüfergebnis gewertet werden. Alle Prüfungen, die eine Antwort
// auswerten, fragen deshalb zuerst botSchutz().

export const ABFRAGE_TEXT = /Vercel Security Checkpoint|Vercel Sicherheitskontrollpunkt|Just a moment\.\.\.|Checking your browser|Attention Required! \| Cloudflare|DDoS-Guard/i;
const ABFRAGE_ROH = /Vercel Security Checkpoint|Vercel Sicherheitskontrollpunkt|Just a moment\.\.\.|cf-chl-|Attention Required! \| Cloudflare|DDoS-Guard|Checking your browser/i;

function textAnfang(text, max = 50_000) {
  if (!text) return '';
  if (Buffer.isBuffer(text) || text instanceof Uint8Array) return Buffer.from(text.subarray(0, max)).toString('utf8');
  return String(text).slice(0, max);
}

/**
 * Erkennt eine Bot-Abfrage an einer Antwort { status, headers, text }.
 * Liefert den Anbieter ('Vercel', 'Cloudflare', 'Browser-Abfrage') oder null.
 */
export function botSchutz(antwort) {
  if (!antwort || antwort.ok === false || !antwort.headers) return null;
  const h = antwort.headers;
  if (/challenge/i.test(h.get('x-vercel-mitigated') || '')) return 'Vercel';
  if (/challenge/i.test(h.get('cf-mitigated') || '')) return 'Cloudflare';
  const text = textAnfang(antwort.text);
  if (!text) return null;
  // Typische Statuscodes der Abfrageseiten: Kennzeichen irgendwo im Text genügt.
  if ([403, 429, 503].includes(antwort.status) && ABFRAGE_ROH.test(text)) return 'Browser-Abfrage';
  // Sonst nur, wenn der Seitentitel selbst die Abfrage ist (kein Fehlalarm bei Artikeln über Vercel).
  const titel = text.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '';
  if (ABFRAGE_TEXT.test(titel)) return 'Browser-Abfrage';
  return null;
}

/** Abfrage im bereits gerenderten Text einer Seite (Titel und Seitenanfang). */
export function istAbfrageText(titel, text) {
  return ABFRAGE_TEXT.test(`${titel || ''}\n${String(text || '').slice(0, 3000)}`);
}

export const abfrageGrund = (anbieter) => `Bot-Schutz (${anbieter}) hat statt der echten Seite eine Abfrageseite geliefert; deren Antwort wird nicht gewertet.`;

/** Grund, warum die vom Prüf-Browser geladene Seite nicht ausgewertet werden kann, sonst null. */
export function seitenGrund(seite) {
  if (seite.fehler) return seite.fehler;
  const abfrage = seite.abfrage || (istAbfrageText(seite.titel, seite.text) ? 'Browser-Abfrage' : null);
  return abfrage ? abfrageGrund(abfrage) : null;
}
