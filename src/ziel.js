// Zielprüfung: nur öffentliche Websites über http/https auf Port 80/443.
// Schützt den Dienst davor, als Werkzeug gegen interne Netze (SSRF) zu dienen.
import { lookup } from 'node:dns/promises';
import net from 'node:net';

const ERLAUBTE_PORTS = new Set(['', '80', '443']);

export class ZielFehler extends Error {}

/** Normalisiert Eingaben wie "example.de" zu einer https-URL. */
export function normalisiere(eingabe) {
  let s = String(eingabe ?? '').trim();
  if (!s) throw new ZielFehler('Keine Adresse angegeben.');
  if (s.length > 2048) throw new ZielFehler('Adresse zu lang.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'https://' + s;
  let url;
  try {
    url = new URL(s);
  } catch {
    throw new ZielFehler('Das ist keine gültige Adresse.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new ZielFehler('Nur http- und https-Adressen sind erlaubt.');
  }
  if (url.username || url.password) throw new ZielFehler('Adressen mit Zugangsdaten sind nicht erlaubt.');
  if (!ERLAUBTE_PORTS.has(url.port)) throw new ZielFehler('Nur die Standard-Ports 80 und 443 sind erlaubt.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) throw new ZielFehler('Bitte einen Domainnamen statt einer IP-Adresse angeben.');
  if (!host.includes('.') || host.endsWith('.local') || host.endsWith('.internal') || host === 'localhost') {
    throw new ZielFehler('Nur öffentliche Domains sind erlaubt.');
  }
  url.hash = '';
  return url;
}

/** true, wenn die IP in einem privaten, lokalen oder reservierten Bereich liegt. */
export function istNichtOeffentlich(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  if (net.isIPv6(ip)) {
    const x = ip.toLowerCase();
    if (x === '::' || x === '::1') return true;
    const v4 = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (v4) return istNichtOeffentlich(v4[1]);
    return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(x) || x.startsWith('64:ff9b:') || x.startsWith('2001:db8');
  }
  return true;
}

/** Löst den Host auf und lehnt ab, wenn irgendeine Adresse nicht öffentlich ist. */
export async function pruefeAufloesung(hostname, aufloeser = lookup) {
  let adressen;
  try {
    adressen = await aufloeser(hostname, { all: true, verbatim: true });
  } catch {
    throw new ZielFehler(`Die Domain ${hostname} lässt sich nicht auflösen.`);
  }
  if (!adressen.length) throw new ZielFehler(`Die Domain ${hostname} lässt sich nicht auflösen.`);
  for (const { address } of adressen) {
    if (istNichtOeffentlich(address)) {
      throw new ZielFehler('Diese Domain zeigt auf eine nicht öffentliche Adresse und wird nicht geprüft.');
    }
  }
  return adressen.map((a) => a.address);
}

export async function pruefeZiel(eingabe, aufloeser) {
  const url = normalisiere(eingabe);
  await pruefeAufloesung(url.hostname, aufloeser);
  return url;
}
