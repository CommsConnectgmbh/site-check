// Sicherheits-Header und Informationslecks.
import { ok, problem, hinweis, nichtPruefbar } from '../befund.js';
import { pruefeHsts } from './transport.js';
import { abfrageGrund } from '../abfrage.js';

export const HEADER_PRUEFUNGEN = [
  ['hsts', 'HSTS'], ['csp', 'Content-Security-Policy'], ['clickjacking', 'Schutz gegen Einbetten'],
  ['nosniff', 'X-Content-Type-Options'], ['referrer', 'Referrer-Policy'], ['permissions', 'Permissions-Policy'],
  ['versionsleck', 'Versionsangaben in den Headern'],
];

/**
 * Wertet die Sicherheits-Header der Hauptantwort aus. Stammt die Antwort von einer
 * Bot-Abfrage (abfrage = Anbieter), sind ihre Header nicht die der Seite: dann wird
 * jede Header-Prüfung als nicht prüfbar gemeldet statt als „fehlt“.
 */
export function pruefeHeader(headers, { abfrage = null } = {}) {
  if (abfrage) return HEADER_PRUEFUNGEN.map(([id, titel]) => nichtPruefbar(id, 'sicherheit', titel, abfrageGrund(abfrage)));
  const b = [pruefeHsts(headers)];
  const get = (n) => headers.get(n);

  const csp = get('content-security-policy');
  const cspRO = get('content-security-policy-report-only');
  if (!csp) {
    b.push(problem('csp', 'sicherheit', 'mittel', 'Content-Security-Policy fehlt',
      cspRO ? 'Nur im Beobachtungsmodus (Report-Only) gesetzt.' : 'Ohne CSP kann eingeschleustes Skript ungehindert laufen.',
      'Eine CSP setzen, mindestens default-src, script-src, object-src \'none\', base-uri und frame-ancestors.'));
  } else {
    const schwach = [];
    if (/script-src[^;]*'unsafe-inline'/.test(csp) && !/'nonce-|'strict-dynamic'/.test(csp)) schwach.push("script-src erlaubt 'unsafe-inline' ohne Nonce");
    if (/script-src[^;]*'unsafe-eval'/.test(csp)) schwach.push("script-src erlaubt 'unsafe-eval'");
    if (!/default-src|script-src/.test(csp)) schwach.push('weder default-src noch script-src gesetzt');
    if (schwach.length) b.push(hinweis('csp', 'sicherheit', 'Content-Security-Policy ist schwach', schwach.join('; '), 'Nonces bzw. strict-dynamic statt unsafe-inline verwenden.'));
    else b.push(ok('csp', 'sicherheit', 'Content-Security-Policy gesetzt'));
  }

  const xfo = (get('x-frame-options') || '').trim().toUpperCase();
  const xfoWirksam = xfo === 'DENY' || xfo === 'SAMEORIGIN';
  const fa = csp ? (csp.match(/frame-ancestors([^;]*)/i)?.[1] ?? null) : null;
  // frame-ancestors schützt nur ohne Platzhalter und ohne beliebige Schemata.
  const faWirksam = fa !== null && fa.trim() !== '' && !/(^|\s)(\*|https?:|data:|blob:)(\s|$)/i.test(fa);
  if (fa !== null) {
    if (faWirksam) b.push(ok('clickjacking', 'sicherheit', 'Schutz gegen Einbetten aktiv', `frame-ancestors${fa}`));
    else b.push(problem('clickjacking', 'sicherheit', 'niedrig', 'Schutz gegen Einbetten wirkungslos',
      `frame-ancestors${fa} erlaubt das Einbetten auf beliebigen Seiten (CSP hat Vorrang vor X-Frame-Options).`, "frame-ancestors 'self' setzen."));
  } else if (xfoWirksam) {
    b.push(ok('clickjacking', 'sicherheit', 'Schutz gegen Einbetten aktiv', `X-Frame-Options: ${xfo}`));
  } else {
    b.push(problem('clickjacking', 'sicherheit', 'niedrig', xfo ? 'Schutz gegen Einbetten wirkungslos' : 'Schutz gegen Einbetten fehlt (Clickjacking)',
      xfo ? `X-Frame-Options: ${xfo} ist kein gültiger Wert.` : 'Weder X-Frame-Options noch CSP frame-ancestors gesetzt.',
      "frame-ancestors 'self' in der CSP oder X-Frame-Options: SAMEORIGIN setzen."));
  }

  if ((get('x-content-type-options') || '').toLowerCase() !== 'nosniff') {
    b.push(problem('nosniff', 'sicherheit', 'niedrig', 'X-Content-Type-Options fehlt', '', 'X-Content-Type-Options: nosniff setzen.'));
  } else b.push(ok('nosniff', 'sicherheit', 'X-Content-Type-Options gesetzt'));

  const rp = get('referrer-policy');
  if (!rp || /unsafe-url|no-referrer-when-downgrade/.test(rp)) {
    b.push(hinweis('referrer', 'sicherheit', 'Referrer-Policy fehlt oder ist großzügig', rp ? `Gesetzt: ${rp}` : 'Nicht gesetzt.', 'Referrer-Policy: strict-origin-when-cross-origin setzen.'));
  } else b.push(ok('referrer', 'sicherheit', 'Referrer-Policy gesetzt', rp));

  if (!get('permissions-policy')) {
    b.push(hinweis('permissions', 'sicherheit', 'Permissions-Policy fehlt', 'Kamera, Mikrofon, Standort usw. sind nicht ausdrücklich eingeschränkt.', 'Permissions-Policy: camera=(), microphone=(), geolocation=() (je nach Bedarf) setzen.'));
  } else b.push(ok('permissions', 'sicherheit', 'Permissions-Policy gesetzt'));

  const leck = [];
  const server = get('server');
  if (server && /\d/.test(server)) leck.push(`Server: ${server}`);
  const xpb = get('x-powered-by');
  if (xpb) leck.push(`X-Powered-By: ${xpb}`);
  if (leck.length) b.push(hinweis('versionsleck', 'sicherheit', 'Server verrät Software oder Version', leck.join(', '), 'Versionsangaben in Server/X-Powered-By entfernen (Next.js: poweredByHeader: false).'));
  else b.push(ok('versionsleck', 'sicherheit', 'Keine Versionsangaben in den Headern'));

  return b;
}
