// Impressum (§ 5 DDG) und Datenschutzerklärung: Vorhandensein und typische Pflichtangaben.
// Das sind automatische Hinweise, keine Rechtsberatung.
import { ok, problem, hinweis, nichtPruefbar } from '../befund.js';

const IMPRESSUM_TEXT = /^(impressum|imprint|legal notice|anbieterkennzeichnung|rechtliche hinweise)$/i;
const IMPRESSUM_HREF = /\/(impressum|imprint|legal-notice|legal)(\/|$|\.|\?|#)/i;
const DATENSCHUTZ_TEXT = /^(datenschutz|datenschutzerklärung|datenschutzhinweise|privacy|privacy policy|datenschutzerklärung)$/i;
const DATENSCHUTZ_HREF = /\/(datenschutz|privacy|datenschutzerklaerung|privacy-policy)(\/|$|\.|\?|#)/i;

export function findeLink(links, textRe, hrefRe) {
  const sauber = links.filter((l) => /^https?:/.test(l.href));
  return (sauber.find((l) => textRe.test(l.text.replace(/\s+/g, ' ').trim())) || sauber.find((l) => hrefRe.test(new URL(l.href).pathname + '/')))?.href || null;
}

export function pruefeImpressumText(text) {
  const b = [];
  const t = text.replace(/ /g, ' ');
  const fehlt = [];
  if (!/\b\d{5}\s+[A-ZÄÖÜ][\wäöüß.-]+|\b[A-Z]?-?\d{4}\s+[A-ZÄÖÜ][\wäöüß.-]+/.test(t)) fehlt.push('Postleitzahl und Ort');
  // Straße und Hausnummer: "Hauptstraße 1", "Golfweg 12-14", "Am Markt 3a", "Marienplatz 8"
  const STRASSE = /([A-ZÄÖÜ][\wäöüß.-]*(straße|strasse|str\.|weg|platz|allee|gasse|ring|damm|ufer|markt|steig|hof|park|chaussee|pfad|zeile|kai|berg|feld|garten|graben|anger)|\b(Am|An der|An den|Im|In der|Auf der|Auf dem|Zum|Zur|Unter den)\s+[A-ZÄÖÜ][\wäöüß-]+)\s+\d{1,4}\s?[a-zA-Z]?\b/;
  if (!STRASSE.test(t)) fehlt.push('Straße und Hausnummer');
  if (!/[\w.+-]+(@|\s?\[at\]\s?|\s?\(at\)\s?)[\w-]+(\.|\s?\[dot\]\s?)[\w.]+/i.test(t)) fehlt.push('E-Mail-Adresse');
  const juristisch = /\b(GmbH|UG\b|AG\b|KG\b|OHG|GbR|e\.\s?K\.|e\.\s?V\.|mbH|SE\b|Ltd\.?|Inc\.?)/.test(t);
  if (juristisch) {
    if (!/(HRB|HRA|GnR|PR|VR)\s?:?\s?\d{2,7}|FN\s?\d{3,7}\s?[a-z]?|Firmenbuch(nummer)?:?\s?\w*\d/i.test(t)) fehlt.push('Registernummer (z. B. HRB 123456)');
    if (!/(Registergericht|Amtsgericht|Handelsgericht|Firmenbuchgericht|Landesgericht)/i.test(t) && !/FN\s?\d/i.test(t)) fehlt.push('Registergericht');
    // Name nach "Geschäftsführer/vertreten durch": mindestens zwei großgeschriebene Wörter
    if (!/(Geschäftsführ\w*|vertreten durch|vertretungsberechtigt\w*|Vorstand|Managing Director|Inhaber\w*)\s*:?\s*(Dr\.\s|Prof\.\s)*[A-ZÄÖÜ][a-zäöüß]+(-[A-ZÄÖÜ][a-zäöüß]+)?\s+[A-ZÄÖÜ][a-zäöüß]+/.test(t)) fehlt.push('Name der vertretungsberechtigten Person');
  }
  if (fehlt.length) {
    b.push(problem('impressum-angaben', 'recht', 'mittel', 'Impressum: Pflichtangaben nicht erkennbar',
      `Nicht gefunden: ${fehlt.join(', ')}.`, 'Angaben nach § 5 DDG ergänzen. Bei Zweifeln rechtlich prüfen lassen.'));
  } else b.push(ok('impressum-angaben', 'recht', 'Impressum: typische Pflichtangaben erkennbar'));

  if (!/(Tel\.?|Telefon|Phone|Fon|\+\d{2}\s?\d|\b0\d{2,5}[\s/-]?\d{3,})/i.test(t) && !/kontaktformular|contact form/i.test(t)) {
    b.push(hinweis('impressum-kontakt', 'recht', 'Impressum: zweiter schneller Kontaktweg fehlt',
      'Neben der E-Mail ist kein Telefon und kein Kontaktformular erkennbar.', 'Telefonnummer oder Kontaktformular ergänzen (unmittelbare Kommunikation, § 5 Abs. 1 Nr. 2 DDG).'));
  }
  if (/\b(TMG|Telemediengesetz)\b/.test(t)) {
    b.push(hinweis('impressum-tmg', 'recht', 'Impressum verweist noch auf das TMG',
      'Das Telemediengesetz gilt seit 14.05.2024 nicht mehr; maßgeblich ist das DDG.', 'Verweis auf § 5 DDG umstellen.'));
  }
  if (/ec\.europa\.eu\/consumers\/odr|OS-Plattform|Online-Streitbeilegung/i.test(t)) {
    b.push(hinweis('impressum-os', 'recht', 'Veralteter Hinweis auf die EU-Streitschlichtungsplattform',
      'Die OS-Plattform wurde am 20.07.2025 eingestellt; der Link führt ins Leere.', 'Hinweis und Link auf die OS-Plattform entfernen.'));
  }
  if (juristisch && !/\b(DE\s?\d{9}|ATU\s?\d{8}|USt\.?-?Id|Umsatzsteuer-Identifikation)/i.test(t)) {
    b.push(hinweis('impressum-ustid', 'recht', 'Impressum: keine USt-IdNr. erkennbar', 'Pflicht, sofern eine USt-IdNr. vorhanden ist.', 'USt-IdNr. ergänzen, falls vorhanden.'));
  }
  return b;
}

export function pruefeDatenschutzText(text, erkannteDienste = []) {
  const b = [];
  const fehlt = [];
  if (!/(Verantwortliche|Verantwortlicher|verantwortliche Stelle|controller)/i.test(text)) fehlt.push('Verantwortlicher');
  if (!/(Auskunft|Berichtigung|Löschung|Widerspruch|Art\.\s?15)/i.test(text)) fehlt.push('Betroffenenrechte');
  if (!/(Aufsichtsbehörde|Beschwerderecht|supervisory authority)/i.test(text)) fehlt.push('Beschwerderecht bei der Aufsichtsbehörde');
  if (!/(Rechtsgrundlage|Art\.\s?6|lawful basis)/i.test(text)) fehlt.push('Rechtsgrundlagen');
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
