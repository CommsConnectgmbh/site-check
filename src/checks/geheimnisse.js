// Geheime Schlüssel im ausgelieferten HTML und JavaScript.
// Öffentlich gedachte Schlüssel (Supabase anon/publishable, Stripe pk_) sind kein Befund.
import { abrufen } from '../http.js';
import { ok, problem, hinweis, maskiere } from '../befund.js';
import { botSchutz } from '../abfrage.js';

// Zusammengesetzt, damit der Secret-Scanner des Repos die Erkennungsregel nicht selbst für ein Geheimnis hält.
const PEM = ['PRIVATE', 'KEY'].join(' ');
const PEM_KOPF = `-----BEGIN ${PEM}-----`;
const PEM_KOPF_VARIANTEN = `-----BEGIN (RSA |EC |OPENSSH )?${PEM}-----`;

export const MUSTER = [
  { id: 'stripe-secret', re: /\b(sk|rk)_live_[0-9a-zA-Z]{20,}\b/g, titel: 'Stripe-Geheimschlüssel', schwere: 'hoch' },
  { id: 'supabase-secret', re: /\bsb_secret_[0-9a-zA-Z_-]{20,}\b/g, titel: 'Supabase-Secret-Key', schwere: 'hoch' },
  { id: 'supabase-pat', re: /\bsbp_[0-9a-f]{40}\b/g, titel: 'Supabase-Zugangstoken', schwere: 'hoch' },
  { id: 'github-token', re: /\b(ghp|gho|ghs|ghu|github_pat)_[0-9A-Za-z_]{30,}\b/g, titel: 'GitHub-Token', schwere: 'hoch' },
  { id: 'aws-key', re: /\bAKIA[0-9A-Z]{16}\b/g, titel: 'AWS-Zugangsschlüssel', schwere: 'hoch' },
  { id: 'openai-key', re: /\bsk-(proj-)?[A-Za-z0-9_-]{32,}\b/g, titel: 'OpenAI-API-Key', schwere: 'hoch' },
  { id: 'anthropic-key', re: /\bsk-ant-[A-Za-z0-9_-]{30,}\b/g, titel: 'Anthropic-API-Key', schwere: 'hoch' },
  { id: 'resend-key', re: /\bre_[A-Za-z0-9]{8}_[A-Za-z0-9]{16,}\b/g, titel: 'Resend-API-Key', schwere: 'hoch' },
  { id: 'google-sa', re: new RegExp(`"private_key"\\s*:\\s*"${PEM_KOPF}`, 'g'), titel: 'Google-Dienstkonto-Schlüssel', schwere: 'hoch' },
  { id: 'private-key', re: new RegExp(PEM_KOPF_VARIANTEN, 'g'), titel: 'Privater Schlüssel', schwere: 'hoch' },
  { id: 'slack-token', re: /\bxox[baprs]-[0-9A-Za-z-]{20,}\b/g, titel: 'Slack-Token', schwere: 'hoch' },
];

const JWT = /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g;

/** Ein JWT mit role=service_role (Supabase) umgeht alle Zugriffsregeln. */
export function istServiceRoleJwt(token) {
  try {
    const nutz = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return nutz.role === 'service_role';
  } catch {
    return false;
  }
}

export function durchsuche(text, quelle) {
  const treffer = [];
  for (const m of MUSTER) {
    for (const x of text.matchAll(m.re)) treffer.push({ ...m, wert: x[0], quelle });
  }
  for (const x of text.matchAll(JWT)) {
    if (istServiceRoleJwt(x[0])) treffer.push({ id: 'supabase-service-role', titel: 'Supabase-service_role-Schlüssel', schwere: 'hoch', wert: x[0], quelle });
  }
  return treffer;
}

export function skriptQuellen(html, basis, max = 40) {
  const srcs = new Set();
  for (const m of html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)) {
    try {
      const u = new URL(m[1], basis);
      if (u.origin === new URL(basis).origin) srcs.add(u.href);
    } catch { /* ungültig */ }
  }
  for (const m of html.matchAll(/<link[^>]+href=["']([^"']+\.js)["'][^>]*>/gi)) {
    try {
      const u = new URL(m[1], basis);
      if (u.origin === new URL(basis).origin) srcs.add(u.href);
    } catch { /* ungültig */ }
  }
  return [...srcs].slice(0, max);
}

/** Quelle ohne Query und Fragment: dort können ebenfalls Schlüssel stehen. */
export function quelleOhneParameter(href) {
  try {
    const u = new URL(href);
    return `${u.origin}${u.pathname}${u.search ? '?…' : ''}`;
  } catch {
    return '(unbekannte Quelle)';
  }
}

export async function pruefeGeheimnisse(url, html, weitereSkripte = [], { abruf = abrufen } = {}) {
  const quellen = [...new Set([...skriptQuellen(html, url.href), ...weitereSkripte.filter((s) => {
    try { return new URL(s).origin === url.origin; } catch { return false; }
  })])].slice(0, 60);
  const treffer = durchsuche(html, url.href);
  const unvollstaendig = [];
  const MAX = 3_000_000;
  await Promise.all(quellen.map(async (s) => {
    const r = await abruf(s, { maxBytes: MAX, zeitlimitMs: 12_000 });
    if (r.ok && botSchutz(r)) { unvollstaendig.push(`${quelleOhneParameter(s)} (Bot-Schutz ${botSchutz(r)})`); return; }
    if (!r.ok || r.status !== 200) { unvollstaendig.push(`${quelleOhneParameter(s)} (${r.ok ? `Status ${r.status}` : r.fehler})`); return; }
    if (Buffer.byteLength(r.text) >= MAX) unvollstaendig.push(`${quelleOhneParameter(s)} (nur die ersten 3 MB gelesen)`);
    treffer.push(...durchsuche(r.text, s));
  }));
  const eindeutig = new Map();
  for (const t of treffer) eindeutig.set(`${t.id}:${t.wert}`, t);
  const befunde = [...eindeutig.values()].map((t) => problem(`geheimnis:${t.id}`, 'sicherheit', t.schwere, `${t.titel} im Browser-Code`,
    `Gefunden in ${quelleOhneParameter(t.quelle)}: ${maskiere(t.wert)}`,
    'Schlüssel sofort widerrufen und neu erzeugen, danach nur noch serverseitig verwenden.'));
  if (unvollstaendig.length) {
    befunde.push(hinweis('geheimnisse-unvollstaendig', 'sicherheit', 'Schlüsselsuche unvollständig',
      `${unvollstaendig.length} von ${quellen.length} Skripten nicht oder nur teilweise lesbar: ${unvollstaendig.slice(0, 5).join(', ')}`,
      'Diese Dateien manuell prüfen; das Ergebnis „keine Schlüssel gefunden“ gilt nur für die gelesenen Dateien.'));
  }
  if (!eindeutig.size) {
    befunde.unshift(ok('geheimnisse', 'sicherheit', 'Keine geheimen Schlüssel im gelesenen Code gefunden', `${quellen.length - unvollstaendig.length + 1} von ${quellen.length + 1} Dateien vollständig durchsucht.`));
  }
  return befunde;
}
