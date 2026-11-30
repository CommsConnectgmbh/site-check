// HTTPS-Weiterleitung, Zertifikat und HSTS.
import tls from 'node:tls';
import { abrufen } from '../http.js';
import { pruefeAufloesung } from '../ziel.js';
import { ok, problem, hinweis, nichtPruefbar } from '../befund.js';
import { botSchutz, abfrageGrund } from '../abfrage.js';

/**
 * TLS-Zertifikat lesen. Eigener Netzweg neben abrufen(), mit denselben Schutzregeln:
 * Sperrprüfung vor DNS, jede DNS-Antwort gegen private/reservierte Bereiche geprüft
 * (pruefeAufloesung), Verbindung nur zur geprüften Adresse (gepinnt, SNI = Domain),
 * fester Port 443, nur Handshake (keine Anwendungsdaten gesendet).
 * verbinde ist nur für Tests ersetzbar.
 */
export async function zertifikat(hostname, { zeitlimitMs = 8000, aufloeser, hostErlaubt, verbinde = tls.connect } = {}) {
  if (typeof zeitlimitMs !== 'number') zeitlimitMs = 8000;
  if (hostErlaubt && !hostErlaubt(hostname)) return { fehler: 'Ziel für Prüfungen gesperrt.' };
  let adresse;
  try {
    [adresse] = await pruefeAufloesung(hostname, aufloeser);
  } catch (e) {
    return { fehler: e.message };
  }
  return new Promise((resolve) => {
    const sock = verbinde({ host: adresse.address ?? adresse, port: 443, servername: hostname, timeout: zeitlimitMs }, () => {
      const cert = sock.getPeerCertificate();
      const autorisiert = sock.authorized;
      const fehler = sock.authorizationError ? String(sock.authorizationError) : null;
      sock.end();
      resolve({ cert, autorisiert, fehler, protokoll: sock.getProtocol?.() });
    });
    sock.on('error', (e) => resolve({ fehler: e.code || e.message }));
    sock.on('timeout', () => { sock.destroy(); resolve({ fehler: 'Zeitüberschreitung' }); });
  });
}

export async function pruefeTransport(url, { jetzt = Date.now(), abruf = abrufen, zertifikatHolen = zertifikat } = {}) {
  const b = [];
  const host = url.hostname;

  // http -> https
  const http = await abruf(`http://${host}/`, { methode: 'GET', maxBytes: 1000, folgen: false });
  if (!http.ok) {
    b.push(nichtPruefbar('https-weiterleitung', 'sicherheit', 'Weiterleitung von http auf https', `http nicht erreichbar (${http.fehler}).`));
  } else if (botSchutz(http)) {
    b.push(nichtPruefbar('https-weiterleitung', 'sicherheit', 'Weiterleitung von http auf https', abfrageGrund(botSchutz(http))));
  } else {
    const ort = http.headers.get('location') || '';
    if (http.status >= 300 && http.status < 400 && ort.startsWith('https://')) {
      b.push(ok('https-weiterleitung', 'sicherheit', 'http leitet auf https weiter'));
    } else {
      b.push(problem('https-weiterleitung', 'sicherheit', 'mittel', 'http leitet nicht auf https weiter',
        `http://${host}/ antwortet mit Status ${http.status}${ort ? ` und leitet nach ${ort}` : ''}.`,
        'Alle http-Aufrufe dauerhaft (301/308) auf https umleiten.'));
    }
  }

  // Zertifikat
  const z = await zertifikatHolen(host);
  if (z.fehler && !z.cert) {
    b.push(problem('zertifikat', 'sicherheit', 'hoch', 'HTTPS-Verbindung fehlgeschlagen', z.fehler, 'Gültiges TLS-Zertifikat einrichten.'));
  } else if (!z.autorisiert) {
    b.push(problem('zertifikat', 'sicherheit', 'hoch', 'Zertifikat ist ungültig', z.fehler || 'unbekannt', 'Zertifikat erneuern bzw. vollständige Kette ausliefern.'));
  } else {
    const ablauf = Date.parse(z.cert.valid_to);
    const tage = Math.floor((ablauf - jetzt) / 86_400_000);
    if (tage < 14) {
      b.push(problem('zertifikat', 'sicherheit', tage < 3 ? 'hoch' : 'mittel', `Zertifikat läuft in ${tage} Tagen ab`, `Gültig bis ${z.cert.valid_to}.`, 'Automatische Erneuerung prüfen.'));
    } else {
      b.push(ok('zertifikat', 'sicherheit', `Zertifikat gültig (noch ${tage} Tage)`, z.protokoll ? `Protokoll ${z.protokoll}` : ''));
    }
    if (z.protokoll && /TLSv1(\.0|\.1)?$/.test(z.protokoll)) {
      b.push(problem('tls-version', 'sicherheit', 'mittel', `Veraltetes Protokoll ${z.protokoll}`, '', 'Mindestens TLS 1.2 erzwingen.'));
    }
  }
  return b;
}

export function pruefeHsts(headers) {
  const h = headers.get('strict-transport-security');
  if (!h) {
    return problem('hsts', 'sicherheit', 'mittel', 'HSTS fehlt', 'Der Header Strict-Transport-Security wird nicht gesendet.',
      'Strict-Transport-Security: max-age=31536000; includeSubDomains setzen.');
  }
  const m = h.match(/max-age=(\d+)/i);
  const alter = m ? Number(m[1]) : 0;
  if (alter < 15_552_000) {
    return hinweis('hsts', 'sicherheit', 'HSTS mit kurzer Laufzeit', `max-age=${alter} (unter 180 Tagen).`, 'max-age auf mindestens ein Jahr setzen.');
  }
  return ok('hsts', 'sicherheit', 'HSTS aktiv', h);
}
