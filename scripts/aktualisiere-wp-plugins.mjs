import { writeFile } from 'node:fs/promises';

const SLUG = /^[a-z0-9_-]{1,80}$/;
const ZIEL = new URL('../src/daten/wp-plugins.json', import.meta.url);
const FELDER = ['name', 'version', 'author', 'author_profile', 'contributors', 'requires', 'tested',
  'requires_php', 'requires_plugins', 'compatibility', 'rating', 'ratings', 'num_ratings',
  'support_threads', 'support_threads_resolved', 'active_installs', 'downloaded', 'last_updated',
  'added', 'homepage', 'sections', 'description', 'short_description', 'reviews', 'downloadlink',
  'upgrade_notice', 'screenshots', 'tags', 'versions', 'donate_link', 'banners', 'icons',
  'business_model', 'repository_url', 'commercial_support_url'];

const slugs = new Set();
const url = new URL('https://api.wordpress.org/plugins/info/1.2/');
url.search = new URLSearchParams({
  action: 'query_plugins',
  'request[browse]': 'popular',
  'request[per_page]': '250',
});
for (const feld of FELDER) url.searchParams.set(`request[fields][${feld}]`, '0');

for (let seite = 1; seite <= 12; seite++) {
  url.searchParams.set('request[page]', String(seite));
  const antwort = await fetch(url, { signal: AbortSignal.timeout(30_000), redirect: 'error' });
  if (!antwort.ok) throw new Error(`WordPress.org, Seite ${seite}: HTTP ${antwort.status}`);
  const daten = await antwort.json();
  if (!Array.isArray(daten?.plugins)) throw new Error(`WordPress.org, Seite ${seite}: Plugin-Liste fehlt.`);
  for (const plugin of daten.plugins) {
    const slug = plugin?.slug;
    if (typeof slug === 'string' && SLUG.test(slug)) slugs.add(slug);
  }
}

await writeFile(ZIEL, `${JSON.stringify([...slugs].sort(), null, 2)}\n`);
console.log(`${slugs.size} öffentliche Plugin-Kurznamen gespeichert.`);
