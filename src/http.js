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
        headers: { 'user-agent': USER_AGENT, accept: '*/*', ...kopfzeilen },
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
        while (gelesen < maxBytes) {
          const { done, value } = await reader.read();
          if (done) break;
          teile.push(value);
          gelesen += value.length;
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
