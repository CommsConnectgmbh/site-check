**English** · [Deutsch](README.de.md)

# site-check

**A passive security and compliance check for websites and web apps, with a focus on German and EU rules.**

It looks at a site the way any visitor's browser does, and reports what it finds in two groups:

- **Security:** HTTPS redirect, certificate validity and expiry, TLS version, HSTS, Content-Security-Policy, clickjacking protection, `nosniff`, Referrer- and Permissions-Policy, version leaks in headers, publicly reachable `.env` / `.git` / backup files, secret keys shipped in HTML or JavaScript (Stripe, Supabase `service_role`, GitHub, AWS, OpenAI, Anthropic, Resend, private keys …), cookie flags, mixed content, `security.txt`.
- **Legal (DE/EU):** tracking requests and tracking cookies before consent (TDDDG § 25, GDPR), Google Fonts loaded from Google servers, embeds that load without consent, missing consent banner, imprint linked and its mandatory details (§ 5 DDG: address, e-mail, register entry, representative, VAT ID), outdated references to the TMG or the EU ODR platform (shut down on 20 July 2025), privacy policy linked and its core details, services in use that the privacy policy does not mention.
- **Chat services and AI disclosure:** whether the start page loads or embeds a known chat service (Intercom, Crisp, Tidio, Zendesk, HubSpot chat, Userlike, Drift, LiveChat, Tawk.to, Botpress, Voiceflow, Chatbase, Dialogflow Messenger, Landbot) and whether its text says that an AI answers in the chat (reference: Art. 50(1) EU AI Act). An embedded script that is held back until consent (for example with `data-src`) also counts as a detected service; plain script text and content inside `<template>` and `<noscript>` do not. The check only evaluates the page the headless browser has loaded anyway and the requests that page made, and it does not open the chat. It cannot tell whether an AI or a person replies, and it does not judge context: a matching passage is reported as a possible disclosure with the status "not checkable", without quoting any page text, even if it is negated, quoted, refers to something else or cannot be seen by visitors (for example transparent text). The search can miss existing disclosures, for example if they are worded differently or appear after the first 500,000 characters. A missing disclosure is reported as information only and never changes the score.
- **Withdrawal function:** whether the start page links to a shopping cart and shows a typical label such as "Vertrag widerrufen" (reference: § 356a BGB). It cannot tell whether the shop sells to consumers or whether a right of withdrawal exists, and it can miss functions with other labels, in collapsed menus or inside the customer account.
- **Environmental claims:** whether the start page text contains terms from a fixed list, for example "klimaneutral" or "umweltfreundlich" (reference: annex to § 3(3) UWG, nos. 4a to 4c). It does not judge what a claim refers to, whether it is negated or whether evidence exists. Both items are information only and never change the score.
- **Link preview:** whether the page sets an `og:image` in the HTML it delivers (link previews on LinkedIn, WhatsApp, Slack or Teams do not run JavaScript). The image is fetched through the same guarded, address-pinned path as everything else and only its first 64 KB are read: a missing `og:image` is a hint, an image that cannot be reached or is not an image is a problem, and type and dimensions are reported when the file header shows them (recommended: 1200×630 px; smaller images get a hint). `og:title` and `og:description` are reported as information.

The results are hints, not legal advice.

The security check also detects WordPress, visible core versions, and plugins and themes referenced by the page. It uses the HTML and script or stylesheet URLs already available to the checker, with no extra requests to the site. Core versions are compared with the public WordPress.org directory. The plugin lookup sends only the plugin slug to `api.wordpress.org`, without the checked site's domain, URLs, or referrer. An outdated version is a maintenance signal and does not establish a vulnerability. Set `wordpress: false` in the options passed to `pruefe()` to disable this check.

## Passive only, by design

site-check never attacks anything. It does not try IDs, guess login codes, open admin panels or read databases. Those tests are only legitimate on systems you own or are allowed to test, so they are not part of this tool.

It also protects itself from being misused against internal networks: only public domains on ports 80/443, no IP addresses, every DNS answer is checked against private and reserved ranges, and every connection made to inspect the site (including requests from the headless browser) is pinned to the address that was checked, so DNS rebinding does not work.

Sites behind a bot challenge (Vercel, Cloudflare …) are reported as **not checkable** instead of producing false findings. This applies to every check that reads a response: if the start page, a probe, a script, the headless browser or the preview image gets a challenge page, that check reports `nicht_pruefbar` instead of judging the challenge page's headers or content. To avoid triggering such challenges itself, site-check sends at most two requests at a time to the same host when inspecting the site, with a short pause between them.

## Usage

Requires Node.js 22+ and a local Chrome or Chromium.

```bash
git clone https://github.com/CommsConnectgmbh/site-check.git
cd site-check && npm install
node src/cli.js example.com                 # readable report
node src/cli.js example.com --nur-probleme  # only problems and hints
node src/cli.js example.com --json          # machine-readable
```

Set `CHROME_PFAD` if Chrome is not at the default macOS path.

As a library:

```js
import { pruefe, punkte } from './src/pruefen.js';
const result = await pruefe('example.com');
console.log(punkte(result.befunde), result.befunde);
```

Every finding has `id`, `bereich` (`sicherheit` | `recht` | `vorschau`), `schwere` (`hoch` | `mittel` | `niedrig` | `info`), `status` (`ok` | `problem` | `hinweis` | `nicht_pruefbar`), `titel`, `detail` and `tipp`. Found secrets are always masked.

`punkte(befunde)` returns a score from 0 to 100, or `null` when half or more of the findings are `nicht_pruefbar` (for example behind a bot challenge): a score built only from the few checks that worked would look better than it is.

## Tests

```bash
npm test
```

## License

MIT © Comms Connect GmbH

### Serverless / custom Chromium

`pruefe(domain, { chromePfad, chromeArgs })` accepts a Chromium binary path and extra launch flags (for example from `@sparticuz/chromium`). Flags that could change the network path (proxy, host resolver, remote debugging) are dropped: Chrome never talks to the network itself, every request goes through the pinned fetch. The total browser budget (`gesamtMs`) includes Chrome's start-up time.

### Identifying the checker

`pruefe(domain, { userAgent })` sets the User-Agent for site requests, including the headless browser's. Hosted deployments should point it at a page that explains the check and how site owners can opt out. File probes request only the first bytes (Range), evaluate and keep at most 512 bytes, then close the connection; content is never stored. All requests are read-only: only GET and HEAD, never a request body, and the headless browser blocks every other method locally. The separate TLS certificate check uses the same host filter, address checks and pinning.

`pruefe(domain, { hostErlaubt })` takes an optional host filter (for example an opt-out list). It is checked for the target, for every request made to inspect the site (including the headless browser's) and for every hop of a redirect chain, before DNS resolution.
