// Drosselung pro Host: höchstens `gleichzeitig` laufende Anfragen an denselben Host
// und mindestens `abstandMs` zwischen zwei Anfragestarts. Viele parallele Abrufe
// lösen bei Vercel, Cloudflare & Co. sonst selbst die Bot-Abfrage aus.
// Das Warten auf einen Platz ist begrenzt (`maxWarteMs`) und per AbortSignal
// abbrechbar, damit die harten Zeitlimits der Prüfung erhalten bleiben.

const schlaf = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(signal.reason ?? new Error('abgebrochen'));
  const t = setTimeout(() => { signal?.removeEventListener('abort', ab); resolve(); }, ms);
  const ab = () => { clearTimeout(t); reject(signal.reason ?? new Error('abgebrochen')); };
  signal?.addEventListener('abort', ab, { once: true });
});

export class WarteFehler extends Error {}

export function erzeugeDrossel({ gleichzeitig = 2, abstandMs = 150, maxWarteMs = 45_000 } = {}) {
  const hosts = new Map();
  const zustand = (host) => {
    let z = hosts.get(host);
    if (!z) { z = { aktiv: 0, warte: [], letzterStart: 0, tor: Promise.resolve(), maxAktiv: 0 }; hosts.set(host, z); }
    return z;
  };

  function weiter(z) {
    while (z.aktiv < gleichzeitig && z.warte.length) {
      const w = z.warte.shift();
      z.aktiv++;
      w.los();
    }
  }

  /** Belegt einen Platz für den Host; liefert eine Freigabe-Funktion. */
  async function belege(host, { signal } = {}) {
    const z = zustand(String(host).toLowerCase());
    const beginn = Date.now();
    if (z.aktiv < gleichzeitig && !z.warte.length) {
      z.aktiv++;
    } else {
      await new Promise((resolve, reject) => {
        const eintrag = {};
        const aufraeumen = () => { clearTimeout(timer); signal?.removeEventListener('abort', ab); };
        const entferne = () => { const i = z.warte.indexOf(eintrag); if (i >= 0) z.warte.splice(i, 1); };
        const ab = () => { aufraeumen(); entferne(); reject(signal.reason ?? new Error('abgebrochen')); };
        const timer = setTimeout(() => { aufraeumen(); entferne(); reject(new WarteFehler('Zeitüberschreitung (Warteschlange)')); }, maxWarteMs);
        eintrag.los = () => { aufraeumen(); resolve(); };
        if (signal?.aborted) return ab();
        signal?.addEventListener('abort', ab, { once: true });
        z.warte.push(eintrag);
      });
    }
    let frei = false;
    const freigabe = () => {
      if (frei) return;
      frei = true;
      z.aktiv--;
      weiter(z);
    };
    // Abstand zwischen zwei tatsächlichen Starts: Starts laufen nacheinander durch ein Tor,
    // gemessen wird ab dem echten letzten Start (verspätete Timer verkürzen den Abstand nicht).
    const vorher = z.tor;
    let oeffne;
    z.tor = new Promise((r) => { oeffne = r; });
    try {
      await vorher;
      const rest = z.letzterStart + abstandMs - Date.now();
      if (rest > 0) {
        if (Date.now() - beginn + rest > maxWarteMs) throw new WarteFehler('Zeitüberschreitung (Warteschlange)');
        await schlaf(rest, signal);
      }
      z.letzterStart = Date.now();
    } catch (e) {
      freigabe();
      throw e;
    } finally {
      oeffne();
    }
    z.maxAktiv = Math.max(z.maxAktiv, z.aktiv);
    return freigabe;
  }

  /** Führt fn() mit belegtem Platz für den Host aus. */
  async function mit(host, fn, optionen) {
    const freigabe = await belege(host, optionen);
    try {
      return await fn();
    } finally {
      freigabe();
    }
  }

  /** Umhüllt eine Abruf-Funktion (url, optionen) => Ergebnis. Fehler beim Warten werden zu { ok: false }. */
  function umhuelle(abruf) {
    return async (url, optionen = {}) => {
      let host;
      try { host = new URL(String(url)).hostname; } catch { return abruf(url, optionen); }
      try {
        return await mit(host, () => abruf(url, optionen), { signal: optionen.signal });
      } catch (e) {
        if (e instanceof WarteFehler) return { ok: false, fehler: e.message, url: String(url), kette: [] };
        if (optionen.signal?.aborted) return { ok: false, fehler: 'Abgebrochen', url: String(url), kette: [] };
        throw e;
      }
    };
  }

  return { belege, mit, umhuelle, statistik: (host) => ({ ...zustand(String(host).toLowerCase()), warte: undefined }) };
}
