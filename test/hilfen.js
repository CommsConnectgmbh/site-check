// Gemeinsame Test-Hilfen: ein lokaler Testserver, der mehrere "öffentliche" Hosts
// (*.test) spielt, und ein Abruf-Adapter mit derselben Ergebnisform wie abrufen().
// Die Tests sprechen nie mit externen Seiten.
import http from 'node:http';

/**
 * Startet einen Server auf 127.0.0.1. handler(req, res, { host, pfad }) beantwortet die Anfrage.
 * Zählt gleichzeitig laufende Anfragen pro Host und hält die Startzeiten fest.
 */
export async function starteServer(handler) {
  const stat = { aktiv: new Map(), maxAktiv: new Map(), starts: [], anfragen: [] };
  const server = http.createServer(async (req, res) => {
    const host = req.headers['x-test-host'] || 'unbekannt';
    const pfad = req.url;
    stat.anfragen.push(`${host}${pfad}`);
    stat.starts.push({ host, pfad, t: Date.now() });
    const n = (stat.aktiv.get(host) || 0) + 1;
    stat.aktiv.set(host, n);
    stat.maxAktiv.set(host, Math.max(stat.maxAktiv.get(host) || 0, n));
    res.on('close', () => stat.aktiv.set(host, stat.aktiv.get(host) - 1));
    try {
      await handler(req, res, { host, pfad });
    } catch (e) {
      if (!res.headersSent) res.writeHead(500);
      res.end(String(e));
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  return {
    port,
    stat,
    abruf: abrufUeber(port),
    schliessen: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }),
  };
}

/** Abruf-Adapter: https://<host>/<pfad> wird an den lokalen Testserver geleitet. */
export function abrufUeber(port) {
  return async (href, { methode = 'GET', maxBytes = 2_000_000, zeitlimitMs = 10_000, folgen = true, kopfzeilen = {}, koerper, binaer = false, signal } = {}) => {
    let aktuell = new URL(href);
    const kette = [];
    for (let i = 0; i <= 5; i++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), zeitlimitMs);
      signal?.addEventListener('abort', () => ctrl.abort(), { once: true });
      let res;
      try {
        res = await fetch(`http://127.0.0.1:${port}${aktuell.pathname}${aktuell.search}`, {
          method: methode, redirect: 'manual', signal: ctrl.signal, body: koerper,
          headers: { ...kopfzeilen, 'x-test-host': aktuell.hostname, 'x-test-schema': aktuell.protocol },
        });
      } catch (e) {
        clearTimeout(timer);
        return { ok: false, fehler: signal?.aborted ? 'Abgebrochen' : 'Zeitüberschreitung', url: aktuell.href, kette };
      }
      kette.push({ url: aktuell.href, status: res.status });
      const ort = res.headers.get('location');
      if (folgen && res.status >= 300 && res.status < 400 && ort) {
        clearTimeout(timer);
        await res.body?.cancel().catch(() => {});
        aktuell = new URL(ort, aktuell);
        continue;
      }
      let roh = Buffer.alloc(0);
      if (methode !== 'HEAD' && res.body) {
        try { roh = Buffer.from(await res.arrayBuffer()).subarray(0, maxBytes); } catch { /* Abbruch */ }
      }
      clearTimeout(timer);
      return { ok: true, status: res.status, headers: res.headers, text: binaer ? roh : roh.toString('utf8'), url: aktuell.href, kette };
    }
    return { ok: false, fehler: 'Zu viele Weiterleitungen', url: aktuell.href, kette };
  };
}

/** Feste Testumgebung für pruefe(): öffentliche Schein-IP, gültiges Schein-Zertifikat, kleine Drosselung. */
export function testOptionen(server, extra = {}) {
  return {
    abruf: server.abruf,
    aufloeser: async () => [{ address: '93.184.216.34' }],
    zertifikat: async () => ({ cert: { valid_to: new Date(Date.now() + 90 * 86_400_000).toUTCString() }, autorisiert: true, protokoll: 'TLSv1.3' }),
    drosselung: { gleichzeitig: 2, abstandMs: 20 },
    gesamtMs: 40_000,
    ...extra,
  };
}

export const warte = (ms) => new Promise((r) => setTimeout(r, ms));
