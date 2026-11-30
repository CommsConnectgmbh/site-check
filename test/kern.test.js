import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalisiere, istNichtOeffentlich, pruefeAufloesung, ZielFehler } from '../src/ziel.js';
import { pruefeImpressumText, pruefeDatenschutzText, findeLink, IMPRESSUM_TEXT, IMPRESSUM_HREF } from '../src/checks/recht.js';
import { durchsuche, istServiceRoleJwt } from '../src/checks/geheimnisse.js';
import { botSchutz, htmlZuText, punkte } from '../src/pruefen.js';
import { pruefeHeader } from '../src/checks/header.js';

const jwt = (payload) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.c2lnbmF0dXJlc2lnbmF0dXJl`;

test('Ziel: normalisiert und lehnt Unzulässiges ab', () => {
  assert.equal(normalisiere('example.de').href, 'https://example.de/');
  for (const x of ['ftp://example.de', 'http://127.0.0.1', 'https://[::1]/', 'https://localhost', 'https://intern.local',
    'https://user:pw@example.de', 'https://example.de:8443/', 'javascript:alert(1)', '']) {
    assert.throws(() => normalisiere(x), ZielFehler, x);
  }
});

test('Ziel: private und reservierte Adressen werden erkannt', () => {
  for (const ip of ['10.0.0.1', '127.0.0.1', '169.254.169.254', '172.16.5.4', '192.168.1.1', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1']) {
    assert.equal(istNichtOeffentlich(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '76.76.21.21', '2606:4700::1111']) assert.equal(istNichtOeffentlich(ip), false, ip);
});

test('Ziel: Domain mit privater Auflösung (DNS-Rebinding-Vorstufe) wird abgelehnt', async () => {
  await assert.rejects(pruefeAufloesung('boese.example', async () => [{ address: '93.184.216.34' }, { address: '10.1.2.3' }]), ZielFehler);
  assert.deepEqual(await pruefeAufloesung('gut.example', async () => [{ address: '93.184.216.34' }]), ['93.184.216.34']);
});

test('Impressum: vollständiges GmbH-Impressum ohne Problem', () => {
  const t = 'Angaben gemäß § 5 DDG\nMuster GmbH\nHauptstraße 1\n80331 München\nGeschäftsführer: Max Muster\nHandelsregister: Amtsgericht München, HRB 123456\nUSt-IdNr.: DE123456789\nTelefon: +49 89 123456\nE-Mail: info@muster.de';
  const b = pruefeImpressumText(t);
  assert.equal(b.filter((x) => x.status === 'problem').length, 0, JSON.stringify(b));
  assert.equal(b.filter((x) => x.status === 'hinweis').length, 0, JSON.stringify(b));
});

test('Impressum: fehlende Angaben, TMG und OS-Plattform werden gemeldet', () => {
  const t = 'Muster GmbH\nAngaben gemäß § 5 TMG\nOnline-Streitbeilegung: https://ec.europa.eu/consumers/odr';
  const ids = pruefeImpressumText(t).map((x) => `${x.id}:${x.status}`);
  assert.ok(ids.includes('impressum-angaben:problem'));
  assert.ok(ids.includes('impressum-tmg:hinweis'));
  assert.ok(ids.includes('impressum-os:hinweis'));
  assert.ok(ids.includes('impressum-kontakt:hinweis'));
});

test('Impressum: österreichische PLZ und [at]-Schreibweise werden erkannt', () => {
  const t = 'Max Muster\nGolfweg 3\n5020 Salzburg\nE-Mail: hallo [at] muster [dot] at\nTel. 0662 123456';
  assert.equal(pruefeImpressumText(t).filter((x) => x.status === 'problem').length, 0);
});

test('Datenschutz: erkannte, aber nicht erwähnte Dienste werden gemeldet', () => {
  const t = 'Verantwortlicher ... Auskunft, Löschung ... Beschwerderecht bei der Aufsichtsbehörde ... Rechtsgrundlage Art. 6 ... Wir nutzen Google Fonts.';
  const b = pruefeDatenschutzText(t, ['Google Fonts', 'Meta/Facebook Pixel']);
  const p = b.find((x) => x.id === 'datenschutz-dienste');
  assert.ok(p && /Meta/.test(p.detail) && !/Google Fonts/.test(p.detail));
});

test('Links: Impressum per Text oder Pfad gefunden', () => {
  assert.equal(findeLink([{ text: 'Impressum', href: 'https://x.de/i' }], IMPRESSUM_TEXT, IMPRESSUM_HREF), 'https://x.de/i');
  assert.equal(findeLink([{ text: 'Rechtliches', href: 'https://x.de/legal/impressum' }], IMPRESSUM_TEXT, IMPRESSUM_HREF), 'https://x.de/legal/impressum');
  assert.equal(findeLink([{ text: 'Start', href: 'https://x.de/' }], IMPRESSUM_TEXT, IMPRESSUM_HREF), null);
});

test('Schlüssel: Geheimnisse ja, öffentliche Schlüssel nein', () => {
  const geheim = `const a="sk_live_${'a'.repeat(24)}"; const b="${jwt({ role: 'service_role', iss: 'supabase' })}";`;
  const ids = durchsuche(geheim, 'x').map((t) => t.id).sort();
  assert.deepEqual(ids, ['stripe-secret', 'supabase-service-role']);
  const oeffentlich = `const k="pk_live_${'a'.repeat(24)}"; const anon="${jwt({ role: 'anon' })}"; const p="sb_publishable_abcdefghijklmnopqrstuv";`;
  assert.equal(durchsuche(oeffentlich, 'x').length, 0);
  assert.equal(istServiceRoleJwt(jwt({ role: 'anon' })), false);
});

test('Bot-Schutz: Vercel und Cloudflare werden erkannt, normale Seiten nicht', () => {
  const h = (o) => new Headers(o);
  assert.equal(botSchutz({ status: 403, headers: h({ 'x-vercel-mitigated': 'challenge' }), text: '' }), 'Vercel');
  assert.equal(botSchutz({ status: 403, headers: h({ 'cf-mitigated': 'challenge' }), text: '' }), 'Cloudflare');
  assert.equal(botSchutz({ status: 403, headers: h({}), text: '<title>Vercel Security Checkpoint</title>' }), 'Browser-Abfrage');
  assert.equal(botSchutz({ status: 200, headers: h({}), text: 'Willkommen' }), null);
});

test('Header: vollständige Header ohne Problem, fehlende werden gemeldet', () => {
  const gut = new Headers({
    'strict-transport-security': 'max-age=63072000; includeSubDomains',
    'content-security-policy': "default-src 'self'; script-src 'self' 'nonce-abc'; frame-ancestors 'self'",
    'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'permissions-policy': 'camera=()',
  });
  assert.equal(pruefeHeader(gut).filter((b) => b.status !== 'ok').length, 0);
  const leer = pruefeHeader(new Headers({ 'x-powered-by': 'Next.js' }));
  for (const id of ['hsts', 'csp', 'clickjacking', 'nosniff', 'referrer', 'permissions', 'versionsleck']) {
    assert.ok(leer.find((b) => b.id === id && b.status !== 'ok'), id);
  }
});

test('Text und Punkte', () => {
  assert.equal(htmlZuText('<p>a&nbsp;b</p><script>x()</script><div>c&#64;d.de</div>'), 'a b\nc@d.de');
  assert.equal(punkte([{ status: 'problem', schwere: 'hoch' }, { status: 'hinweis' }, { status: 'ok' }]), 73);
});

test('Abruf: Host mit interner Auflösung wird nie kontaktiert', async () => {
  const { abrufen } = await import('../src/http.js');
  const r = await abrufen('https://rebind.example/', { aufloeser: async () => [{ address: '127.0.0.1' }] });
  assert.equal(r.ok, false);
  assert.match(r.fehler, /nicht öffentliche Adresse/);
});

test('Pinning: Lookup liefert nur die geprüfte Adresse, in beiden Aufrufformen', async () => {
  const { gepinnterLookup } = await import('../src/http.js');
  const lookup = gepinnterLookup('x.example', '93.184.216.34');
  await new Promise((res) => lookup('x.example', { all: true }, (e, a) => { assert.equal(e, null); assert.deepEqual(a, [{ address: '93.184.216.34', family: 4 }]); res(); }));
  await new Promise((res) => lookup('x.example', {}, (e, a, f) => { assert.equal(a, '93.184.216.34'); assert.equal(f, 4); res(); }));
  await new Promise((res) => lookup('anders.example', {}, (e) => { assert.ok(e instanceof Error); res(); }));
  const v6 = gepinnterLookup('y.example', '2606:4700::1111');
  await new Promise((res) => v6('y.example', {}, (e, a, f) => { assert.equal(f, 6); res(); }));
});

test('Impressum (Codex-Fall): ohne Straße, Registernummer und Namen kein Grün', () => {
  const t = 'Beispiel GmbH, 10115 Berlin, info@example.org, Handelsregister, Geschäftsführer';
  const p = pruefeImpressumText(t).find((x) => x.id === 'impressum-angaben');
  assert.equal(p.status, 'problem');
  for (const k of ['Straße und Hausnummer', 'Registernummer', 'Name der vertretungsberechtigten Person']) assert.match(p.detail, new RegExp(k));
});

test('Impressum: übliche Straßenformen werden erkannt', () => {
  for (const s of ['Hauptstraße 1', 'Golfweg 12-14', 'Am Markt 3a', 'Marienplatz 8', 'Leopoldstr. 21']) {
    const t = `Max Muster\n${s}\n80331 München\nE-Mail: a@b.de\nTel. 089 123456`;
    assert.equal(pruefeImpressumText(t).filter((x) => x.status === 'problem').length, 0, s);
  }
});

test('Clickjacking (Codex-Fall): Platzhalter und ungültige Werte sind kein Schutz', () => {
  const h = (o) => pruefeHeader(new Headers(o)).find((b) => b.id === 'clickjacking');
  assert.equal(h({ 'content-security-policy': "default-src 'self'; frame-ancestors *" }).status, 'problem');
  assert.equal(h({ 'content-security-policy': "default-src 'self'; frame-ancestors https:" }).status, 'problem');
  assert.equal(h({ 'x-frame-options': 'ALLOWALL' }).status, 'problem');
  assert.equal(h({ 'content-security-policy': "frame-ancestors *", 'x-frame-options': 'DENY' }).status, 'problem');
  assert.equal(h({ 'content-security-policy': "frame-ancestors 'self' https://partner.example" }).status, 'ok');
  assert.equal(h({ 'x-frame-options': 'sameorigin' }).status, 'ok');
});

test('Schlüssel (Codex-Fall): Quelle wird ohne Parameter ausgegeben', async () => {
  const { quelleOhneParameter } = await import('../src/checks/geheimnisse.js');
  const key = `sk_live_${'b'.repeat(24)}`;
  assert.equal(quelleOhneParameter(`https://x.de/app.js?token=${key}#frag`), 'https://x.de/app.js?…');
  assert.ok(!quelleOhneParameter(`https://x.de/app.js?token=${key}`).includes(key));
});

test('Punktwert: kein Wert, wenn die Hälfte oder mehr nicht prüfbar ist', () => {
  const np = { status: 'nicht_pruefbar', schwere: 'info' };
  assert.equal(punkte([]), null);
  assert.equal(punkte([np, np, { status: 'ok' }, { status: 'ok' }]), null);
  assert.equal(punkte([np, { status: 'ok' }, { status: 'ok' }]), 100);
  assert.equal(punkte([np, np, np, { status: 'problem', schwere: 'hoch' }]), null);
});
