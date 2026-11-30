// Einheitliches Format für Prüfergebnisse.
// bereich: 'sicherheit' | 'recht' | 'vorschau' (Link-Vorschau: og:image, og:title, og:description)
// schwere: 'hoch' | 'mittel' | 'niedrig' | 'info'
// status:  'ok' | 'problem' | 'hinweis' | 'nicht_pruefbar'
export function befund({ id, bereich, schwere = 'info', status, titel, detail = '', tipp = '' }) {
  return { id, bereich, schwere, status, titel, detail, tipp };
}

export const ok = (id, bereich, titel, detail = '') => befund({ id, bereich, status: 'ok', titel, detail });
export const problem = (id, bereich, schwere, titel, detail, tipp) =>
  befund({ id, bereich, schwere, status: 'problem', titel, detail, tipp });
export const hinweis = (id, bereich, titel, detail, tipp) =>
  befund({ id, bereich, schwere: 'niedrig', status: 'hinweis', titel, detail, tipp });
export const nichtPruefbar = (id, bereich, titel, detail) =>
  befund({ id, bereich, status: 'nicht_pruefbar', titel, detail });

/** Maskiert einen gefundenen Geheimwert: nur Anfang und Länge bleiben sichtbar. */
export function maskiere(wert) {
  const s = String(wert);
  if (s.length <= 8) return '•'.repeat(s.length);
  return `${s.slice(0, 6)}…(${s.length} Zeichen)`;
}
