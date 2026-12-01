// Impressum (§ 5 DDG) und Datenschutzerklärung: Vorhandensein und typische Pflichtangaben.
// Das sind automatische Hinweise, keine Rechtsberatung.
import { ok, problem, hinweis, nichtPruefbar } from '../befund.js';
import { normalisiereText } from '../text.js';

const IMPRESSUM_TEXT = /^(impressum|imprint|legal notice|anbieterkennzeichnung|rechtliche hinweise)$/i;
const IMPRESSUM_HREF = /\/(impressum|imprint|legal-notice|legal)(\/|$|\.|\?|#)/i;
const DATENSCHUTZ_TEXT = /^(datenschutz|datenschutzerklärung|datenschutzhinweise|privacy|privacy policy|datenschutzerklärung)$/i;
const DATENSCHUTZ_HREF = /\/(datenschutz|privacy|datenschutzerklaerung|privacy-policy)(\/|$|\.|\?|#)/i;

export function findeLink(links, textRe, hrefRe) {
  const sauber = links.filter((l) => /^https?:/.test(l.href));
  return (sauber.find((l) => textRe.test(l.text.replace(/\s+/g, ' ').trim())) || sauber.find((l) => hrefRe.test(new URL(l.href).pathname + '/')))?.href || null;
}

// Straße und Hausnummer mit typischer Endung: "Hauptstraße 1", "Golfweg 12-14", "Am Markt 3a", "Marienplatz 8"
const STRASSE = /([A-ZÄÖÜ][\wäöüß.-]*(straße|strasse|str\.|weg|platz|allee|gasse|ring|damm|ufer|markt|steig|hof|park|chaussee|pfad|zeile|kai|berg|feld|garten|graben|anger)|\b(Am|An der|An den|Im|In der|Auf der|Auf dem|Zum|Zur|Unter den)\s+[A-ZÄÖÜ][\wäöüß-]+)\s+\d{1,4}\s?[a-zA-Z]?\b/;
// Straßen ohne Endung ("Tal 30", "Neuer Wall 10", "Zeil 5") nur im Anschriftblock: Name und Hausnummer
// unmittelbar vor PLZ und Ort (nächste Zeile oder nach Komma). Postfächer zählen nicht.
const STRASSE_VOR_PLZ = /(?:^|\n|, ?)(?!(?:Postfach|Postbox|PO Box|HRB|HRA|Tel|Telefon|Fax|Fon|Mobil|USt|Nr)\b)([A-ZÄÖÜ][\wäöüß.'-]*(?: [A-ZÄÖÜa-zäöüß][\wäöüß.'-]*){0,3}) (\d{1,4} ?[a-zA-Z]?(?: ?[-–/] ?\d{1,4} ?[a-zA-Z]?)?)(?:\n|, ?)(?:D-|A-|CH-)?\d{4,5} [A-ZÄÖÜ]/;

const VERTRETUNG = /(geschäftsführ[a-zäöüß]*|vertreten durch|vertretungsberechtigt[a-zäöüß]*|vorstand|vorstände|managing directors?|inhaber(?:in)?|komplementär(?:in)?)/gi;
// Wörter zwischen Bezeichnung und Name ("Vertreten durch den Geschäftsführer (CEO): …")
const FUELLWORT = /^(?:[\s:,;–-]+|\([^)\n]{0,40}\)|(?:den|die|der|des|dem|unsere[nr]?|ihre[nr]?|seine[nr]?|und|sowie|alleinige[nr]?|einzelvertretungsberechtigte[nr]?|geschäftsführende[nr]?|persönlich|haftende[nr]?|vertreten|durch|Geschäftsführ[a-zäöüß]*|Gesellschafter(?:in|innen)?|Vorstand|Vorstände|Vorsitzende[nr]?|CEO|CFO|CTO|Inhaber(?:in)?|Managing|Directors?|Komplementär(?:in)?)(?![\wäöüß]))/i;
const NAMENSWORT = "[A-ZÄÖÜ][a-zäöüßéèáàëïçø'’]+(?:-[A-ZÄÖÜ][a-zäöüßéèáàëïçø'’]+)?";
const NAME = new RegExp(`^(?:(?:Dr|Prof|Dipl\\.-[A-Za-z]+)\\.? ?)*(${NAMENSWORT})(?: (?:${NAMENSWORT}|[A-ZÄÖÜ]\\.|von|van|de|der|den|zu|di|da|le|la|du|ten|ter)){0,4} (${NAMENSWORT})(?![\\wäöüß])`);
const KEIN_NAME = /^(Handelsregister|Registergericht|Registernummer|Amtsgericht|Handelsgericht|Umsatzsteuer\S*|Ust\S*|Steuernummer|Telefon|Tel|Fax|Kontakt|Anschrift|Postanschrift|Adresse|Sitz|Verantwortlich\S*|Inhalt\S*|Datenschutz\S*|Impressum|Haftung\S*|Hinweis\S*|Angaben|Gemäß|Nach|Registereintrag|Eintragung|Internet|Website|Webseite|Mail|E-Mail)$/i;

/** true, wenn hinter einer Vertretungs-Bezeichnung ein Personenname steht (auch über Zeilen oder Tags getrennt). */
export function vertretungMitName(t) {
  for (const m of t.matchAll(VERTRETUNG)) {
    let rest = t.slice(m.index + m[0].length, m.index + m[0].length + 160);
    for (let i = 0; i < 10; i++) {
      const f = rest.match(FUELLWORT);
      if (!f || !f[0]) break;
      rest = rest.slice(f[0].length);
    }
    const n = rest.match(NAME);
    if (!n || KEIN_NAME.test(n[1]) || KEIN_NAME.test(n[2])) continue;
    return true;
  }
  return false;
}

// Veraltete Verweise: nur echte Bezüge zählen, nicht historische Einordnungen.
const TMG = /\b(TMG|Telemediengesetze?s?)\b/g;
const TMG_HISTORISCH = /\b(vormals|früher|frühere[nmrs]?|ehemals|ehemalige[nmrs]?|ehem\.|bisher|bisherige[nmrs]?|zuvor|alte[nmrs]?|a\. ?F\.|bis (zum )?1[34]\.0?5\.2024|ersetzt|abgelöst|außer Kraft|aufgehoben|gilt nicht mehr|nicht mehr gültig|Nachfolge\w*|formerly|replaced)\b/i;
const OS = /ec\.europa\.eu\/consumers\/odr|OS-Plattform|Online-Streitbeilegung|ODR[- ]Plattform/gi;
const OS_EINGESTELLT = /eingestellt|abgeschaltet|außer Betrieb|stillgelegt|nicht mehr (verfügbar|erreichbar|in Betrieb|aktiv|betrieben)|existiert nicht mehr|gibt es nicht mehr|aufgehoben|beendet|discontinued|shut down|no longer/i;

/** Satz um eine Fundstelle: von der letzten Satzgrenze davor bis zur nächsten danach. */
function satzUm(t, start, ende) {
  // Kein Satzende nach Ziffern („20. Juli“, „Nr. 2“) und nach üblichen Abkürzungen.
  const grenze = /(?<!\d|\b(?:Abs|Nr|Art|bzw|ca|vgl|Dr|Prof|ggf|z\. ?B|u\. ?a|S))[.!?](?=\s+[A-ZÄÖÜ„"(])|\n/g;
  let anfang = 0;
  for (const m of t.slice(0, start).matchAll(grenze)) anfang = m.index + 1;
  grenze.lastIndex = 0;
  const nach = t.slice(ende).search(grenze);
  return t.slice(anfang, nach < 0 ? t.length : ende + nach + 1);
}

/**
 * true, wenn mindestens eine Fundstelle ein echter Verweis ist. Fundstellen, deren Satz
 * sie als historisch einordnet („§ 5 DDG (vormals TMG)“, „Die OS-Plattform wurde eingestellt“),
 * zählen nicht. Beim TMG muss die Einordnung direkt davor stehen oder ein Satzverb wie
 * „ersetzt/aufgehoben“ den Satz als Rückblick kennzeichnen.
 */
export function veralteterVerweis(t, muster, historisch) {
  for (const m of t.matchAll(muster)) {
    const satz = satzUm(t, m.index, m.index + m[0].length);
    if (muster === TMG) {
      const davor = t.slice(Math.max(0, m.index - 30), m.index);
      if (historisch.test(davor) || /\b(ersetzt|abgelöst|außer Kraft|aufgehoben|gilt nicht mehr|nicht mehr gültig|replaced)\b/i.test(satz)) continue;
      if (/\(\s*(vormals|früher|ehemals|bisher|zuvor|alt)[^)]*$/i.test(t.slice(Math.max(0, m.index - 30), m.index))) continue;
    } else if (historisch.test(satz)) continue;
    return true;
  }
  return false;
}

export function pruefeImpressumText(text) {
  const b = [];
  // Sichtbarer Text, normalisiert (geschützte Leerzeichen, weiche Trennstriche, Unicode-Formen)
  const t = normalisiereText(text);
  const fehlt = [];
  if (!/\b\d{5}\s+[A-ZÄÖÜ][\wäöüß.-]+|\b[A-Z]?-?\d{4}\s+[A-ZÄÖÜ][\wäöüß.-]+/.test(t)) fehlt.push('Postleitzahl und Ort');
  if (!STRASSE.test(t) && !STRASSE_VOR_PLZ.test(t)) fehlt.push('Straße und Hausnummer');
  if (!/[\w.+-]+(@|\s?\[at\]\s?|\s?\(at\)\s?)[\w-]+(\.|\s?\[dot\]\s?)[\w.]+/i.test(t)) fehlt.push('E-Mail-Adresse');
  const juristisch = /\b(GmbH|UG\b|AG\b|KG\b|OHG|GbR|e\.\s?K\.|e\.\s?V\.|mbH|SE\b|Ltd\.?|Inc\.?)/.test(t);
  if (juristisch) {
    if (!/(HRB|HRA|GnR|PR|VR)\s?:?\s?\d{2,7}|FN\s?\d{3,7}\s?[a-z]?|Firmenbuch(nummer)?:?\s?\w*\d/i.test(t)) fehlt.push('Registernummer (z. B. HRB 123456)');
    if (!/(Registergericht|Amtsgericht|Handelsgericht|Firmenbuchgericht|Landesgericht)/i.test(t) && !/FN\s?\d/i.test(t)) fehlt.push('Registergericht');
    // Vor- und Nachname hinter "Geschäftsführer/Vertreten durch …"; Feldnamen zählen nicht als Name
    if (!vertretungMitName(t)) fehlt.push('Name der vertretungsberechtigten Person');
  }
  if (fehlt.length) {
    b.push(problem('impressum-angaben', 'recht', 'mittel', 'Impressum: Pflichtangaben nicht erkennbar',
      `Nicht gefunden: ${fehlt.join(', ')}.`, 'Angaben prüfen und gegebenenfalls ergänzen (Orientierung: § 5 DDG). Bei Zweifeln rechtlich prüfen lassen.'));
  } else b.push(ok('impressum-angaben', 'recht', 'Impressum: typische Pflichtangaben erkennbar'));

  if (!/(Tel\.?|Telefon|Phone|Fon|\+\d{2}\s?\d|\b0\d{2,5}[\s/-]?\d{3,})/i.test(t) && !/kontaktformular|contact form/i.test(t)) {
    b.push(hinweis('impressum-kontakt', 'recht', 'Impressum: zweiter schneller Kontaktweg fehlt',
      'Neben der E-Mail ist kein Telefon und kein Kontaktformular erkennbar.', 'Telefonnummer oder Kontaktformular ergänzen (unmittelbare Kommunikation, § 5 Abs. 1 Nr. 2 DDG).'));
  }
  if (veralteterVerweis(t, TMG, TMG_HISTORISCH)) {
    b.push(hinweis('impressum-tmg', 'recht', 'Impressum verweist noch auf das TMG',
      'Das Telemediengesetz gilt seit 14.05.2024 nicht mehr; maßgeblich ist das DDG.', 'Verweis auf § 5 DDG umstellen.'));
  }
  if (veralteterVerweis(t, OS, OS_EINGESTELLT)) {
    b.push(hinweis('impressum-os', 'recht', 'Veralteter Hinweis auf die EU-Streitschlichtungsplattform',
      'Die OS-Plattform wurde am 20.07.2025 eingestellt; der Link führt ins Leere.', 'Hinweis und Link auf die OS-Plattform entfernen.'));
  }
  if (juristisch && !/\b(DE\s?\d{9}|ATU\s?\d{8}|USt\.?-?Id|Umsatzsteuer-Identifikation)/i.test(t)) {
    b.push(hinweis('impressum-ustid', 'recht', 'Impressum: keine USt-IdNr. erkennbar', 'Üblicherweise anzugeben, sofern eine USt-IdNr. vorhanden ist.', 'USt-IdNr. ergänzen, falls vorhanden.'));
  }
  return b;
}

const VERTRAGSARTIKEL_6 = /\b(?:Artikel|Article|Art\.)\s?6\b(?=(?:\.\d+){0,3}(?:,? (?:Abs\.|Absatz|S\.|Satz|Nr\.|Ziff\.|Ziffer|lit\.|Buchstabe|para\.?|paragraph|sentence) \w+| ?\(\w+\)){0,3},? (?:of (?:our|your|the|this|these) (?:(?:(?:General|User|Customer) )?Terms|(?:(?:User|Service|Master Services) )?Agreement|Contract|T&Cs?|EULA)|(?:des|dieses|unseres|ihres|eines) (?:vorliegenden |geltenden )?Vertrag(?:s|es)?|(?:(?:der|unserer|ihrer|dieser|of (?:our|the)) )?(?:jeweils )?(?:(?:allgemeinen|geltenden|aktuellen|vorliegenden) )?(?:AGB|Geschäftsbedingungen|Nutzungsbedingungen|Lizenzbedingungen|Satzung|Terms))\b)/gi;

export function pruefeDatenschutzText(roh, erkannteDienste = []) {
  const b = [];
  const text = normalisiereText(roh);
  const fehlt = [];
  if (!/(Verantwortliche|Verantwortlicher|verantwortliche Stelle|controller)/i.test(text)) fehlt.push('Verantwortlicher');
  const deutscheRechte = /Auskunft|Berichtigung|Löschung|Widerspruch|Art\.\s?15/i.test(text);
  if (!deutscheRechte &&
      !/\b(?:rights? (?:of|to) (?:access|erasure|deletion|rectification|correction|objection|object|restriction|restrict|be forgotten|(?:data )?portability)|data subject rights|rights under (?:the )?GDPR|your (?:data[- ]protection|privacy) rights|(?:request|ask for) (?:a )?copy of (?:(?:your|the) )?personal data)\b/i.test(text)) fehlt.push('Betroffenenrechte');
  if (!/(Aufsichtsbehörde|Beschwerderecht)/i.test(text) &&
      !/\b(?:(?:supervisory|data protection) authority|(?:complaints?|complain) [^.!?\n]{0,40}\b(?:to|with|before|at) [^.!?\n]{0,60}\b(?:authority|commissioner|regulator|ICO|CNIL))\b/i.test(text)) fehlt.push('Beschwerderecht bei der Aufsichtsbehörde');
  // Ignore only the contractual citation while preserving distance and punctuation for other citations.
  const rechtsgrundlagenText = text.replace(VERTRAGSARTIKEL_6, (fundstelle) => fundstelle.slice(0, -1) + ' ');
  if (!/Rechtsgrundlage|\b(?:lawful basis|legal bas[ie]s)\b/i.test(text) &&
      !/\bArtikel\s?6\b/i.test(rechtsgrundlagenText) &&
      !(deutscheRechte && /\bArt\.\s?6\b/i.test(rechtsgrundlagenText)) &&
      !/\b(?:(?:Art\. ?|Article )6\b(?:[^.!?\n]|(?<=\b(?:abs|para|lit))\.){0,40}\b(?:GDPR|DSGVO|General Data Protection Regulation|Datenschutz-Grundverordnung)\b|(?:GDPR|DSGVO|General Data Protection Regulation|Datenschutz-Grundverordnung)\b[^.!?\n]{0,40}\b(?:Art\. ?|Article )6\b)/i.test(rechtsgrundlagenText)) fehlt.push('Rechtsgrundlagen');
  if (fehlt.length) {
    b.push(hinweis('datenschutz-angaben', 'recht', 'Datenschutzerklärung: Angaben nicht erkennbar', `Nicht gefunden: ${fehlt.join(', ')}.`, 'Angaben nach Art. 13 DSGVO ergänzen.'));
  } else b.push(ok('datenschutz-angaben', 'recht', 'Datenschutzerklärung: Kernangaben erkennbar'));
  const unerwaehnt = erkannteDienste.filter((d) => {
    const kern = d.split(/[ /]/)[0];
    return !new RegExp(kern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(text);
  });
  if (unerwaehnt.length) {
    b.push(problem('datenschutz-dienste', 'recht', 'mittel', 'Genutzte Dienste fehlen in der Datenschutzerklärung',
      `Beim Laden erkannt, aber nicht erwähnt: ${unerwaehnt.join(', ')}.`, 'Jeden eingesetzten Dienst mit Zweck und Rechtsgrundlage aufführen.'));
  }
  return b;
}

export function rechtsBefundeLinks(impressumUrl, datenschutzUrl) {
  const b = [];
  if (!impressumUrl) b.push(problem('impressum-link', 'recht', 'hoch', 'Kein Impressum verlinkt',
    'Auf der Startseite ist kein Link „Impressum“ zu finden.', 'Impressum von jeder Seite aus mit einem Klick erreichbar verlinken (§ 5 DDG).'));
  else b.push(ok('impressum-link', 'recht', 'Impressum von der Startseite verlinkt', impressumUrl));
  if (!datenschutzUrl) b.push(problem('datenschutz-link', 'recht', 'hoch', 'Keine Datenschutzerklärung verlinkt',
    'Auf der Startseite ist kein Link „Datenschutz“ zu finden.', 'Datenschutzerklärung von jeder Seite aus erreichbar verlinken (Art. 13 DSGVO).'));
  else b.push(ok('datenschutz-link', 'recht', 'Datenschutzerklärung von der Startseite verlinkt', datenschutzUrl));
  return b;
}

export { IMPRESSUM_TEXT, IMPRESSUM_HREF, DATENSCHUTZ_TEXT, DATENSCHUTZ_HREF, nichtPruefbar };
