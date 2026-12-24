// Lädt die Seite wie ein Besucher, ohne in den Cookie-Banner zu klicken, und hält fest,
// was dabei an Dritte geht. Jede Anfrage wird gegen nicht öffentliche Ziele geprüft.
import { chromium } from 'playwright-core';
import { abrufen } from '../http.js';
import { ok, problem, hinweis, nichtPruefbar } from '../befund.js';
import { botSchutz, istAbfrageText, abfrageGrund } from '../abfrage.js';

export const DRITTE = [
  { re: /(^|\.)google-analytics\.com$|(^|\.)analytics\.google\.com$/, name: 'Google Analytics', art: 'tracking' },
  { re: /(^|\.)googletagmanager\.com$/, name: 'Google Tag Manager', art: 'tracking' },
  { re: /(^|\.)doubleclick\.net$|(^|\.)googleadservices\.com$|(^|\.)googlesyndication\.com$/, name: 'Google Ads', art: 'tracking' },
  { re: /(^|\.)facebook\.(net|com)$/, name: 'Meta/Facebook Pixel', art: 'tracking' },
  { re: /(^|\.)hotjar\.(com|io)$/, name: 'Hotjar', art: 'tracking' },
  { re: /(^|\.)clarity\.ms$/, name: 'Microsoft Clarity', art: 'tracking' },
  { re: /(^|\.)bat\.bing\.com$/, name: 'Microsoft Ads', art: 'tracking' },
  { re: /(^|\.)(analytics\.)?tiktok\.com$/, name: 'TikTok Pixel', art: 'tracking' },
  { re: /(^|\.)licdn\.com$|(^|\.)ads\.linkedin\.com$/, name: 'LinkedIn Insight', art: 'tracking' },
  { re: /(^|\.)hubspot\.com$|(^|\.)hs-scripts\.com$|(^|\.)hs-analytics\.net$/, name: 'HubSpot', art: 'tracking' },
  { re: /^fonts\.(googleapis|gstatic)\.com$/, name: 'Google Fonts', art: 'fonts' },
  { re: /(^|\.)youtube\.com$|(^|\.)ytimg\.com$/, name: 'YouTube', art: 'einbettung' },
  { re: /^maps\.(googleapis|gstatic)\.com$|(^|\.)google\.com$/, name: 'Google Maps/Dienste', art: 'einbettung' },
  { re: /(^|\.)vimeo\.com$|(^|\.)vimeocdn\.com$/, name: 'Vimeo', art: 'einbettung' },
  { re: /(^|\.)sentry\.io$|(^|\.)ingest\.(de\.)?sentry\.io$/, name: 'Sentry', art: 'technisch' },
  { re: /(^|\.)vercel-scripts\.com$|(^|\.)vercel-insights\.com$/, name: 'Vercel Analytics', art: 'technisch' },
  { re: /(^|\.)plausible\.io$/, name: 'Plausible', art: 'technisch' },
  { re: /(^|\.)posthog\.com$/, name: 'PostHog', art: 'tracking' },
];

export const TRACKING_COOKIES = /^(_ga|_gid|_gat|_gcl_|_fbp|_fbc|fr$|_hj|_clck|_clsk|MUID|_uetsid|_uetvid|li_|lidc|bcookie|_ttp|_tt_|hubspotutk|__hs|ph_)/;
const CMP = /usercentrics|cookiebot|consentmanager|klaro|borlabs|onetrust|cookieyes|iubenda|ccm19|cookiefirst|didomi|trustarc|osano/i;

export function ordneEin(host) {
  return DRITTE.find((d) => d.re.test(host)) || null;
}

function eigeneDomain(host, ziel) {
  const basis = (h) => h.split('.').slice(-2).join('.');
  return basis(host) === basis(ziel);
}

const MAX_ANFRAGEN = 250;
const BLOCKIERT = 'Seite reagiert nicht (Skript blockiert die Auswertung)';

/**
 * Zusätzliche Chrome-Startparameter der Umgebung (z. B. serverlose Chromium-Builds).
 * Alles, was den Netzweg ändern könnte (Proxy, DNS-Auflösung, Fernsteuerung), wird verworfen:
 * Chrome darf nie selbst ins Netz, jede Anfrage läuft über den gepinnten Abruf.
 */
export function zusatzArgs(args = []) {
  const gesperrt = /^--(proxy|no-proxy|proxy-server|proxy-bypass-list|proxy-pac-url|host-resolver|host-rules|dns|remote-debugging|enable-features=.*(DnsOverHttps|AsyncDns))/i;
  return (Array.isArray(args) ? args : []).filter((a) => typeof a === 'string' && !gesperrt.test(a));
}

/** Ein Promise mit hartem Zeitlimit. */
function mitFrist(promise, ms, meldung) {
  let t;
  return Promise.race([promise, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(meldung)), ms); })]).finally(() => clearTimeout(t));
}

/**
 * Läuft im Prüf-Browser: Adressen der Skripte und Rahmen im Dokument, auch zurückgehaltener (data-src), die erst
 * nach einer Einwilligung laden. Der Browser hat das HTML schon zerlegt: Kommentare, Texte, template und noscript
 * zählen von selbst nicht. Ein Rahmen mit srcdoc zeigt dessen Inhalt und nie seine Adresse.
 */
export function sammleEinbindungen() {
  return [...document.querySelectorAll('script[src], script[data-src], iframe[src]:not([srcdoc]), iframe[data-src]:not([srcdoc])')]
    .slice(0, 2000).flatMap((e) => [e.getAttribute('src'), e.getAttribute('data-src')]).filter(Boolean).map((a) => a.slice(0, 2000));
}

export async function ladeSeite(url, { zeitlimitMs = 25_000, gesamtMs = 60_000, chromePfad, chromeArgs = [], abruf = abrufen } = {}) {
  // gesamtMs gilt ab hier, also einschließlich Chrome-Start: in serverlosen
  // Umgebungen ist der Start der langsamste Teil und darf das Limit nicht sprengen.
  const beginn = Date.now();
  let browser;
  try {
    browser = await chromium.launch({
      timeout: gesamtMs,
      headless: true,
      executablePath: chromePfad || process.env.CHROME_PFAD || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      // Zweite Verteidigungslinie: Alles, was die Route unten nicht abfängt
      // (Weiterleitungs-Folgeanfragen, Vorabrufe o. Ä.), läuft in einen toten Proxy.
      proxy: { server: 'http://127.0.0.1:9', bypass: '<-loopback>' },
      args: [
        '--dns-prefetch-disable',
        '--disable-background-networking',
        '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
        '--webrtc-ip-handling-policy=disable_non_proxied_udp',
        // Zusätzliche Startparameter der Umgebung (z. B. serverlose Chromium-Builds).
        // Proxy und Route oben bleiben davon unberührt.
        ...zusatzArgs(chromeArgs),
      ],
    });
  } catch (e) {
    return { fehler: `Prüf-Browser startet nicht: ${e.message}` };
  }
  // Wird beim Schließen ausgelöst: noch wartende oder laufende Abrufe der Route enden dann sofort
  // und blockieren keine Plätze in der Host-Drosselung.
  const ende = new AbortController();
  const anfragen = [];
  const skripte = new Set();
  const mixed = [];
  let zaehler = 0;
  let abfrage = null; // Bot-Abfrage auf der Hauptnavigation (Anbieter) oder null
  const arbeit = (async () => {
    const ctx = await browser.newContext({ locale: 'de-DE', serviceWorkers: 'block' });
    // Für den ganzen Kontext (auch Popups und Frames): Chrome holt nichts selbst
    // aus dem Netz, jede Anfrage läuft über den gepinnten Abruf. Weiterleitungen
    // folgt der Abruf selbst (jede Station geprüft); Chrome sieht nur das Ergebnis.
    // Fehler nach dem Schließen (Route schon erledigt) werden verschluckt.
    await ctx.route('**/*', (route) => (async () => {
      const req = route.request();
      const u = new URL(req.url());
      if (u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return route.abort();
      // Rein passiv: Skripte der Seite dürfen nichts senden (POST, PUT, DELETE, Beacons, Formulare).
      // Solche Anfragen werden lokal abgebrochen und erreichen nie das Netz.
      if (req.method() !== 'GET' && req.method() !== 'HEAD') return route.abort('blockedbyclient');
      if (++zaehler > MAX_ANFRAGEN) return route.abort();
      const kopf = { ...req.headers() };
      for (const k of ['host', 'connection', 'content-length', 'accept-encoding']) delete kopf[k];
      const r = await abruf(u.href, {
        methode: req.method(), folgen: true, binaer: true, maxBytes: 8_000_000, zeitlimitMs: 12_000,
        kopfzeilen: kopf, signal: ende.signal,
      });
      let hauptNavigation = false;
      try { hauptNavigation = req.isNavigationRequest() && !req.frame().parentFrame(); } catch { /* kein Frame */ }
      if (hauptNavigation && r.ok) abfrage = botSchutz(r);
      if (!r.ok || (r.status >= 300 && r.status < 400)) return route.abort();
      const headers = {};
      r.headers.forEach((v, k) => {
        if (!['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'location'].includes(k)) headers[k] = v;
      });
      const cookies = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [];
      if (cookies.length) headers['set-cookie'] = cookies.join('\n');
      return route.fulfill({ status: r.status, headers, body: r.text });
    })().catch(() => {}));
    await ctx.routeWebSocket(/.*/, (ws) => ws.close());
    ctx.on('request', (r) => {
      let u;
      try { u = new URL(r.url()); } catch { return; }
      if (u.protocol === 'data:' || u.protocol === 'blob:') return;
      if (anfragen.length < 1000) anfragen.push({ host: u.hostname, typ: r.resourceType(), url: r.url() });
      if (r.resourceType() === 'script' && skripte.size < 200) skripte.add(r.url());
      if (url.protocol === 'https:' && u.protocol === 'http:' && mixed.length < 50) mixed.push(r.url());
    });
    const page = await ctx.newPage();
    const antwort = await page.goto(url.href, { waitUntil: 'load', timeout: zeitlimitMs }).catch((e) => ({ fehler: e.message }));
    if (antwort?.fehler) return { fehler: antwort.fehler };
    await page.waitForTimeout(3500);
    const auslesen = async () => ({ einbindungen: await mitFrist(page.evaluate(sammleEinbindungen), 8000, BLOCKIERT), ...await mitFrist(page.evaluate(() => {
      // Sichtbare Beschriftung eines Links oder Knopfs: innerText dargestellter Elemente enthält weder Verstecktes noch
      // Skript, Stil oder den Wert von Eingabefeldern, wohl aber Auswahlpunkte; Elemente mit Auswahlliste zählen nicht.
      // Der Wert eines Felds zählt nur bei <input type="submit"> und "button", dort ist er die Beschriftung.
      const KNOPF = 'input[type="submit"], input[type="button"]';
      const sichtbar = (e) => (e.checkVisibility({ visibilityProperty: true }) && !e.querySelector('select')
        ? ((e.matches(KNOPF) ? e.value : e.innerText) || '').trim().slice(0, 80) : '');
      // text: auch verstecktes, etwa für ein Impressum im zugeklappten Menü. sichtbar: nur, was ein Besucher liest.
      const links = [...document.querySelectorAll('a[href]')].slice(0, 2000).map((a) => ({ text: (a.innerText || a.textContent || '').trim().slice(0, 80), href: a.href, sichtbar: sichtbar(a) }));
      const knoepfe = [...document.querySelectorAll(`button, [role="button"]:not(a[href], input, textarea, select), ${KNOPF}`)].slice(0, 500).map(sichtbar).filter(Boolean);
      // textVoll: Ein KI-Hinweis steht oft erst am Ende langer Seiten (Fußzeile).
      // Ist body oder html selbst ausgeblendet, liefert innerText auch unsichtbaren Text und Skripttext.
      const dargestellt = document.body && [document.documentElement, document.body].every((e) => getComputedStyle(e).display !== 'none');
      const inhalt = document.body ? document.body.innerText.slice(0, 500_000) : '';
      // innerText enthält auch nicht ausgewählte Punkte von Auswahllisten. Text ohne sie, ohne die Seite zu verändern:
      // Wo eine Liste steckt, wird Kind für Kind gelesen, sonst liefert innerText den Text am Stück. Inline-Elemente mit
      // Kindern ebenso einzeln: innerText verschluckt dort den Umbruch am Rand eines Blocks.
      const listen = [...document.querySelectorAll('select')];
      const mitListe = new Set();
      for (const l of listen) for (let e = l; e && !mitListe.has(e); e = e.parentElement) mitListe.add(e);
      const lies = (e, tiefe = 0) => {
        if (e.matches('select, textarea, input')) return '';
        if (e.matches('br')) return '\n';
        const { display } = getComputedStyle(e);
        // Für nicht dargestellte Elemente liefert innerText den Quelltext; display: contents gilt dabei als nicht dargestellt.
        if (display !== 'contents' && !e.checkVisibility()) return '';
        const inline = /^(inline|contents|ruby)/.test(display);
        // HTML-Quelltext verschachtelt höchstens 512 Ebenen. Tiefer kommt nur ein Skript, dort reicht innerText.
        const einzeln = tiefe < 600 && (mitListe.has(e) || display === 'contents' || (inline && e.firstElementChild && e instanceof HTMLElement));
        const kind = (k) => (k.nodeType === Node.ELEMENT_NODE ? lies(k, tiefe + 1) : k.nodeType === Node.TEXT_NODE ? liesText(k) : '');
        const t = einzeln ? [...e.childNodes].map(kind).join('') : e.innerText || '';
        return inline ? t : `\n${t}\n`;
      };
      const liesText = (k) => {
        if (!k.data.trim()) return ' ';
        const stil = getComputedStyle(k.parentElement);
        if (stil.visibility !== 'visible' || stil.contentVisibility === 'hidden' || k.parentElement.matches('details:not([open])')) return '';
        const bereich = document.createRange();
        bereich.selectNodeContents(k);
        return bereich.getClientRects().length ? k.data.replace(/\s+/g, ' ') : '';
      };
      const textVoll = dargestellt ? inhalt : '';
      const textOhneAuswahl = dargestellt && listen.length ? lies(document.body).slice(0, 500_000) : textVoll;
      return { links, knoepfe, text: inhalt.slice(0, 20000), textVoll, textOhneAuswahl, html: document.documentElement.outerHTML.slice(0, 1_500_000), titel: document.title };
    }), 8000, BLOCKIERT) });
    let daten;
    try {
      daten = await auslesen();
    } catch (e) {
      // Die Seite hat während des Auslesens selbst navigiert (Skript-Weiterleitung): einmal neu auslesen.
      if (!/context was destroyed|navigat/i.test(e.message)) throw e;
      await page.waitForLoadState('load', { timeout: 5000 }).catch(() => {});
      daten = await auslesen();
    }
    const cookies = await mitFrist(ctx.cookies(), 5000, 'Cookies nicht lesbar');
    const status = antwort?.status?.() ?? null;
    const geblockt = abfrage || (istAbfrageText(daten.titel, daten.text) ? 'Browser-Abfrage' : null);
    return { anfragen, skripte: [...skripte], cookies, mixed, status, endUrl: page.url(), abfrage: geblockt, ...daten };
  })();
  try {
    return await mitFrist(arbeit, Math.max(1000, gesamtMs - (Date.now() - beginn)), 'Zeitüberschreitung beim Laden der Seite');
  } catch (e) {
    return { fehler: e.message };
  } finally {
    ende.abort();
    // Schließt den Browser auch dann, wenn die Seite in einer Endlosschleife hängt.
    await mitFrist(browser.close(), 5_000, 'close').catch(() => {
      try { browser.process?.()?.kill('SIGKILL'); } catch { /* bereits beendet */ }
    });
    arbeit.catch(() => {});
  }
}

export function werteBrowserAus(url, s) {
  const b = [];
  if (s.fehler) return [nichtPruefbar('browser', 'recht', 'Seite im Browser laden', s.fehler)];
  const abfrage = s.abfrage || (istAbfrageText(s.titel, s.text) ? 'Browser-Abfrage' : null);
  if (abfrage) {
    return [nichtPruefbar('browser', 'recht', 'Seite im Browser laden', `${abfrageGrund(abfrage)} Cookies, Tracking, Banner und gemischte Inhalte nicht prüfbar.`)];
  }

  const fremd = new Map();
  for (const a of s.anfragen) {
    if (eigeneDomain(a.host, url.hostname)) continue;
    const d = ordneEin(a.host);
    const key = d ? d.name : a.host;
    if (!fremd.has(key)) fremd.set(key, { ...(d || { name: a.host, art: 'sonstige' }), hosts: new Set() });
    fremd.get(key).hosts.add(a.host);
  }
  const banner = CMP.test(s.html) || /cookie|einwillig|zustimm|consent/i.test(s.text.slice(0, 6000)) && /(akzeptier|zustimm|ablehnen|alle erlauben|einverstanden|accept)/i.test(s.text.slice(0, 8000));

  const tracking = [...fremd.values()].filter((d) => d.art === 'tracking');
  if (tracking.length) {
    b.push(problem('tracking-vor-einwilligung', 'recht', 'hoch', 'Tracking-Anfragen vor einer Einwilligung erkannt',
      `Schon beim Laden, ohne Klick auf einen Banner, gehen Anfragen an: ${tracking.map((t) => t.name).join(', ')}.`,
      'Tracking-Skripte erst nach aktiver Einwilligung laden (Orientierung: § 25 TDDDG, DSGVO).'));
  } else b.push(ok('tracking-vor-einwilligung', 'recht', 'Kein Tracking vor der Einwilligung'));

  const fonts = fremd.get('Google Fonts');
  if (fonts) {
    b.push(problem('google-fonts', 'recht', 'mittel', 'Google Fonts werden von Google-Servern geladen',
      'Dabei wird die IP-Adresse der Besucher an Google übertragen (LG München I, 3 O 17493/20).',
      'Schriften selbst hosten (z. B. next/font oder lokale Dateien).'));
  } else b.push(ok('google-fonts', 'recht', 'Keine Google Fonts von Google-Servern'));

  const einb = [...fremd.values()].filter((d) => d.art === 'einbettung');
  if (einb.length) {
    b.push(hinweis('einbettungen', 'recht', 'Externe Einbettungen laden sofort',
      `${einb.map((e) => e.name).join(', ')} wird ohne vorherige Zustimmung geladen.`,
      'Einbettungen erst nach Klick laden (Zwei-Klick-Lösung) oder youtube-nocookie.com verwenden.'));
  }

  const trackCookies = s.cookies.filter((c) => TRACKING_COOKIES.test(c.name));
  if (trackCookies.length) {
    b.push(problem('cookies-vor-einwilligung', 'recht', 'hoch', 'Tracking-Cookies ohne Einwilligung gesetzt',
      `Gesetzt ohne Zustimmung: ${[...new Set(trackCookies.map((c) => c.name))].join(', ')}.`,
      'Diese Cookies erst nach Einwilligung setzen.'));
  } else b.push(ok('cookies-vor-einwilligung', 'recht', 'Keine Tracking-Cookies vor der Einwilligung', s.cookies.length ? `${s.cookies.length} technisch wirkende Cookies gesetzt.` : 'Keine Cookies gesetzt.'));

  const brauchtBanner = tracking.length || trackCookies.length || einb.length || fonts;
  if (brauchtBanner && !banner) {
    b.push(problem('consent-banner', 'recht', 'mittel', 'Kein Einwilligungs-Banner erkennbar',
      'Die Seite nutzt Dienste, die eine Einwilligung brauchen, zeigt aber keinen erkennbaren Banner.',
      'Einwilligungs-Banner mit gleichwertigem „Ablehnen“-Knopf einbauen.'));
  } else if (!brauchtBanner) {
    b.push(ok('consent-banner', 'recht', 'Kein Einwilligungs-Banner erkannt, keine Tracking-Dienste beim Laden erkannt', 'Beim Laden der Startseite wurden keine Dienste erkannt, die typischerweise eine Einwilligung erfordern. Das betrifft nur die Startseite und nur bekannte Dienste.'));
  } else b.push(ok('consent-banner', 'recht', 'Einwilligungs-Banner erkannt'));

  const insecure = s.cookies.filter((c) => !TRACKING_COOKIES.test(c.name) && eigeneDomain(c.domain.replace(/^\./, ''), url.hostname) && (!c.secure || c.sameSite === 'None' && !c.secure));
  if (insecure.length) {
    b.push(hinweis('cookie-flags', 'sicherheit', 'Cookies ohne Secure-Flag',
      `${insecure.map((c) => c.name).join(', ')} wird auch über unverschlüsselte Verbindungen gesendet.`, 'Secure (und wo möglich HttpOnly, SameSite=Lax) setzen.'));
  }

  if (s.mixed.length) {
    b.push(problem('mixed-content', 'sicherheit', 'mittel', 'Unverschlüsselte Inhalte auf https-Seite', s.mixed.slice(0, 5).join(', '), 'Alle Ressourcen über https laden.'));
  }
  return b;
}
