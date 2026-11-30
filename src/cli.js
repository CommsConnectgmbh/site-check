#!/usr/bin/env node
// Aufruf: sicherheits-check <adresse> [<adresse> ...] [--json] [--nur-probleme]
import { pruefe, punkte } from './pruefen.js';

const args = process.argv.slice(2);
const json = args.includes('--json');
const nurProbleme = args.includes('--nur-probleme');
const ziele = args.filter((a) => !a.startsWith('--'));
if (!ziele.length) {
  console.error('Aufruf: sicherheits-check <adresse> [...] [--json] [--nur-probleme]');
  process.exit(2);
}

const ZEICHEN = { ok: '✓', problem: '✗', hinweis: '!', nicht_pruefbar: '?' };
const RANG = { hoch: 0, mittel: 1, niedrig: 2, info: 3 };

const ergebnisse = [];
for (const z of ziele) {
  try {
    const e = await pruefe(z);
    e.punkte = punkte(e.befunde);
    ergebnisse.push(e);
    if (!json) {
      console.log(`\n## ${e.url}  (${e.geblockt || e.punkte === null ? 'nicht bewertbar' : `${e.punkte}/100`}, ${Math.round(e.dauerMs / 1000)} s)`);
      for (const [bereich, ueberschrift] of [['sicherheit', 'Sicherheit'], ['recht', 'Recht'], ['vorschau', 'Link-Vorschau']]) {
        const liste = e.befunde
          .filter((b) => b.bereich === bereich && (!nurProbleme || b.status === 'problem' || b.status === 'hinweis'))
          .sort((a, b) => (a.status === 'ok') - (b.status === 'ok') || RANG[a.schwere] - RANG[b.schwere]);
        if (!liste.length) continue;
        console.log(`### ${ueberschrift}`);
        for (const b of liste) {
          const s = b.status === 'problem' ? ` [${b.schwere}]` : '';
          console.log(`${ZEICHEN[b.status]} ${b.titel}${s}${b.detail && b.status !== 'ok' ? ` – ${b.detail}` : ''}`);
          if (b.tipp && b.status !== 'ok') console.log(`    → ${b.tipp}`);
        }
      }
    }
  } catch (err) {
    ergebnisse.push({ url: z, fehler: err.message });
    if (!json) console.log(`\n## ${z}\n? Nicht prüfbar: ${err.message}`);
  }
}
if (json) console.log(JSON.stringify(ergebnisse, null, 2));
