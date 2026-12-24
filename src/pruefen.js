// Führt alle passiven Prüfungen für eine Adresse aus.
import { ZielFehler, pruefeZiel } from './ziel.js';
import { abrufen } from './http.js';
import { pruefeTransport, zertifikat } from './checks/transport.js';
import { erzeugeDrossel } from './drossel.js';
import { pruefeHeader } from './checks/header.js';
import { pruefeDateien } from './checks/dateien.js';
import { pruefeGeheimnisse } from './checks/geheimnisse.js';
import { pruefeWordPress } from './checks/wordpress.js';
import { pruefeKiChat, kiChatNichtPruefbar } from './checks/ki-chat.js';
import { pruefeWiderruf, pruefeUmwelt, wettbewerbNichtPruefbar } from './checks/wettbewerb.js';
import { pruefeVorschau } from './checks/vorschau.js';
import { ladeSeite, werteBrowserAus, ordneEin } from './checks/browser.js';
import {
  findeLink, pruefeImpressumText, pruefeDatenschutzText, rechtsBefundeLinks,
  IMPRESSUM_TEXT, IMPRESSUM_HREF, DATENSCHUTZ_TEXT, DATENSCHUTZ_HREF,
} from './checks/recht.js';
import { nichtPruefbar } from './befund.js';
import { htmlZuText, linksAusHtml } from './text.js';
import { botSchutz, istAbfrageText, abfrageGrund } from './abfrage.js';

export { htmlZuText };
export { botSchutz };

/** Liefert den lesbaren Text einer Unterseite oder { geblockt } bzw. null. Nie Text einer Abfrageseite. */
async function textVon(url, optionen) {
  const r = await optionen.abruf(url, { maxBytes: 1_500_000 });
  if (r.ok && botSchutz(r)) return { geblockt: botSchutz(r) };
  if (r.ok && r.status === 200) {
    const t = htmlZuText(r.text);
    if (istAbfrageText('', t)) return { geblockt: 'Browser-Abfrage' };
    if (t.length > 400) return { text: t };
  }
  const s = await ladeSeite(new URL(url), optionen);
  if (s.fehler) return null;
  if (s.abfrage) return { geblockt: s.abfrage };
  return { text: s.text };
}

/**
 * optionen: abruf (Standard: gepinnter Abruf), aufloeser, zertifikat (Abruf des TLS-Zertifikats),
 * drosselung ({ gleichzeitig, abstandMs, maxWarteMs }), wordpress (false zum Abschalten),
 * wpVerzeichnis (Versionsabgleich) sowie Browser-Optionen für ladeSeite.
 */
export async function pruefe(eingabe, optionen = {}) {
  const url = await pruefeZiel(eingabe, optionen.aufloeser);
  if (typeof optionen.hostErlaubt === 'function' && !optionen.hostErlaubt(url.hostname)) {
    throw new ZielFehler('Ziel für Prüfungen gesperrt.');
  }
  const start = Date.now();
  const befunde = [];
  // Alle Anfragen an denselben Host laufen gedrosselt (auch die des Prüf-Browsers),
  // damit die Prüfung die Bot-Abfrage nicht selbst auslöst.
  const drossel = erzeugeDrossel(optionen.drosselung);
  // Eigener User-Agent (z. B. mit Info-Seite für Website-Betreiber); sonst der Standard aus http.js.
  const basisAbruf = optionen.abruf || abrufen;
  const hostErlaubt = typeof optionen.hostErlaubt === 'function' ? optionen.hostErlaubt : null;
  const mitKennung = (u, o = {}) => {
    // Sperrprüfung für jede Anfrage (auch des Prüf-Browsers); Weiterleitungen prüft abrufen je Station.
    if (hostErlaubt) {
      let h = '';
      try { h = new URL(u).hostname; } catch { /* ungültig: abrufen lehnt ab */ }
      if (h && !hostErlaubt(h)) return Promise.resolve({ ok: false, fehler: 'Ziel für Prüfungen gesperrt.', gesperrt: true, url: String(u), kette: [] });
    }
    const zusatz = optionen.userAgent ? { kopfzeilen: { ...(o.kopfzeilen || {}), 'user-agent': optionen.userAgent } } : {};
    return basisAbruf(u, { ...o, ...zusatz, ...(hostErlaubt ? { hostErlaubt } : {}) });
  };
  const abruf = drossel.umhuelle(mitKennung);
  // Eigener TLS-Netzweg: gleiche Sperrprüfung und gleicher Resolver wie der Abruf.
  const zertifikatHolen = (host) => drossel.mit(host, () => (optionen.zertifikat || zertifikat)(host, { aufloeser: optionen.aufloeser, hostErlaubt })).catch((e) => ({ fehler: e.message }));
  optionen = { ...optionen, abruf };
  const ctx = { abruf, zertifikatHolen };

  const haupt = await abruf(url.href, { maxBytes: 2_000_000 });
  if (!haupt.ok) {
    return { url: url.href, befunde: [nichtPruefbar('erreichbar', 'sicherheit', 'Seite erreichbar', haupt.fehler)], dauerMs: Date.now() - start };
  }
  const endUrl = new URL(haupt.url);

  const schutz = botSchutz(haupt);
  if (schutz) {
    // Status, Header und Inhalt stammen von der Abfrageseite: Alles, was davon abhängt,
    // ist nicht prüfbar. Nur Transport (eigene Anfrage, selbst abfragebewusst) und Zertifikat bleiben.
    const transport = await pruefeTransport(endUrl, ctx);
    const grund = abfrageGrund(schutz);
    return {
      url: endUrl.href,
      titel: '',
      geblockt: schutz,
      befunde: [
        ...transport,
        nichtPruefbar('bot-schutz', 'sicherheit', `Seite durch Bot-Schutz (${schutz}) abgeschirmt`,
          'Die Seite antwortet automatischen Abrufen nur mit einer Browser-Abfrage. Header, Dateien, Cookies, Impressum und Datenschutz lassen sich so nicht prüfen. Hinweis: Auch Link-Vorschauen (LinkedIn, WhatsApp) und manche Suchdienste scheitern daran.'),
        ...pruefeHeader(haupt.headers, { abfrage: schutz }),
        nichtPruefbar('dateien', 'sicherheit', 'Geheimdateien', grund),
        nichtPruefbar('geheimnisse', 'sicherheit', 'Geheime Schlüssel im Browser-Code', grund),
        nichtPruefbar('browser', 'recht', 'Seite im Browser laden', grund),
        kiChatNichtPruefbar(grund),
        ...wettbewerbNichtPruefbar(grund),
        nichtPruefbar('impressum-link', 'recht', 'Impressum-Link', grund),
        nichtPruefbar('datenschutz-link', 'recht', 'Datenschutzerklärung-Link', grund),
        nichtPruefbar('og-image', 'vorschau', 'Link-Vorschau (og:image)', grund),
      ],
      dienste: [],
      dauerMs: Date.now() - start,
    };
  }

  const [transport, dateien, seite] = await Promise.all([
    pruefeTransport(endUrl, ctx),
    pruefeDateien(endUrl, ctx),
    ladeSeite(endUrl, optionen),
  ]);
  befunde.push(...transport, ...pruefeHeader(haupt.headers), ...dateien);

  // Hat der Prüf-Browser nur die Abfrageseite bekommen, zählt sein HTML nicht.
  const browserGeblockt = !seite.fehler && !!seite.abfrage;
  const html = seite.fehler || browserGeblockt ? haupt.text : seite.html;
  befunde.push(...await pruefeGeheimnisse(endUrl, html, seite.skripte || [], ctx));
  if (!browserGeblockt && optionen.wordpress !== false) {
    try {
      const adressen = (seite.anfragen || [])
        .filter((a) => ['script', 'stylesheet'].includes(a.typ)).map((a) => a.url);
      adressen.push(...(seite.skripte || []));
      befunde.push(...await pruefeWordPress(html, adressen, { verzeichnis: optionen.wpVerzeichnis }));
    } catch { /* WordPress-Befunde sind optional. */ }
  }
  befunde.push(...werteBrowserAus(endUrl, seite), pruefeKiChat(seite), pruefeWiderruf(seite), pruefeUmwelt(seite));
  // Link-Vorschau aus dem ausgelieferten HTML (Vorschau-Dienste führen kein JavaScript aus)
  befunde.push(...await pruefeVorschau(endUrl, haupt.text, seite.fehler || browserGeblockt ? '' : seite.html, ctx));

  // Links aus dem Browser, sonst aus dem rohen HTML der Startseite
  let links = browserGeblockt || seite.fehler ? [] : (seite.links || []);
  if (!links.length) {
    links = linksAusHtml(haupt.text).map((l) => {
      try { return { href: new URL(l.href, endUrl).href, text: htmlZuText(l.html) }; } catch { return null; }
    }).filter(Boolean);
  }
  const impressumUrl = findeLink(links, IMPRESSUM_TEXT, IMPRESSUM_HREF);
  const datenschutzUrl = findeLink(links, DATENSCHUTZ_TEXT, DATENSCHUTZ_HREF);
  if (!links.length) {
    befunde.push(nichtPruefbar('impressum-link', 'recht', 'Impressum-Link', 'Startseite nicht auswertbar (Bot-Schutz oder keine Links).'));
  } else befunde.push(...rechtsBefundeLinks(impressumUrl, datenschutzUrl));

  const dienste = browserGeblockt ? [] : [...new Set((seite.anfragen || []).map((a) => ordneEin(a.host)).filter((d) => d && d.art !== 'technisch').map((d) => d.name))];
  const grund = (t) => (t?.geblockt ? `Bot-Schutz (${t.geblockt}) blockiert den Abruf.` : 'Seite nicht lesbar.');
  if (impressumUrl) {
    const t = await textVon(impressumUrl, optionen);
    befunde.push(...(t?.text ? pruefeImpressumText(t.text) : [nichtPruefbar('impressum-angaben', 'recht', 'Impressum lesen', grund(t))]));
  }
  if (datenschutzUrl) {
    const t = await textVon(datenschutzUrl, optionen);
    befunde.push(...(t?.text ? pruefeDatenschutzText(t.text, dienste) : [nichtPruefbar('datenschutz-angaben', 'recht', 'Datenschutzerklärung lesen', grund(t))]));
  }

  return { url: endUrl.href, titel: browserGeblockt ? '' : seite.titel || '', befunde, dienste, dauerMs: Date.now() - start };
}

const GEWICHT = { hoch: 25, mittel: 10, niedrig: 4, info: 0 };
const OHNE_WERTUNG = new Set(['ki-chat-hinweis', 'widerruf-funktion', 'umwelt-aussage']);
export function punkte(befunde) {
  // Ohne ausreichende Grundlage kein Punktwert: Wäre die Hälfte oder mehr nicht prüfbar
  // (z. B. Bot-Abfrage vor der Seite), ergäbe der Abzug ein falsch gutes Ergebnis.
  // Reine Hinweise zählen nie mit: Ob eine KI antwortet, ein Widerrufsrecht besteht oder ein Nachweis vorliegt, weiß der Check nicht.
  const wertbar = befunde.filter((b) => !OHNE_WERTUNG.has(b.id) && !(b.id?.startsWith('wp-') && b.status === 'hinweis' && b.schwere === 'info'));
  const nichtPruefbar = wertbar.filter((b) => b.status === 'nicht_pruefbar').length;
  if (!wertbar.length || nichtPruefbar * 2 >= wertbar.length) return null;
  let abzug = 0;
  for (const b of wertbar) {
    if (b.status === 'problem') abzug += GEWICHT[b.schwere] ?? 0;
    else if (b.status === 'hinweis' && b.schwere !== 'info') abzug += 2;
  }
  return Math.max(0, 100 - abzug);
}
