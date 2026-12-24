// Widerrufsfunktion in Onlineshops (§ 356a BGB) und Umweltaussagen (Anhang zu § 3 Abs. 3 UWG, Nr. 4a bis 4c).
// Wertet nur Links und Text der ohnehin geladenen Startseite aus: keine eigene Anfrage, kein Klick.
// Das sind automatische Hinweise, keine Rechtsberatung. Text der Seite erscheint nie im Befund.
import { befund, ok, nichtPruefbar } from '../befund.js';
import { seitenGrund } from '../abfrage.js';
import { normalisiereText } from '../text.js';

const BEREICH = 'recht';
const WIDERRUF = 'widerruf-funktion';
const UMWELT = 'umwelt-aussage';

export const wettbewerbNichtPruefbar = (grund) => [
  nichtPruefbar(WIDERRUF, BEREICH, 'Widerrufsfunktion', grund),
  nichtPruefbar(UMWELT, BEREICH, 'Umweltaussagen', grund),
];

// Ein Shop gibt sich hier nur durch einen Link zum Warenkorb zu erkennen, am sichtbaren Text oder am Ende des Pfads.
const KORB_TEXT = /^(?:(?:zum|mein|ihr) )?(?:(?:warenkorb|einkaufswagen|einkaufskorb)(?:[ :()\d.,€]|artikel|ansehen|anzeigen|öffnen)*|(?:(?:shopping )?cart|shopping bag|basket)[ :()\d.,€]*)$/i;
const KORB_PFAD = /^\/(?:[\w-]+\/){0,2}(?:warenkorb|einkaufswagen|cart|shopping-cart|basket)(?:\.\w{2,5})?\/?$/i;

export function hatWarenkorb(links = []) {
  return links.some((l) => {
    if (!URL.canParse(l.href) || !/^https?:/.test(l.href)) return false;
    return KORB_TEXT.test(normalisiereText(l.sichtbar).replace(/\n/g, ' ')) || KORB_PFAD.test(new URL(l.href).pathname);
  });
}

// „Vertrag widerrufen“ und gleichbedeutende Beschriftungen. Belehrung, Muster-Formular und der Widerruf
// einer Einwilligung sind keine Widerrufsfunktion.
const WIDERRUF_TEXT = new RegExp([
  '(?:vertrag|verträge|bestellung|kauf)(?: (?:hier|jetzt|online|direkt|einfach)){0,2} widerrufen',
  'widerruf (?:hier |jetzt |online )?(?:erklären|einreichen|absenden|starten|bestätigen)',
  'online-widerruf(?!s)', 'widerrufs(?:funktion|button)',
  'withdraw from (?:(?:the|this|your|my|a) )?contract',
].map((m) => `(?<![\\p{L}-])${m}(?!\\p{L})`).join('|'), 'iu');

/** Sucht im sichtbaren Text und einzeln in Links und Knöpfen: Im Text verschmelzen Nachbarn ohne Leerzeichen. */
export function hatWiderrufsfunktion({ links = [], knoepfe = [], text = '' }) {
  return [text, ...knoepfe, ...links.map((l) => l.sichtbar)].some((t) => WIDERRUF_TEXT.test(normalisiereText(t)));
}

/** Wertet das Ergebnis von ladeSeite aus. */
export function pruefeWiderruf(seite) {
  const grund = seitenGrund(seite);
  if (grund) return nichtPruefbar(WIDERRUF, BEREICH, 'Widerrufsfunktion', grund);
  const tipp = 'Wenn Verbraucher über Ihre Website Verträge schließen und ein Widerrufsrecht haben, muss die Widerrufsfunktion während der gesamten Widerrufsfrist ständig verfügbar, hervorgehoben platziert und leicht zugänglich sein. Beschriften Sie die Funktion gut lesbar mit „Vertrag widerrufen“ oder einer gleichbedeutenden eindeutigen Formulierung. Zur Orientierung dient § 356a BGB.';
  if (hatWiderrufsfunktion({ links: seite.links, knoepfe: seite.knoepfe, text: seite.textOhneAuswahl ?? seite.textVoll ?? seite.text })) {
    return befund({
      id: WIDERRUF, bereich: BEREICH, status: 'nicht_pruefbar', tipp,
      titel: 'Mögliche Widerrufsfunktion auf der Startseite gefunden',
      detail: 'Auf Ihrer Startseite wurde eine typische Beschriftung für eine Widerrufsfunktion gefunden. Der Check kann nicht feststellen, ob die Funktion funktioniert und für Ihre Verträge gilt. Bitte prüfen Sie beides selbst.',
    });
  }
  if (!hatWarenkorb(seite.links)) return ok(WIDERRUF, BEREICH, 'Kein Warenkorblink auf der Startseite gefunden');
  return befund({
    id: WIDERRUF, bereich: BEREICH, status: 'hinweis', tipp,
    titel: 'Warenkorb erkannt, keine Widerrufsfunktion auf der Startseite gefunden',
    detail: 'Auf Ihrer Startseite wurde ein Warenkorblink gefunden. Der Check hat dort im sichtbaren Text keine typische Beschriftung für eine Widerrufsfunktion gefunden. Die Funktion kann anders beschriftet sein oder sich in einem zugeklappten Menü, im Kundenkonto oder auf einer anderen Seite befinden.',
  });
}

// Feste Liste. „Nachhaltig“ und „grün“ fehlen bewusst: Sie stehen zu oft für etwas anderes.
const BEUGUNG = '(?:er)?(?:e[mnrs]?)?';
const BEGRIFFE = [
  ...['umweltfreundlich', 'umweltschonend', 'umweltgerecht', 'umweltverträglich', 'klimafreundlich', 'klimaschonend', 'klimaneutral', 'klimapositiv'].map((b) => [b, b + BEUGUNG]),
  ['CO2-neutral', `CO[2₂][- ]?neutral${BEUGUNG}`],
  ['biologisch abbaubar', `biologisch abbaubar${BEUGUNG}`],
  ...['eco-friendly', 'environmentally friendly', 'climate neutral', 'climate positive', 'carbon neutral'].map((b) => [b, b.replace(/[ -]/, '[- ]')]),
].map(([name, muster]) => [name, new RegExp(`(?<![\\p{L}\\p{N}])${muster}(?![\\p{L}\\p{N}])`, 'iu')]);

/** Gefundene Begriffe in der Schreibweise der Liste, nie der Wortlaut der Seite. */
export function findeUmweltbegriffe(text) {
  const t = normalisiereText(text);
  return BEGRIFFE.filter(([, re]) => re.test(t)).map(([name]) => name);
}

/** Wertet das Ergebnis von ladeSeite aus. */
export function pruefeUmwelt(seite) {
  const grund = seitenGrund(seite);
  if (grund) return nichtPruefbar(UMWELT, BEREICH, 'Umweltaussagen', grund);
  const begriffe = findeUmweltbegriffe(seite.textOhneAuswahl ?? seite.textVoll ?? seite.text);
  if (!begriffe.length) return ok(UMWELT, BEREICH, 'Keiner der gesuchten Umweltbegriffe auf der Startseite gefunden');
  return befund({
    id: UMWELT, bereich: BEREICH, status: 'hinweis',
    titel: 'Hinweis auf eine Umweltaussage auf der Startseite gefunden',
    detail: `Im Text Ihrer Startseite wurden folgende Begriffe gefunden: ${begriffe.map((b) => `„${b}“`).join(', ')}. Der Check kann nicht beurteilen, worauf sich die Aussagen beziehen, ob sie verneint werden oder ob Nachweise vorliegen.`,
    tipp: 'Wenn Sie mit einer Umweltaussage werben, benennen Sie konkret, worauf sie sich bezieht, und halten Sie die Nachweise bereit. Zur Orientierung dient der Anhang zu § 3 Abs. 3 UWG, Nr. 4a bis 4c.',
  });
}
