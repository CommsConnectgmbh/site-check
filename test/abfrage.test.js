// Bot-Abfrage (Vercel Security Checkpoint u. Ä.): Antworten der Abfrageseite dürfen
// nie als Befund der echten Seite gewertet werden, sondern nur als „nicht prüfbar“.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pruefe } from '../src/pruefen.js';
import { botSchutz } from '../src/abfrage.js';
import { HEADER_PRUEFUNGEN } from '../src/checks/header.js';
import { starteServer, testOptionen } from './hilfen.js';

const CHECKPOINT = '<!doctype html><html><head><title>Vercel Security Checkpoint</title></head><body>We\'re verifying your browser</body></html>';
const challenge = (res, { kopf = true } = {}) => {
  res.writeHead(kopf ? 429 : 403, { 'content-type': 'text/html', ...(kopf ? { 'x-vercel-mitigated': 'challenge' } : {}) });
  res.end(CHECKPOINT);
};
const GUTE_HEADER = {
  'content-type': 'text/html; charset=utf-8',
  'strict-transport-security': 'max-age=63072000; includeSubDomains',
  'content-security-policy': "default-src 'self'; frame-ancestors 'self'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'permissions-policy': 'camera=()',
};
const status = (e, id) => e.befunde.filter((b) => b.id === id).map((b) => b.status);

test('Abfrage-Erkennung: Header, Statusseite, Titel; kein Fehlalarm bei Artikeln über den Checkpoint', () => {
  const h = (o) => new Headers(o);
  assert.equal(botSchutz({ status: 429, headers: h({ 'x-vercel-mitigated': 'Challenge' }), text: '' }), 'Vercel');
  assert.equal(botSchutz({ status: 200, headers: h({}), text: Buffer.from(CHECKPOINT) }), 'Browser-Abfrage');
  assert.equal(botSchutz({ status: 200, headers: h({}), text: '<title>Blog</title><p>So funktioniert der Vercel Security Checkpoint</p>' }), null);
  assert.equal(botSchutz({ ok: false, fehler: 'x' }), null);
});

for (const [name, kopf] of [['Header x-vercel-mitigated', true], ['nur Abfrageseite (403)', false]]) {
  test(`Startseite hinter Vercel-Abfrage (${name}): Header-Prüfungen „nicht prüfbar“ statt „fehlt“`, async () => {
    const server = await starteServer((req, res) => challenge(res, { kopf }));
    try {
      const e = await pruefe('abfrage.test', testOptionen(server));
      assert.ok(e.geblockt);
      for (const [id] of HEADER_PRUEFUNGEN) assert.deepEqual(status(e, id), ['nicht_pruefbar'], id);
      assert.deepEqual(status(e, 'https-weiterleitung'), ['nicht_pruefbar']);
      for (const id of ['dateien', 'geheimnisse', 'browser', 'impressum-link', 'datenschutz-link']) assert.deepEqual(status(e, id), ['nicht_pruefbar'], id);
      // Einzig das Zertifikat (eigene TLS-Verbindung) darf bewertet sein.
      const bewertet = e.befunde.filter((b) => b.status !== 'nicht_pruefbar').map((b) => b.id);
      assert.deepEqual(bewertet, ['zertifikat']);
    } finally {
      await server.schliessen();
    }
  });
}

test('Abfrage erst nach der Startseite (Folgeanfragen): jede abhängige Prüfung meldet „nicht prüfbar“', { timeout: 120_000 }, async () => {
  let startseiteGeliefert = false;
  const server = await starteServer((req, res, { pfad }) => {
    if (pfad === '/' && req.headers['x-test-schema'] === 'https:' && !startseiteGeliefert) {
      startseiteGeliefert = true;
      res.writeHead(200, GUTE_HEADER);
      return res.end('<!doctype html><title>Start</title><script src="/app.js"></script><a href="/impressum">Impressum</a><a href="/datenschutz">Datenschutz</a>');
    }
    challenge(res);
  });
  try {
    const e = await pruefe('spaet.test', testOptionen(server));
    assert.ok(!e.geblockt);
    // Header der echten Startseite werden normal bewertet
    for (const [id] of HEADER_PRUEFUNGEN) assert.deepEqual(status(e, id), ['ok'], id);
    for (const id of ['https-weiterleitung', 'dateien', 'security-txt', 'browser', 'impressum-angaben', 'datenschutz-angaben']) {
      assert.deepEqual(status(e, id), ['nicht_pruefbar'], id);
    }
    assert.match(e.befunde.find((b) => b.id === 'geheimnisse-unvollstaendig').detail, /Bot-Schutz/);
    // Kein einziger Befund darf aus einer Abfrageseite abgeleitet sein
    assert.deepEqual(e.befunde.filter((b) => b.status === 'problem').map((b) => b.id), []);
    assert.equal(e.titel, '');
  } finally {
    await server.schliessen();
  }
});
