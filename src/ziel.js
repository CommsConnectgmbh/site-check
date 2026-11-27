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

/** Erweitert eine IPv6-Adresse auf 8 Hextets (Zahlen), inkl. eingebetteter IPv4-Schreibweise. */
export function ipv6Hextets(ip) {
  let x = ip.toLowerCase().split('%')[0];
  const v4 = x.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const o = v4[2].split('.').map(Number);
    x = `${v4[1]}${((o[0] << 8) | o[1]).toString(16)}:${((o[2] << 8) | o[3]).toString(16)}`;
  }
  const [kopf, rest] = x.split('::');
  const a = kopf ? kopf.split(':') : [];
  const b = rest !== undefined && rest !== '' ? rest.split(':') : [];
  const fuell = rest !== undefined ? 8 - a.length - b.length : 0;
  return [...a, ...Array(fuell).fill('0'), ...b].map((h) => parseInt(h || '0', 16));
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
    const h = ipv6Hextets(ip);
    if (h.length !== 8 || h.some((n) => Number.isNaN(n))) return true;
    const v4 = (i) => `${h[i] >> 8}.${h[i] & 255}.${h[i + 1] >> 8}.${h[i + 1] & 255}`;
    // ::, ::1, IPv4-kompatibel (::a.b.c.d) und IPv4-gemappt (::ffff:a.b.c.d, auch hex)
    if (h.slice(0, 6).every((n) => n === 0)) return h[6] === 0 && h[7] <= 1 ? true : istNichtOeffentlich(v4(6));
    if (h.slice(0, 5).every((n) => n === 0) && h[5] === 0xffff) return istNichtOeffentlich(v4(6));
    // NAT64 (64:ff9b::/96 und 64:ff9b:1::/48) zeigt auf IPv4-Ziele: immer sperren
    if (h[0] === 0x64 && h[1] === 0xff9b) return true;
    if (h[0] === 0x2001 && h[1] === 0x0db8) return true; // Dokumentation
    if (h[0] === 0x2002) return istNichtOeffentlich(v4(1)); // 6to4 bettet IPv4 ein
    const erstes = h[0];
    return (
      (erstes & 0xfe00) === 0xfc00 || // fc00::/7 ULA
      (erstes & 0xffc0) === 0xfe80 || // fe80::/10 link-local
      (erstes & 0xffc0) === 0xfec0 || // fec0::/10 site-local (alt)
      (erstes & 0xff00) === 0xff00    // ff00::/8 multicast
    );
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
