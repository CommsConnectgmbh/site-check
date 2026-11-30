// Versehentlich öffentliche Dateien. Geprüft wird nur, ob die Datei mit typischem
// Inhalt antwortet. Angefragt wird nur der Anfang (Range), ausgewertet und behalten werden
// höchstens 512 Bytes, danach wird die Verbindung abgebrochen; nichts wird gespeichert.
// Datenminimierung: Eine echte Geheimdatei kann Daten Dritter enthalten (z. B. backup.sql).
import { abrufen, geliefert, beginntMitMarkup, beginntMitHtmlMarkup } from '../http.js';
import { ok, problem, hinweis, nichtPruefbar } from '../befund.js';
import { botSchutz, abfrageGrund } from '../abfrage.js';

export const KANDIDATEN = [
  { pfad: '/.env', muster: /^\s*[A-Z][A-Z0-9_]{2,}\s*=/m, titel: '.env-Datei', schwere: 'hoch' },
  { pfad: '/.env.local', muster: /^\s*[A-Z][A-Z0-9_]{2,}\s*=/m, titel: '.env.local-Datei', schwere: 'hoch' },
  { pfad: '/.env.production', muster: /^\s*[A-Z][A-Z0-9_]{2,}\s*=/m, titel: '.env.production-Datei', schwere: 'hoch' },
  { pfad: '/.git/HEAD', muster: /^ref: refs\/|^[0-9a-f]{40}\s*$/m, titel: 'Git-Verzeichnis', schwere: 'hoch' },
  { pfad: '/.git/config', muster: /\[core\]/, titel: 'Git-Konfiguration', schwere: 'hoch' },
  { pfad: '/.DS_Store', muster: /^\0\0\0\x01Bud1/, titel: '.DS_Store (Dateiliste)', schwere: 'niedrig', binaer: true },
  { pfad: '/wp-config.php.bak', muster: /DB_PASSWORD|DB_NAME/, titel: 'WordPress-Konfigurations-Backup', schwere: 'hoch' },
  { pfad: '/backup.sql', muster: /CREATE TABLE|INSERT INTO/i, titel: 'Datenbank-Backup', schwere: 'hoch' },
  { pfad: '/.vscode/sftp.json', muster: /"password"|"host"/, titel: 'SFTP-Zugangsdaten (VS Code)', schwere: 'hoch' },
];

// Antworten, die eindeutig „unter dieser Adresse nicht öffentlich“ bedeuten: nicht vorhanden
// (404, 410), Zugriff verweigert (401, 403) oder Weiterleitung (wird nicht verfolgt).
// Alles andere (400, 406, 416, 429, 5xx, Netzfehler) erlaubt keine Aussage über die Datei.
const nichtOeffentlich = (status) => [301, 302, 303, 307, 308, 401, 403, 404, 410].includes(status);

export async function pruefeDateien(url, { abruf = abrufen } = {}) {
  const b = [];
  const gefunden = [];
  const geblockt = [];
  const unklar = [];
  await Promise.all(KANDIDATEN.map(async (k) => {
    // Nur die ersten 512 Bytes. Eine Bot-Abfrage erkennt botSchutz an Status und Headern;
    // eine HTML-Abfrageseite passt ohnehin auf keines der Muster.
    const r = await abruf(new URL(k.pfad, url.origin).href, { maxBytes: 512, zeitlimitMs: 8000, folgen: false });
    if (r.ok && botSchutz(r)) { geblockt.push(botSchutz(r)); return; }
    // Eine HTML-Seite (Fehlerseite, Hilfe-Text mit „DB_PASSWORD“ o. Ä.) ist nie die gesuchte Datei.
    if (geliefert(r)) { if (!(k.binaer ? false : beginntMitHtmlMarkup(r.text)) && k.muster.test(r.text)) gefunden.push(k); return; }
    // Fehler, 416, 5xx, 429 u. Ä.: keine Aussage möglich, also kein „geprüft“.
    if (!r.ok || !nichtOeffentlich(r.status)) unklar.push({ pfad: k.pfad, grund: r.ok ? `Status ${r.status}` : r.fehler });
  }));
  for (const k of gefunden) {
    b.push(problem(`datei:${k.pfad}`, 'sicherheit', k.schwere, `Öffentlich abrufbar: ${k.titel}`,
      `${url.origin}${k.pfad} liefert Inhalt mit typischem Aufbau. Der Inhalt wurde nicht gespeichert.`,
      'Datei sofort vom Server entfernen und alle darin enthaltenen Zugangsdaten als kompromittiert betrachten und austauschen.'));
  }
  if (geblockt.length) {
    b.push(nichtPruefbar('dateien', 'sicherheit', 'Geheimdateien', `${geblockt.length} von ${KANDIDATEN.length} Pfaden nicht prüfbar: ${abfrageGrund(geblockt[0])}`));
  } else if (!gefunden.length) {
    const liste = unklar.slice(0, 4).map((u) => `${u.pfad} (${u.grund})`).join(', ') + (unklar.length > 4 ? ' …' : '');
    const geprueft = KANDIDATEN.length - unklar.length;
    // Wie beim Punktwert: Ist die Hälfte oder mehr unklar, gibt es kein Grün.
    if (unklar.length * 2 >= KANDIDATEN.length) {
      b.push(nichtPruefbar('dateien', 'sicherheit', 'Geheimdateien', `${unklar.length} von ${KANDIDATEN.length} Pfaden ohne eindeutige Antwort: ${liste}.`));
    } else if (unklar.length) {
      // Teilergebnis: Die Überschrift sagt nur, was wirklich geprüft ist.
      b.push(ok('dateien', 'sicherheit', `Keine Geheimdateien unter ${geprueft} von ${KANDIDATEN.length} geprüften Pfaden`,
        `Ohne eindeutige Antwort und daher nicht geprüft: ${liste}.`));
    } else b.push(ok('dateien', 'sicherheit', 'Keine typischen Geheimdateien öffentlich', `${KANDIDATEN.length} Pfade geprüft.`));
  }

  const st = await abruf(new URL('/.well-known/security.txt', url.origin).href, { maxBytes: 4096, folgen: true });
  if (st.ok && botSchutz(st)) b.push(nichtPruefbar('security-txt', 'sicherheit', 'security.txt', abfrageGrund(botSchutz(st))));
  // RFC 9116: Klartext. Markup (z. B. HTML-Fehlerseite mit „Contact:“ im Text) zählt nicht.
  else if (geliefert(st) && !/text\/html/i.test(st.headers.get('content-type') || '') && !beginntMitMarkup(st.text) && /^contact:/im.test(st.text)) b.push(ok('security-txt', 'sicherheit', 'security.txt vorhanden'));
  else b.push(hinweis('security-txt', 'sicherheit', 'security.txt fehlt', 'Sicherheitsforscher finden keinen Meldeweg.', '/.well-known/security.txt mit Contact und Expires anlegen.'));
  return b;
}
