// HTTP-Abruf mit Zeitlimit, Größenlimit und Zielprüfung bei jeder Weiterleitung.
// Jede Verbindung wird auf die zuvor geprüfte IP-Adresse festgelegt (kein zweites
// DNS-Auflösen), damit eine Domain nicht zwischen Prüfung und Abruf auf eine
// interne Adresse umschalten kann (DNS-Rebinding).
import { Agent, fetch as undiciFetch } from 'undici';
import { normalisiere, pruefeAufloesung } from './ziel.js';

/** DNS-Lookup, der für genau diesen Host nur die geprüfte Adresse liefert. */
export function gepinnterLookup(hostname, adresse) {
  const family = adresse.includes(':') ? 6 : 4;
  return (host, opts, cb) => {
    if (host !== hostname) return cb(new Error(`Unerwarteter Host ${host}`));
    if (opts && opts.all) return cb(null, [{ address: adresse, family }]);
    return cb(null, adresse, family);
  };
}

/** Agent, der für genau diesen Host nur die geprüfte Adresse verwendet. */
export function gepinnterAgent(hostname, adresse) {
  return new Agent({ connect: { lookup: gepinnterLookup(hostname, adresse) } });
}

/**
 * Gilt eine Antwort als geliefert? Kleine Abrufe senden einen Range-Kopf (nur den Anfang lesen);
 * Server antworten dann mit 206 statt 200. Manche Hoster (z. B. Vercel) liefern so sogar
 * Fehlerseiten mit 206 aus. Der Status allein trennt also nicht „da“ von „fehlt“: Wer 200/206
 * als geliefert wertet, muss zusätzlich den Inhalt prüfen.
 */
export const geliefert = (r) => !!r?.ok && (r.status === 200 || r.status === 206);

/**
 * Gesamtgröße einer Antwort in Bytes. Bei Content-Range („bytes 0-511/12345“) zählt nur die
 * Gesamtangabe; ist sie unbekannt („/*“) oder ungültig, ist die Größe unbekannt (null), denn
 * Content-Length beschreibt dann nur den Teil. Ohne Content-Range gilt Content-Length.
 */
export function gesamtGroesse(headers) {
  const bereich = headers?.get?.('content-range');
  if (bereich != null) {
    const m = String(bereich).trim().match(/^bytes\s+\d+-\d+\/(\d+)$/i);
    return m ? Number(m[1]) : null;
  }
  return Number(headers?.get?.('content-length')) || null;
}

/**
 * Beginnt ein Inhalt mit Markup („<“ nach Leerraum/BOM)? Dann ist er weder eine security.txt
 * (Klartext nach RFC 9116) noch ein Bitmap-Bild (PNG/JPEG/GIF/WebP beginnen binär), sondern
 * z. B. eine HTML-Fehlerseite, auch mit vorangestellten Kommentaren beliebiger Länge.
 * Tags weiter hinten (etwa in einem #-Kommentar einer security.txt) zählen bewusst nicht.
 */
export function beginntMitMarkup(inhalt) {
  const text = Buffer.isBuffer(inhalt) || inhalt instanceof Uint8Array ? Buffer.from(inhalt).toString('latin1') : String(inhalt || '');
  // Erstes Zeichen nach beliebig viel Leerraum/BOM (der Inhalt ist durch maxBytes begrenzt).
  const m = text.match(/^(?:\s|\uFEFF|\u00EF\u00BB\u00BF)*([\s\S])/);
  return !!m && m[1] === '<';
}

/** Beginnt ein Inhalt mit Markup, das kein PHP-Quelltext ist (z. B. eine HTML-Fehlerseite)? */
export const beginntMitHtmlMarkup = (inhalt) => beginntMitMarkup(inhalt)
  && !/^(?:\s|\uFEFF|\u00EF\u00BB\u00BF)*<\?php/i.test(Buffer.isBuffer(inhalt) ? Buffer.from(inhalt).toString('latin1') : String(inhalt || ''));

/**
 * Ist der Inhalt ein SVG-Dokument? Das Wurzelelement muss <svg> sein; davor sind nur Leerraum/BOM,
 * XML-Deklaration und Processing Instructions, Kommentare und ein SVG-Doctype erlaubt. Eine HTML-Seite mit eingebettetem
 * SVG-Icon ist damit kein SVG-Dokument.
 */
export function istSvgDokument(inhalt) {
  let t = Buffer.isBuffer(inhalt) || inhalt instanceof Uint8Array ? Buffer.from(inhalt).toString('utf8') : String(inhalt || '');
  t = t.replace(/^\uFEFF/, '');
  for (;;) {
    const vorher = t;
    t = t.replace(/^\s+/, '')
      .replace(/^<\?[A-Za-z_][\s\S]*?\?>/, '') // XML-Deklaration und andere Processing Instructions
      .replace(/^<!--[\s\S]*?-->/, '')
      // Doctype auch mit internem Subset ([...] darf „>“ enthalten)
      .replace(/^<!DOCTYPE\s+svg\b(?:[^>\[]|\[[^\]]*\])*>/i, '');
    if (t === vorher) break;
  }
  return /^<svg[\s>\/]/i.test(t);
}

/** Enthält der Anfang Steuerbytes (wie jedes Bitmap-Format), ist der Inhalt binär und kein Klartext. */
export function siehtBinaerAus(inhalt) {
  const b = Buffer.isBuffer(inhalt) || inhalt instanceof Uint8Array ? Buffer.from(inhalt.subarray(0, 512)) : Buffer.from(String(inhalt || '').slice(0, 512), 'utf8');
  for (const x of b) if (x < 0x09 || (x > 0x0d && x < 0x20) || x === 0x7f) return true;
  return false;
}

export const USER_AGENT = 'Mozilla/5.0 (compatible; site-check/0.1; +https://github.com/CommsConnectgmbh/site-check)';
const MAX_WEITERLEITUNGEN = 5;

/**
 * Ruft eine URL ab, folgt Weiterleitungen selbst (jede wird neu geprüft)
 * und liest höchstens maxBytes vom Inhalt.
 */
/**
 * hostErlaubt(host): optionale Sperrprüfung (z. B. Widerspruch eines Betreibers), gilt für
 * jede Station einer Weiterleitungskette und wird VOR der DNS-Auflösung geprüft.
 * verbinde(host, adresse): liefert den Dispatcher; Standard ist der auf die geprüfte
 * Adresse gepinnte Agent. Nur Tests ersetzen ihn (lokaler Server statt Internet).
 */
export async function abrufen(url, { methode = 'GET', maxBytes = 2_000_000, zeitlimitMs = 10_000, folgen = true, aufloeser, kopfzeilen = {}, koerper, binaer = false, signal, hostErlaubt, verbinde = gepinnterAgent } = {}) {
  let aktuell = typeof url === 'string' ? new URL(url) : url;
  const kette = [];
  // Rein passiv: nur lesende Methoden, nie ein Anfrage-Körper.
  if (methode !== 'GET' && methode !== 'HEAD') {
    return { ok: false, fehler: `Methode ${methode} nicht erlaubt (nur lesende Abrufe).`, url: aktuell.href, kette };
  }
  koerper = undefined;
  for (let i = 0; i <= MAX_WEITERLEITUNGEN; i++) {
    let adressen;
    if (hostErlaubt && !hostErlaubt(aktuell.hostname)) {
      return { ok: false, fehler: 'Ziel für Prüfungen gesperrt.', gesperrt: true, url: aktuell.href, kette };
    }
    try {
      normalisiere(aktuell.href);
      adressen = await pruefeAufloesung(aktuell.hostname, aufloeser);
    } catch (e) {
      return { ok: false, fehler: e.message, url: aktuell.href, kette };
    }
    const agent = verbinde(aktuell.hostname, adressen[0]);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), zeitlimitMs);
    // Externer Abbruch (z. B. Prüf-Browser geschlossen) beendet auch diesen Abruf.
    const abbruch = () => ctrl.abort();
    if (signal?.aborted) ctrl.abort();
    signal?.addEventListener('abort', abbruch, { once: true });
    const ende = () => { clearTimeout(timer); signal?.removeEventListener('abort', abbruch); agent.close().catch(() => {}); };
    let res;
    try {
      res = await undiciFetch(aktuell, {
        method: methode,
        redirect: 'manual',
        signal: ctrl.signal,
        dispatcher: agent,
        // Kleine Limits (Datei-Proben): Server bitten, nur den Anfang zu senden.
        headers: { 'user-agent': USER_AGENT, accept: '*/*', ...(maxBytes <= 65_536 && methode === 'GET' ? { range: `bytes=0-${maxBytes - 1}` } : {}), ...kopfzeilen },
        body: koerper,
      });
    } catch (e) {
      ende();
      const fehler = signal?.aborted ? 'Abgebrochen' : e.name === 'AbortError' ? 'Zeitüberschreitung' : (e.cause?.code || e.message);
      return { ok: false, fehler, url: aktuell.href, kette };
    }
    kette.push({ url: aktuell.href, status: res.status });
    const ort = res.headers.get('location');
    if (folgen && res.status >= 300 && res.status < 400 && ort) {
      await res.body?.cancel().catch(() => {});
      ende();
      aktuell = new URL(ort, aktuell);
      continue;
    }
    let text = '';
    if (methode !== 'HEAD' && res.body) {
      const reader = res.body.getReader();
      const teile = [];
      let gelesen = 0;
      try {
        // Nur bis maxBytes behalten; danach sofort abbrechen (finally: cancel schließt die Verbindung).
        while (gelesen < maxBytes) {
          const { done, value } = await reader.read();
          if (done) break;
          const rest = maxBytes - gelesen;
          const teil = value.length > rest ? value.subarray(0, rest) : value;
          teile.push(teil);
          gelesen += teil.length;
        }
      } catch {
        // Abbruch durch Zeitlimit: Gelesenes behalten
      } finally {
        reader.cancel().catch(() => {});
      }
      const roh = Buffer.concat(teile.map((t) => Buffer.from(t))).subarray(0, maxBytes);
      text = binaer ? roh : roh.toString('utf8');
    }
    ende();
    return { ok: true, status: res.status, headers: res.headers, text, url: aktuell.href, kette };
  }
  return { ok: false, fehler: 'Zu viele Weiterleitungen', url: aktuell.href, kette };
}
