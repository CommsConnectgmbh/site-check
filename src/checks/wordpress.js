// WordPress nur am ausgelieferten HTML und an bereits sichtbaren Dateiadressen erkennen.
import { befund, hinweis, ok, problem } from '../befund.js';
import { entitiesAufloesen } from '../text.js';
import pluginSlugs from '../daten/wp-plugins.json' with { type: 'json' };

const BEREICH = 'sicherheit';
const SLUG = /^[a-z0-9_-]{1,80}$/;
const VERSION = /^\d+(?:\.\d+){0,3}$/;
const WP_PFAD = /\/wp-(?:content|includes)\//;
const OEFFENTLICHE_PLUGINS = new Set(pluginSlugs);
const MAX_TAG_ZEICHEN = 4000;
const VERZEICHNIS = 'https://api.wordpress.org/';
const PLUGIN_FELDER = ['versions', 'sections', 'description', 'short_description', 'reviews',
  'banners', 'icons', 'screenshots', 'tags', 'contributors', 'ratings', 'compatibility'];
const MAX_ANTWORT_BYTES = 200_000;
const MAX_PLUGIN_ABFRAGEN = 15;
const MAX_GLEICHZEITIG = 4;
const GESAMT_MS = 8000;

function versionOderLeer(wert) {
  return typeof wert === 'string' && VERSION.test(wert) ? wert : '';
}

function attribute(tag) {
  const werte = Object.create(null);
  for (const [, name, doppelt, einfach, frei] of tag.matchAll(/([^\s=<>/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g)) {
    werte[name.toLowerCase()] ??= entitiesAufloesen(doppelt ?? einfach ?? frei ?? '').trim();
  }
  return werte;
}

export function erkenneWordPress(html, adressen = [], { host = 'seite.invalid' } = {}) {
  const quelltext = String(html ?? '');
  const basis = new URL(`https://${host}/`);
  const eigenerHost = basis.hostname.replace(/^www\./, '');
  let istWordPress = false;
  let kernVersion = '';
  const dateien = [...adressen];
  // Ganze Tags lesen, damit Beispiele in Attributen nicht als eigene Tags zählen.
  const tags = /<!--[\s\S]*?(?:-->|$)|<(\/?)([a-z][^\s/>]*)(?=[\s/>])((?:"[^"]*(?:"|$)|'[^']*(?:'|$)|[^"'>])*)(?:>|$)/gi;
  const beispiele = [];
  let treffer;
  while ((treffer = tags.exec(quelltext))) {
    const [tag, schliesst, name, rohAttribute] = treffer;
    if (!name || !tag.endsWith('>')) continue;
    const element = name.toLowerCase();
    if (['code', 'pre', 'template'].includes(element)) {
      if (!schliesst) beispiele.push(element);
      else if (beispiele.at(-1) === element) beispiele.pop();
      continue;
    }
    if (!schliesst && ['script', 'style', 'title', 'textarea', 'xmp', 'iframe', 'noembed', 'noframes', 'noscript'].includes(element)) {
      const ende = new RegExp(`</${element}(?=[\\s/>])[^>]*>`, 'gi');
      ende.lastIndex = tags.lastIndex;
      tags.lastIndex = ende.exec(quelltext) ? ende.lastIndex : quelltext.length;
    }
    if (schliesst || beispiele.length || tag.length > MAX_TAG_ZEICHEN || !['meta', 'link', 'script'].includes(element)) continue;
    const a = attribute(rohAttribute);
    if (element === 'meta' && a.name?.toLowerCase() === 'generator') {
      const generator = a.content?.match(/^WordPress(?:\s+(\S+))?(?:\s|$)/i);
      if (generator) {
        istWordPress = true;
        kernVersion ||= versionOderLeer(generator[1]);
      }
    }
    if (element === 'link') {
      const rel = a.rel?.toLowerCase().split(/\s+/) || [];
      if (rel.includes('https://api.w.org/')) istWordPress = true;
      if (rel.includes('stylesheet') && a.href) dateien.push(a.href);
    }
    if (element === 'script' && a.src) dateien.push(a.src);
  }

  const eigeneDateien = new Map();
  const kernVersionen = new Map();
  for (const adresse of dateien) {
    let url;
    try { url = new URL(adresse, basis); } catch { continue; }
    if (!['http:', 'https:'].includes(url.protocol)) continue;
    if (url.hostname.replace(/^www\./, '') !== eigenerHost || !WP_PFAD.test(url.pathname)) continue;
    istWordPress = true;
    url.hash = '';
    if (eigeneDateien.has(url.href)) continue;
    const version = versionOderLeer(url.searchParams.get('ver'));
    eigeneDateien.set(url.href, { pfad: url.pathname, version });
    if (version && url.pathname.includes('/wp-includes/')) {
      kernVersionen.set(version, (kernVersionen.get(version) || 0) + 1);
    }
  }
  let dateiKernVersion = '';
  let haeufigkeit = 0;
  for (const [version, anzahl] of kernVersionen) {
    if (anzahl <= haeufigkeit) continue;
    dateiKernVersion = version;
    haeufigkeit = anzahl;
  }

  const plugins = new Map();
  const themes = new Map();
  for (const { pfad, version } of eigeneDateien.values()) {
    const erweiterung = pfad.match(/\/wp-content\/(plugins|themes)\/([^/]+)\/.+/);
    if (!erweiterung) continue;
    const [, art, slug] = erweiterung;
    if (!SLUG.test(slug)) continue;
    const istPlugin = art === 'plugins';
    const liste = istPlugin ? plugins : themes;
    if (istPlugin && liste.size >= 40 && !liste.has(slug)) continue;
    const sichtbar = istPlugin && version === (kernVersion || dateiKernVersion) ? '' : version;
    if (!liste.get(slug)) liste.set(slug, sichtbar);
  }

  const eintraege = (liste) => [...liste].map(([slug, version]) => ({ slug, version }));
  return { istWordPress, kernVersion, plugins: eintraege(plugins), themes: eintraege(themes) };
}

export function vergleicheVersionen(a, b) {
  const links = a.split('.');
  const rechts = b.split('.');
  for (let i = 0; i < Math.max(links.length, rechts.length); i++) {
    const x = (links[i] || '').replace(/^0+/, '');
    const y = (rechts[i] || '').replace(/^0+/, '');
    if (x.length !== y.length) return Math.sign(x.length - y.length);
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

export function erzeugeWpVerzeichnis({ fetchImpl = fetch, zeitMs = 4000, signal: gesamtSignal } = {}) {
  async function liesJson(url) {
    try {
      const frist = AbortSignal.timeout(zeitMs);
      const signal = gesamtSignal ? AbortSignal.any([frist, gesamtSignal]) : frist;
      const antwort = await fetchImpl(url.href, {
        signal, credentials: 'omit', referrer: '', referrerPolicy: 'no-referrer', redirect: 'error',
      });
      if (!antwort.ok || Number(antwort.headers.get('content-length')) > MAX_ANTWORT_BYTES) {
        await antwort.body?.cancel();
        return null;
      }
      if (!antwort.body) return null;
      const leser = antwort.body.getReader();
      const puffer = Buffer.alloc(MAX_ANTWORT_BYTES);
      let bytes = 0;
      try {
        for (;;) {
          const { done, value } = await leser.read();
          if (done) break;
          if (bytes + value.byteLength > MAX_ANTWORT_BYTES) {
            await leser.cancel();
            return null;
          }
          puffer.set(value, bytes);
          bytes += value.byteLength;
        }
      } finally { leser.releaseLock(); }
      signal.throwIfAborted();
      return JSON.parse(puffer.toString('utf8', 0, bytes));
    } catch { return null; }
  }

  return {
    async kernAktuell() {
      const daten = await liesJson(new URL('core/version-check/1.7/', VERZEICHNIS));
      const angebot = daten?.offers?.[0];
      return versionOderLeer(angebot?.current) || versionOderLeer(angebot?.version);
    },
    async pluginAktuell(slug) {
      if (typeof slug !== 'string' || !SLUG.test(slug)) return '';
      const url = new URL('plugins/info/1.2/', VERZEICHNIS);
      url.search = new URLSearchParams({ action: 'plugin_information', 'request[slug]': slug });
      for (const feld of PLUGIN_FELDER) url.searchParams.set(`request[fields][${feld}]`, '0');
      const daten = await liesJson(url);
      return versionOderLeer(daten?.version);
    },
  };
}

async function holeVersionen(kernVersion, plugins, verzeichnis) {
  const ende = new AbortController();
  const quelle = verzeichnis ?? erzeugeWpVerzeichnis({ signal: ende.signal });
  const pluginVersionen = new Map();
  let kernAktuell = '';
  const aufgaben = plugins.filter((p) => p.version).slice(0, MAX_PLUGIN_ABFRAGEN).map(({ slug }) => async () => {
    const aktuell = versionOderLeer(await quelle.pluginAktuell(slug));
    if (!ende.signal.aborted) pluginVersionen.set(slug, aktuell);
  });
  if (kernVersion) aufgaben.unshift(async () => {
    const aktuell = versionOderLeer(await quelle.kernAktuell());
    if (!ende.signal.aborted) kernAktuell = aktuell;
  });
  if (!aufgaben.length) return { kernAktuell, pluginVersionen };

  let timer;
  const frist = new Promise((resolve) => {
    timer = setTimeout(() => { ende.abort(); resolve(); }, GESAMT_MS);
  });
  const arbeite = async () => {
    while (!ende.signal.aborted && aufgaben.length) {
      try { await aufgaben.shift()(); } catch { /* Verzeichnis nicht erreichbar. */ }
    }
  };
  try {
    await Promise.race([frist, Promise.all(Array.from({ length: Math.min(MAX_GLEICHZEITIG, aufgaben.length) }, arbeite))]);
  } finally { clearTimeout(timer); }
  return { kernAktuell, pluginVersionen };
}

export async function pruefeWordPress(html, adressen, { host, verzeichnis, bekanntePlugins = OEFFENTLICHE_PLUGINS } = {}) {
  const { istWordPress, kernVersion, plugins, themes } = erkenneWordPress(html, adressen, { host });
  if (!istWordPress) return [];
  const pluginAnzahl = plugins.length === 1 ? '1 Plugin' : `${plugins.length} Plugins`;
  const themeAnzahl = themes.length === 1 ? '1 Theme' : `${themes.length} Themes`;
  const befunde = [befund({ id: 'wp-erkannt', bereich: BEREICH, status: 'hinweis', titel: 'WordPress erkannt',
    detail: `${pluginAnzahl} und ${themeAnzahl} erkannt. Erkannt werden nur im ausgelieferten Seitencode sichtbare Erweiterungen. Weitere können installiert sein.` })];
  if (kernVersion) befunde.push(hinweis('wp-version-sichtbar', BEREICH, 'WordPress-Version sichtbar',
    `Das Generator-Meta-Tag nennt WordPress ${kernVersion}.`, 'Versionsangabe aus dem Generator-Meta-Tag entfernen.'));

  const oeffentlichePlugins = plugins.filter(({ slug }) => bekanntePlugins.has(slug));
  const { kernAktuell, pluginVersionen } = await holeVersionen(kernVersion, oeffentlichePlugins, verzeichnis);
  if (kernAktuell) {
    const vergleich = vergleicheVersionen(kernVersion, kernAktuell);
    if (vergleich < 0) befunde.push(problem('wp-kern-veraltet', BEREICH, 'mittel', 'WordPress-Kern veraltet',
      `Sichtbare Version ${kernVersion}, aktuelle Version ${kernAktuell}.`, 'WordPress aktualisieren.'));
    if (vergleich === 0) befunde.push(ok('wp-kern-aktuell', BEREICH, 'WordPress-Kern aktuell', `Version ${kernVersion}.`));
  }

  const veraltet = plugins.filter(({ slug, version }) => {
    const aktuell = pluginVersionen.get(slug);
    return aktuell && vergleicheVersionen(version, aktuell) < 0;
  });
  const ohneVersion = plugins.filter((p) => !p.version).length;
  const ohneTreffer = [...pluginVersionen.values()].filter((version) => !version).length;
  const ungeprueft = oeffentlichePlugins.filter(({ version }) => version).length - pluginVersionen.size;
  const nichtAbgeglichen = plugins.length - oeffentlichePlugins.length;
  // Nur Sätze mit Aussage: Nullzählungen bleiben weg.
  const abgleich = [
    ohneTreffer ? `Für ${ohneTreffer} der Plugins lieferte das Verzeichnis keine Version.` : '',
    ungeprueft ? `Bei ${ungeprueft} der Plugins blieb der Abgleich trotz sichtbarer Version offen.` : '',
    nichtAbgeglichen === 1 ? '1 Plugin wurde nicht abgeglichen, da es nicht im öffentlichen Verzeichnis geführt wird.'
      : nichtAbgeglichen > 1 ? `${nichtAbgeglichen} Plugins wurden nicht abgeglichen, da sie nicht im öffentlichen Verzeichnis geführt werden.` : '',
  ].filter(Boolean).join(' ');
  if (veraltet.length) {
    const liste = veraltet.slice(0, 10).map(({ slug, version }) => `${slug} (sichtbar ${version}, aktuell ${pluginVersionen.get(slug)})`);
    befunde.push(problem('wp-plugins-veraltet', BEREICH, 'mittel', 'Vermutlich veraltete Plugins',
      `${veraltet.length} vermutlich veraltete Plugins: ${liste.join(', ')}. Die sichtbaren Versionsangaben stammen aus den Dateiadressen und können von den installierten Versionen abweichen. ${abgleich}`.trim(),
      'Plugins aktualisieren, nicht mehr gepflegte Plugins ersetzen oder entfernen, automatische Updates und regelmäßige Wartung einrichten.'));
  } else if (plugins.length) {
    const liste = plugins.slice(0, 20).map(({ slug }) => slug);
    befunde.push(befund({ id: 'wp-plugins', bereich: BEREICH, status: 'hinweis', titel: 'WordPress-Plugins erkannt',
      detail: `${liste.join(', ')}. Anzahl der Plugins ohne erkennbare Version: ${ohneVersion} von ${plugins.length}. ${abgleich}`.trim() }));
  }
  return befunde;
}
