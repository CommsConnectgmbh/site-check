[English](README.md) · **Deutsch**

# site-check

**Ein passiver Sicherheits- und Rechts-Check für Websites und Web-Apps, mit Schwerpunkt auf deutschen und EU-Regeln.**

Er sieht sich eine Seite so an wie der Browser jedes Besuchers und meldet, was er findet, in zwei Gruppen:

- **Sicherheit:** Weiterleitung auf HTTPS, Gültigkeit und Ablauf des Zertifikats, TLS-Version, HSTS, Content-Security-Policy, Schutz gegen Einbetten, `nosniff`, Referrer- und Permissions-Policy, Versionsangaben in Headern, öffentlich erreichbare `.env`-, `.git`- und Backup-Dateien, geheime Schlüssel im ausgelieferten HTML oder JavaScript (Stripe, Supabase `service_role`, GitHub, AWS, OpenAI, Anthropic, Resend, private Schlüssel …), Cookie-Flags, gemischte Inhalte, `security.txt`.
- **Recht (DE/EU):** Tracking-Anfragen und Tracking-Cookies vor der Einwilligung (TDDDG § 25, DSGVO), Google Fonts von Google-Servern, Einbettungen ohne Zustimmung, fehlender Einwilligungs-Banner, verlinktes Impressum und seine Pflichtangaben (§ 5 DDG: Anschrift, E-Mail, Registereintrag, Vertretung, USt-IdNr.), veraltete Verweise auf das TMG oder die EU-Streitschlichtungsplattform (am 20.07.2025 eingestellt), verlinkte Datenschutzerklärung mit Kernangaben, genutzte Dienste, die in der Datenschutzerklärung fehlen.
- **Chat-Dienste und KI-Hinweise:** ob die Startseite einen bekannten Chat-Dienst lädt oder eingebunden hat (Intercom, Crisp, Tidio, Zendesk, HubSpot-Chat, Userlike, Drift, LiveChat, Tawk.to, Botpress, Voiceflow, Chatbase, Dialogflow Messenger, Landbot) und ob ihr Text darauf hinweist, dass im Chat eine KI antwortet (Orientierung: Art. 50 Abs. 1 KI-VO). Auch ein eingebundenes Skript, das erst nach einer Einwilligung lädt (zum Beispiel mit `data-src`), zählt als erkannter Dienst; bloßer Skripttext und Inhalte in `<template>` und `<noscript>` zählen nicht. Der Check wertet nur die vom Prüf-Browser ohnehin geladene Seite und deren Anfragen aus und öffnet den Chat nicht. Ob eine KI oder ein Mensch antwortet, kann er nicht erkennen. Eine gefundene Stelle meldet er als möglichen Hinweis mit dem Status „nicht prüfbar“, ohne den Text der Seite wiederzugeben. Ob sie verneint, zitiert oder auf etwas anderes bezogen ist und ob Besucher sie sehen (etwa bei durchsichtiger Schrift), beurteilt er nicht. Vorhandene Hinweise kann die Suche übersehen, zum Beispiel bei anderer Formulierung oder nach den ersten 500.000 Zeichen. Ein fehlender Hinweis ist nur eine Information und verändert den Punktwert nie.
- **Widerrufsfunktion:** ob die Startseite einen Link zum Warenkorb hat und ob dort eine typische Beschriftung wie „Vertrag widerrufen“ steht (Orientierung: § 356a BGB). Der Check erkennt nicht, ob an Verbraucher verkauft wird oder ein Widerrufsrecht besteht, und kann anders beschriftete Funktionen oder Funktionen im Kundenkonto übersehen.
- **Umweltaussagen:** ob der Text der Startseite Begriffe aus einer festen Liste enthält, zum Beispiel „klimaneutral“ oder „umweltfreundlich“ (Orientierung: Anhang zu § 3 Abs. 3 UWG, Nr. 4a bis 4c). Worauf sich eine Aussage bezieht, ob sie verneint ist und ob ein Nachweis vorliegt, beurteilt er nicht. Beide Punkte sind reine Hinweise und verändern den Punktwert nie.
- **Link-Vorschau:** ob die Seite im ausgelieferten HTML ein `og:image` setzt (Link-Vorschauen in LinkedIn, WhatsApp, Slack oder Teams führen kein JavaScript aus). Das Bild wird über denselben geprüften, auf die Adresse festgelegten Weg wie alles andere geholt, gelesen werden nur die ersten 64 KB: Fehlt `og:image`, gibt es einen Hinweis; ist das Bild nicht erreichbar oder kein Bild, ein Problem. Typ und Maße werden genannt, wenn der Dateikopf sie zeigt (empfohlen: 1200×630 px, kleinere Bilder bekommen einen Hinweis). `og:title` und `og:description` erscheinen als Information.

Die Ergebnisse sind Hinweise, keine Rechtsberatung.

Der Sicherheitscheck erkennt außerdem WordPress, sichtbare Kernversionen und im Seitencode sichtbare Plugins und Themes. Er wertet das vorhandene HTML und die Adressen von Skripten und Stylesheets aus. Dafür sind keine zusätzlichen Anfragen an die geprüfte Website nötig. Den Kernstand gleicht der Check mit dem öffentlichen WordPress.org-Verzeichnis ab. Für den Plugin-Abgleich gehen nur die Plugin-Kürzel (Slugs) an `api.wordpress.org`. Domain, Adressen und Referer der geprüften Website werden dabei nicht übertragen. Eine veraltete Version ist ein Wartungshinweis und belegt keine Schwachstelle. Die Option `wordpress: false` schaltet den Schritt in `pruefe()` ab.

## Bewusst nur passiv

site-check greift nichts an. Er probiert keine IDs, rät keine Login-Codes, öffnet keine Admin-Bereiche und liest keine Datenbanken. Solche Tests sind nur an eigenen oder freigegebenen Systemen zulässig und gehören deshalb nicht in dieses Werkzeug.

Er schützt sich außerdem davor, gegen interne Netze missbraucht zu werden: nur öffentliche Domains auf Port 80/443, keine IP-Adressen, jede DNS-Antwort wird gegen private und reservierte Bereiche geprüft, und jede Verbindung zur Untersuchung der Website (auch die Anfragen des Prüf-Browsers) wird auf die geprüfte Adresse festgelegt. DNS-Rebinding funktioniert damit nicht.

Seiten hinter einer Bot-Abfrage (Vercel, Cloudflare …) werden als **nicht prüfbar** gemeldet statt mit falschen Befunden. Das gilt für jede Prüfung, die eine Antwort auswertet: Bekommt die Startseite, eine Dateiprobe, ein Skript, der Prüf-Browser oder das Vorschaubild eine Abfrageseite, meldet diese Prüfung `nicht_pruefbar`, statt Header oder Inhalt der Abfrageseite zu bewerten. Damit site-check solche Abfragen nicht selbst auslöst, schickt er höchstens zwei Anfragen gleichzeitig zur Untersuchung der Website an denselben Host, mit kurzer Pause dazwischen.

`punkte(befunde)` liefert einen Punktwert von 0 bis 100, oder `null`, wenn die Hälfte oder mehr der Befunde `nicht_pruefbar` sind (zum Beispiel hinter einer Bot-Abfrage): Ein Wert nur aus den wenigen gelungenen Prüfungen sähe besser aus, als er ist.


## Nutzung

Voraussetzungen: Node.js 22+ und ein lokales Chrome oder Chromium.

```bash
git clone https://github.com/CommsConnectgmbh/site-check.git
cd site-check && npm install
node src/cli.js example.com                 # lesbarer Bericht
node src/cli.js example.com --nur-probleme  # nur Probleme und Hinweise
node src/cli.js example.com --json          # maschinenlesbar
```

Liegt Chrome nicht am macOS-Standardpfad, `CHROME_PFAD` setzen.

## Tests

```bash
npm test
```

## Lizenz

MIT © Comms Connect GmbH

### Serverlos / eigenes Chromium

`pruefe(domain, { chromePfad, chromeArgs })` nimmt einen Chromium-Pfad und zusätzliche Startparameter an (zum Beispiel von `@sparticuz/chromium`). Parameter, die den Netzweg ändern könnten (Proxy, DNS-Auflösung, Fernsteuerung), werden verworfen: Chrome geht nie selbst ins Netz, jede Anfrage läuft über den gepinnten Abruf. Das Gesamtbudget des Browsers (`gesamtMs`) schließt den Chrome-Start ein.

### Kennung des Prüfers

`pruefe(domain, { userAgent })` setzt den User-Agent für die Anfragen zur Untersuchung der Website, auch für die des Prüf-Browsers. Gehostete Dienste sollten darin auf eine Seite verweisen, die den Check erklärt und Betreibern einen Widerspruch ermöglicht. Datei-Proben fragen nur den Anfang an (Range), werten höchstens 512 Bytes aus, behalten nicht mehr und brechen die Verbindung danach ab; Inhalte werden nie gespeichert. Alle Anfragen sind rein lesend: nur GET und HEAD, nie ein Anfrage-Körper, und der Prüf-Browser blockiert jede andere Methode lokal. Die separate TLS-Zertifikatsprüfung nutzt denselben Host-Filter, dieselbe Adressprüfung und dasselbe Pinning.

`pruefe(domain, { hostErlaubt })` nimmt einen optionalen Host-Filter an (zum Beispiel eine Sperrliste nach Widerspruch). Er gilt für das Ziel, für jede Anfrage zur Untersuchung der Website (auch die des Prüf-Browsers) und für jede Station einer Weiterleitungskette, jeweils vor der DNS-Auflösung.
