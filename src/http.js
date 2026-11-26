// HTTP-Abruf mit Zeitlimit, Größenlimit und Zielprüfung bei jeder Weiterleitung.
import { pruefeZiel } from './ziel.js';

export const USER_AGENT = 'Mozilla/5.0 (compatible; SicherheitsCheck/0.1; +https://comms-connect.de/sicherheits-check)';
const MAX_WEITERLEITUNGEN = 5;

/**
 * Ruft eine URL ab, folgt Weiterleitungen selbst (jede wird neu geprüft)
 * und liest höchstens maxBytes vom Inhalt.
 */
export async function abrufen(url, { methode = 'GET', maxBytes = 2_000_000, zeitlimitMs = 10_000, folgen = true, aufloeser } = {}) {
  let aktuell = typeof url === 'string' ? new URL(url) : url;
  const kette = [];
  for (let i = 0; i <= MAX_WEITERLEITUNGEN; i++) {
    await pruefeZiel(aktuell.href, aufloeser);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), zeitlimitMs);
    let res;
    try {
      res = await fetch(aktuell, {
        method: methode,
        redirect: 'manual',
        signal: ctrl.signal,
        headers: { 'user-agent': USER_AGENT, accept: '*/*' },
      });
    } catch (e) {
      clearTimeout(timer);
      return { ok: false, fehler: e.name === 'AbortError' ? 'Zeitüberschreitung' : (e.cause?.code || e.message), url: aktuell.href, kette };
    }
    kette.push({ url: aktuell.href, status: res.status });
    const ort = res.headers.get('location');
    if (folgen && res.status >= 300 && res.status < 400 && ort) {
      clearTimeout(timer);
      res.body?.cancel().catch(() => {});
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
      text = Buffer.concat(teile.map((t) => Buffer.from(t))).subarray(0, maxBytes).toString('utf8');
    }
    clearTimeout(timer);
    return { ok: true, status: res.status, headers: res.headers, text, url: aktuell.href, kette };
  }
  return { ok: false, fehler: 'Zu viele Weiterleitungen', url: aktuell.href, kette };
}
