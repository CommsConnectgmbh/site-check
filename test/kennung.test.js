import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pruefe } from '../src/pruefen.js';
import { starteServer, testOptionen } from './hilfen.js';

const KENNUNG = 'Mozilla/5.0 (compatible; site-check/0.1; +https://example.test/info)';

test('userAgent-Option: jede Anfrage (Abruf, Proben, Prüf-Browser) trägt die Kennung; Proben lesen höchstens 512 Bytes', { timeout: 90_000 }, async () => {
  const kennungen = [];
  const limits = new Map();
  const server = await starteServer(async (req, res, { pfad }) => {
    kennungen.push(`${pfad} ${req.headers['user-agent']}`);
    if (pfad === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end('<!doctype html><title>t</title><img src="/bild.png"><a href="/impressum">Impressum</a>');
    }
    if (pfad === '/.env') {
      // Echte Geheimdatei mit viel Inhalt: nur der Anfang darf gelesen werden.
      const inhalt = 'API_KEY=abc\n' + 'X'.repeat(20_000);
      res.writeHead(200, { 'content-type': 'text/plain' });
      return res.end(inhalt);
    }
    res.writeHead(404); res.end();
  });
  try {
    const zaehlend = (u, o = {}) => { limits.set(new URL(u).pathname, o.maxBytes); return server.abruf(u, o); };
    const e = await pruefe('kennung.test', testOptionen(server, { userAgent: KENNUNG, abruf: zaehlend }));
    for (const p of ['/.env', '/.git/config', '/backup.sql']) assert.equal(limits.get(p), 512, `${p} höchstens 512 Bytes`);
    assert.ok(kennungen.length > 3);
    const fremd = kennungen.filter((k) => !k.endsWith(KENNUNG));
    assert.deepEqual(fremd, [], 'alle Anfragen mit eigener Kennung');
    assert.ok(e.befunde.some((b) => b.id === 'datei:/.env' && b.status === 'problem'), '.env erkannt trotz 512-Byte-Limit');
  } finally {
    await server.schliessen();
  }
});
