// Veraltete Verweise (TMG, OS-Plattform): nur echte Bezüge melden, keine historischen Einordnungen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pruefeImpressumText } from '../src/checks/recht.js';

const ids = (t) => pruefeImpressumText(t).map((b) => b.id);
const BASIS = 'Max Muster\nHauptstraße 1\n80331 München\nE-Mail: a@muster.example\nTel. 089 123456\n';

test('TMG: „vormals/früher TMG“ und Rückblicke lösen keinen Hinweis aus', () => {
  for (const s of [
    'Angaben gemäß § 5 DDG (vormals TMG)',
    'Angaben gemäß § 5 DDG (früher TMG)',
    'Angaben gemäß § 5 DDG (früher § 5 TMG)',
    'Angaben gemäß § 5 DDG, ehemals § 5 Telemediengesetz',
    'Das Telemediengesetz wurde am 14.05.2024 durch das DDG ersetzt.',
  ]) assert.ok(!ids(BASIS + s).includes('impressum-tmg'), s);
});

test('TMG: echter Verweis wird weiterhin gemeldet, auch neben einem Rückblick', () => {
  for (const s of [
    'Angaben gemäß § 5 TMG',
    'Informationspflicht laut Telemediengesetz',
    'Angaben gemäß § 5 TMG. Hinweis: Das DDG hat früher geltende Regeln geändert.',
    'Verantwortlich nach § 55 RStV und § 5 TMG.\nDas TMG wurde durch das DDG ersetzt.',
  ]) assert.ok(ids(BASIS + s).includes('impressum-tmg'), s);
});

test('OS-Plattform: Sätze über die Einstellung lösen keinen Hinweis aus', () => {
  for (const s of [
    'Die OS-Plattform der EU-Kommission wurde am 20.07.2025 eingestellt.',
    'Die Plattform zur Online-Streitbeilegung ist seit dem 20. Juli 2025 nicht mehr verfügbar.',
    'Hinweis: Die frühere OS-Plattform (ec.europa.eu/consumers/odr) wurde abgeschaltet.',
  ]) assert.ok(!ids(BASIS + s).includes('impressum-os'), s);
});

test('OS-Plattform: echter Verweis wird weiterhin gemeldet', () => {
  for (const s of [
    'Plattform der EU-Kommission zur Online-Streitbeilegung: https://ec.europa.eu/consumers/odr',
    'Die EU-Kommission stellt eine OS-Plattform bereit. Wir haben den Betrieb eingestellt? Nein.\nLink: ec.europa.eu/consumers/odr',
  ]) assert.ok(ids(BASIS + s).includes('impressum-os'), s);
});
