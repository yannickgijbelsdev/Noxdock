# Securityrapport – pentest 19-12-2026 03:38 (Europe/Brussels)
**Type run:** volledig (nachtelijke run)
**Repository:** `yannickgijbelsdev/Noxdock` (publiek) – gescand op commit `29c2e4bc69410c2ea3949e4fe739dff1936f135f`
**Branch met fixes:** `security/pentest-2026-12-19-0338`

**Update 22-12-2026 00:38 (incrementele run):** `main` (nu commit `e23170d2e2dc12cea1e0012e92f7d74fb53edf4a`) is in deze branch gemerged (gewone merge, geen rebase). Nieuw op `main`: één commit van 21-12-2026 (`e23170d`) waardoor klanten die uit Odoo geïmporteerd zijn opnieuw bewaard kunnen worden. `CustomerIn` krijgt een `model_validator` die velden met `null` weglaat, zodat ze hun standaardwaarde krijgen (`backend/odoo.py` regel 515–519). Nagekeken: de route blijft achter staff-authenticatie, de lengte- en typecontroles van de overige velden blijven gelden, onbekende velden worden door Pydantic nog altijd genegeerd. **Geen nieuwe bevindingen.**
Tests na de merge: `pytest` 67 geslaagd, 3 mislukt. Dezelfde 3 tests mislukken ook op `main` zelf (zonder de fixes van deze branch): het zijn datumgevoelige asserties over het aantal dagen sinds een vervaldag (verwacht 10/45, kreeg 9/44) en de tekst van een betalingsherinnering. Dat hangt niet samen met deze branch of met security. `pip-audit` op `backend/requirements.txt`: geen gekende kwetsbaarheden.

**Bijgewerkt:** 23-12-2026 03:38 (volledige run) – `main` ongewijzigd sinds de vorige run (commit `e23170d`). Opnieuw gescand met gitleaks (geen nieuwe geheimen), pip-audit en `yarn audit`. Nieuw: bevinding 9 (Info, build-tooling) en 10 (Info, Pillow). Geen nieuwe code-fixes. De samenvattingstabel hieronder telt de bevindingen van vóór deze update.

**Bijgewerkt:** 28-12-2026 18:38 (incrementele run) – zeven nieuwe commits op `main` (`5912571` t/m `bcdaa72cf04f1789aeabf22ee9857967441761ff`: prikklok met telefoon, badge en knoppen; Noxdock enkel open voor wie ingeklokt is; printen via een Windows-pc op kantoor; aanmelden bij Clara, Campaigns, Frames en VDC vanuit Noxdock met terugkeer naar de pagina; automatisch koppelen van beheerdersaccounts met hetzelfde adres) nagekeken en in deze branch gemerged (gewone merge). Nagekeken met gitleaks (geen geheimen), pip-audit en een handmatige review van `clock.py`, `printing.py`, `noxdock_print.ps1`, `core.py`, `integrations.py`, `sync.py`, `realtime.py` en de nieuwe frontendpagina's. Semgrep kon niet draaien (register `semgrep.dev` geblokkeerd door de netwerkinstellingen van de sessie). Geen nieuwe Kritiek/Hoog/Middel. Nieuw: bevinding 11 en 12 (Info). Geen nieuwe code-fixes.

**Bijgewerkt:** 29-12-2026 03:38 (volledige run) – `main` ongewijzigd sinds de vorige run (commit `bcdaa72`). Opnieuw gescand met gitleaks (werkboom en volledige historie van alle branches: geen nieuwe geheimen, alleen de bekende treffers) en pip-audit (geen nieuwe adviezen ten opzichte van de vorige run). `yarn audit` vond drie nieuwe adviezen in de build-keten: **bevindingen 13 en 14 (Info, opgelost) en 15 (Info, aanbeveling)**. `yarn audit` (dependencies) ging van 1 kritiek / 24 hoog / 32 middel / 8 laag naar 1 / 21 / 30 / 5 (de rest is de bekende CRA-keten en zod). `yarn install` en `yarn build`: OK (Compiled successfully). De samenvattingstabel hieronder telt de bevindingen van vóór deze update.

**Bijgewerkt:** 30-12-2026 03:38 (volledige run) – `main` ongewijzigd sinds de vorige run (commit `bcdaa72`), en geen nieuwe commits op welke branch ook. Gitleaks is daarom niet opnieuw gedraaid: de volledige historie is in de vorige run gescand en sindsdien niet veranderd. Opnieuw gescand met pip-audit (alleen het bekende Pillow-advies, bevinding 10) en de frontend-audit: `yarn audit --groups dependencies` ging van 1 kritiek / 21 hoog / 30 middel / 5 laag naar 1 / 22 / 34 / 5; het verschil zijn precies de vijf nieuwe adviezen van vandaag voor `html-minifier-terser`. Nieuw: **bevinding 16 (Info, aanbeveling)**. Geen nieuwe code-fixes, dus geen nieuwe build nodig. De samenvattingstabel hieronder telt de bevindingen van vóór deze update.

**Bijgewerkt:** 31-12-2026 03:38 (volledige run) – `main` ongewijzigd sinds de vorige run (commit `bcdaa72`), en geen nieuwe commits op welke branch ook. Gitleaks is daarom niet opnieuw gedraaid: de volledige historie is eerder gescand en sindsdien niet veranderd. Semgrep kon zijn regelset niet downloaden (netwerk afgeschermd); de code is sinds de vorige review niet gewijzigd. pip-audit: alleen het bekende Pillow-advies, bevinding 10. `yarn audit --groups dependencies` ging van 1 kritiek / 31 hoog / 36 middel / 5 laag naar 1 / 23 / 36 / 5 na de fix. Nieuw: **bevinding 17 (Info, opgelost: `ws` in de lockfile bijgewerkt)** en **bevinding 18 (Info, aanbeveling: drie extra html-minifier-terser-adviezen)**. Na de fix: `yarn install --frozen-lockfile` geslaagd, `yarn test` geslaagd (geen falende tests); `yarn build` geslaagd (Compiled successfully). De samenvattingstabel hieronder telt de bevindingen van vóór deze update.

**Bijgewerkt:** 02-01-2027 15:38 (incrementele run) – dertien nieuwe commits op `main` (11:52–14:34 UTC) nagekeken en in deze branch gemerged (gewone merge, conflictvrij; `main` = `af5d640e62aeebff5eacfbed1a41f90b899c7c41`): het 3D-kantoor (`office.py`, `office_site/`, `OfficePage.js`), agents met Claude, ChatGPT of Copilot (`ai.py`, `copilot.py`, `agent.py`), rechten per collega (`rights.py`), Koodh-programma's als tools (`programs.py`), Noxdock's eigen data als tools (`own_tools.py`), Sonos, radio, weer en verbruik (`sonos.py`, `radio.py`, `places.py`, `usage.py`). Nagekeken met gitleaks (één treffer: testwaarde `very-secret` in `backend/tests/test_office.py` regel 601, geen echt geheim), bandit en een handmatige review; semgrep kon zijn regelset niet downloaden (netwerk afgeschermd). Geen gewijzigde dependency-bestanden; de meegeleverde three.js is revisie 187 (recent). Sterk: API-sleutels en OAuth-tokens versleuteld opgeslagen, OAuth met `state` en PKCE (Copilot), eenmalige en tijdgebonden aanmelding, elke route achter `require_page`/`require_manager`, regex-invoer overal ge-escaped, private taken afgeschermd, het kantoor in een sandbox-iframe met strikte CSP. Geen nieuwe Kritiek/Hoog. Nieuw: bevinding 19 (Middel, aanbeveling) en 20–22 (Info). Geen nieuwe code-fixes. De samenvattingstabel hieronder telt de bevindingen van vóór deze update.

## Samenvatting
| Ernst | Aantal | Opgelost in deze branch |
|---|---|---|
| Kritiek | 0 | 0 |
| Hoog | 0 | 0 |
| Middel | 1 | 1 |
| Laag | 4 | 1 |
| Info | 3 | 0 |

Focus van deze run: aanmelding (wachtwoord + 2FA), de HMAC-ondertekende calls van koodh.com (offerteaanvragen en contactformulier), rolcontroles, IDOR en invoerafhandeling.

Wat goed zit (gecontroleerd in de code):
- HMAC-handtekening wordt vergeleken met `hmac.compare_digest` (timing-safe), het tijdsvenster is ±300 seconden, en de handtekening dekt timestamp, methode, het gerouteerde pad (`request.scope["path"]`) en een SHA-256 van de body.
- Klanttokens (widget) worden enkel met HS256 en het geheim van het uitgevende platform geverifieerd, met `aud`, `iss`, `exp`/`iat` verplicht en een maximale levensduur van 30 minuten. Het ongeverifieerde decoderen dient alleen om `iss` te lezen.
- Alle staff-API's zitten achter de VPN-gateway-header (fail closed als `NOXDOCK_GATEWAY_SECRET` ontbreekt), optioneel ZeroTier-lidmaatschap, een `X-Requested-With`-header voor state-changing calls, en een sessie (bcrypt-wachtwoord + verplichte TOTP, eenmalige codes, rate limiting per account en per IP). Ook de staff-websocket doet dezelfde controles.
- Sessiecookie: `HttpOnly`, `Secure`, `SameSite=Strict`; sessies worden server-side ingetrokken bij uitloggen, wachtwoordwijziging en blokkeren.
- Rolcontroles (owner/admin/Manager) op staff-beheer, 2FA-reset, platforms, connectors en instellingen kloppen; ik vond geen route zonder authenticatie buiten de bedoelde publieke routes (setup, login, 2FA, uitnodiging aanvaarden, health, vpn-status).
- Widget (klanten): tickets en bestanden worden altijd gefilterd op `platform` + `customer_id`; interne notities zijn niet zichtbaar; uploads hebben een MIME-allowlist, groottelimieten en een strikte CSP bij het serveren.
- Geen `$regex` met ongefilterde invoer, geen `eval`/`subprocess`/`pickle`, CORS zonder credentials en met een origin-allowlist.
- `pip-audit` op `backend/requirements.txt`: geen gekende kwetsbaarheden.

## Bevindingen

### 1. [Middel] Ondertekende platformcalls werden aanvaard met een lege sleutel als het platformgeheim niet leesbaar is – OPGELOST
- **Bestand:** `backend/integrations.py` regel 180–198 (`platform_from_request`), ook `customer_from_token` regel 158
- **Wat is het risico?** Het geheim van een platform wordt versleuteld in MongoDB bewaard. Als het niet ontsleuteld kan worden (bijvoorbeeld omdat `NOXDOCK_ENCRYPTION_KEY` gewijzigd of verkeerd ingesteld is, of het veld leeg is) en er geen `NOXDOCK_PLATFORM_SECRET_<ID>` in de omgeving staat, gaf `platform_secret()` een lege string terug. De HMAC werd dan met een lege sleutel berekend. Die kan iedereen zelf narekenen. Op dat moment was de handtekeningcontrole dus geen controle meer.
- **Hoe zou een aanvaller dit gebruiken (concept):** Iemand die weet dat een platform (bv. `website` of `vdc`) bestaat, berekent zelf een HMAC met een lege sleutel en roept de publieke `/api/integrations/*`-endpoints aan: valse offerteaanvragen of contactberichten als tickets, valse "alerts" die als taak en melding bij de Manager terechtkomen (goed bruikbaar voor phishing), valse grant-events in tickets, aanwezigheid van gekoppelde collega's wijzigen en opzoeken welke e-mailadressen aan collega's gekoppeld zijn. (De widget-tokens waren in de praktijk al beschermd, omdat PyJWT 2.15 een lege HMAC-sleutel weigert. Daar staat nu ook een expliciete controle.)
- **Fix:** `platform_from_request` en `customer_from_token` weigeren nu (401) als het platform geen bruikbaar geheim heeft. Er staat een test bij die het geval van een onleesbaar geheim nabootst.

### 2. [Laag] Geen replay-bescherming binnen het tijdsvenster van 5 minuten – OPGELOST (voor calls die iets aanmaken)
- **Bestand:** `backend/integrations.py` (`platform_from_request`, parameter `once`), `backend/server.py` (index)
- **Wat is het risico?** Een geldig ondertekend verzoek kon binnen ±300 seconden onbeperkt opnieuw verstuurd worden. Elke herhaling maakte een nieuw ticket, een nieuwe taak of een nieuw event aan.
- **Hoe zou een aanvaller dit gebruiken (concept):** Wie één ondertekend verzoek te pakken krijgt (bv. via een log, een proxy of een debugtool aan de kant van koodh.com), kan het tot 5 minuten lang honderden keren herhalen en zo de Quotes-queue overspoelen of de Manager met dubbele alerts bestoken.
- **Fix:** Voor de endpoints die iets aanmaken (`/integrations/quote-requests`, `/integrations/contact-messages`, `/integrations/alert`, `/integrations/grants/{id}/events`) wordt de handtekening nu in de collectie `signed_seen` bewaard (unieke index op `sig` + `platform`, opruiming na 15 minuten). Een tweede keer dezelfde handtekening geeft 401 "Request already used". Lees-/opvraagcalls (`grants` GET, `staff`, `queue`, `presence`, `avatar`) bleven bewust ongewijzigd: platforms vragen die vaak op met exact dezelfde body, en een herhaling daarvan heeft geen extra effect.
- **Let op:** Als koodh.com of een ander platform bewust exact hetzelfde aanmaakverzoek binnen dezelfde seconde opnieuw stuurt (een retry met dezelfde timestamp), krijgt de tweede poging nu 401. Retries moeten een nieuwe timestamp en handtekening gebruiken (wat bij een retry na een fout normaal al zo is).

### 3. [Laag] Widget aanvaardt een klanttoken via `postMessage` van elke origin – AANBEVELING
- **Bestand:** `frontend/src/pages/WidgetPage.js` regel 35–37
- **Wat is het risico?** De listener controleert `e.origin` niet. Elke pagina die `noxdock.com/widget` in een iframe laadt, kan er een token in duwen. Ik vond in deze repo geen `frame-ancestors`-beperking (die zou in Traefik/VDC moeten staan).
- **Hoe zou een aanvaller dit gebruiken (concept):** Een externe site laadt de widget in een iframe en geeft het token van zijn eigen testklant door. Een bezoeker die denkt met Koodh Support te praten, stuurt berichten en bijlagen die in het account van de aanvaller terechtkomen.
- **Fix (aanbevolen):** `e.origin` controleren tegen dezelfde allowlist als `WIDGET_ORIGIN_REGEX` (koodh.com, noxdock.com en de domeinen van Clara, Campaigns en VDC), en/of `Content-Security-Policy: frame-ancestors` voor `/widget` instellen in Traefik. Niet zelf toegepast, omdat ik niet alle productiedomeinen van de platformen ken en het inbedden niet wil breken.

### 4. [Laag] Eén geheim per platform voor alles (geen least privilege voor koodh.com) – AANBEVELING
- **Bestand:** `backend/integrations.py`, `backend/sync.py`, `backend/avatars.py`
- **Wat is het risico?** Het `website`-geheim dat koodh.com gebruikt voor offerte- en contactformulieren, werkt ook voor alle andere `/integrations/*`-endpoints (taak en alert bij de Manager, aanwezigheid, staff-lookup, avatars) en om widget-klanttokens te ondertekenen. Een lek op de (publieke) website heeft daardoor meer impact dan nodig.
- **Hoe zou een aanvaller dit gebruiken (concept):** Met het geheim uit een gecompromitteerde website-server valse "dringende" alerts als Manager-taak aanmaken, of widget-tokens maken voor elk e-mailadres en zo de tickets lezen die via het contactformulier van die klant binnenkwamen (klant-id = e-mailadres).
- **Fix (aanbevolen):** Per platform vastleggen welke endpoints het mag gebruiken (bv. `website` → enkel `quote-requests` en `contact-messages`, geen widget-tokens).

### 5. [Laag] Kwetsbare npm-pakketten in de frontend – AANBEVELING
- **Bestand:** `frontend/yarn.lock`
- **Wat is het risico?** `yarn audit --groups dependencies`: 53 meldingen (1 kritiek, 17 hoog, 30 middel, 5 laag). Bijna alles komt via `react-scripts` (webpack-dev-server, websocket-driver, postcss, svgo, nth-check, serialize-javascript). Dat is enkel build- en dev-tooling en komt niet in de productiebundel. De enige runtime-dependency is `zod` (geheugenuitputting bij validatie van zeer grote invoer, enkel in de browser van de gebruiker zelf).
- **Hoe zou een aanvaller dit gebruiken (concept):** Praktisch enkel tegen een ontwikkelaar die `yarn start` draait terwijl een kwaadaardige site in dezelfde browser open staat (broncode lekken via de dev-server).
- **Fix (aanbevolen):** `zod` naar de laatste minor-versie brengen. Op termijn van CRA/`react-scripts` (via craco) overstappen naar Vite. Dat is een major wijziging en dus hier niet uitgevoerd.

### 6. [Info] gitleaks: wachtwoord in `backend/tests/test_noxdock.py` – GEEN ACTIE (testplaceholder)
- **Bestand:** `backend/tests/test_noxdock.py` regel 23, 78, 82, 85 (commit `8d596bf4c2b07e6e965d2bb1df3869463abbe223`, nog in de huidige tree)
- **Wat is het risico?** De waarde (`Ster…2026`) is een testwachtwoord voor een account dat de tests zelf aanmaken in een in-memory MongoDB (mongomock), met een setup-token dat in `conftest.py` ook als testwaarde staat. Het is geen credential van een echt systeem. Het staat wel naast het echte e-mailadres van de Manager.
- **Fix:** Niet gewijzigd. Controleer zelf dat dit niet je echte Noxdock-wachtwoord is (of ooit was). Als dat wel zo is: ROTEREN.

### 7. [Info] Testsuite maakt echte uitgaande verbindingen naar productiehosts – AANBEVELING
- **Bestand:** `backend/tests/test_noxdock.py` (o.a. `add_platform(... url="https://clr.koodh.com")` + achtergrondsync), en de ZeroTier/IP-lookups
- **Wat is het risico?** Bij een gewone `pytest`-run probeerden achtergrondtaken `clr.koodh.com` en `ipwho.is` te bereiken. In deze run werd dat geblokkeerd. De run na de fix gebeurde met een dode proxy, zodat er niets naar buiten ging. Tests die productie aanspreken kunnen data vervuilen of falen door het netwerk; 3 à 4 tests (websocket/oproepen) lopen trouwens in een time-out.
- **Fix (aanbevolen):** `sync.push_later`/httpx in de tests standaard mocken of een niet-bestaand domein (`https://clara.test`) gebruiken.

### 8. [Info] Semgrep-resultaten getrieerd
- 26 meldingen, allemaal ruis of al besproken: `unverified-jwt-decode` (alleen om `iss` te lezen, daarna volledig geverifieerd), `postMessage` met `'*'` (bericht bevat geen geheim, zie bevinding 3 voor de listener), `window.open` naar een URL uit de eigen API (SSO-link), `iframe srcDoc` met `sandbox=""` (veilig), `confirm()`-dialogen.

### 9. [Info] Nieuwe domutils-adviezen in de build-tooling (react-scripts) – AANBEVELING (run 23-12-2026)
- **Bestand:** `frontend/package.json` (`react-scripts 5.0.1`), `frontend/yarn.lock`; vastgesteld met `yarn audit --groups dependencies`.
- **Wat is het risico?** Op 22-12-2026, na de vorige run, verschenen vijf nieuwe adviezen voor `domutils` tot en met 4.0.2: GHSA-42h4-gpjh-8xhf en GHSA-67qx-9g9r-35qr (hoog) en GHSA-pvqx-4ghw-x6gp, GHSA-5pwf-qwq7-cwxj en GHSA-f3vc-4w2g-4762 (middel). Het gaat telkens om veel CPU-gebruik of een stack overflow bij het verwerken van extreem diep geneste of brede HTML/XML. `domutils` komt hier alleen binnen via de build-keten van `react-scripts` (`svgo` → `css-select` en `html-webpack-plugin` → `pretty-error` → `renderkid` → `css-select`). Die code draait alleen tijdens `yarn build`/`yarn start` op de eigen SVG-, CSS- en HTML-bestanden van het project en zit niet in de bundle die bezoekers krijgen.
- **Hoe zou een aanvaller dit gebruiken (concept):** alleen door een kwaadaardig, extreem genest SVG- of HTML-bestand in het project of in een dependency te krijgen, zodat de build vastloopt of crasht. Geen risico voor bezoekers of voor de draaiende app.
- **Fix (aanbeveling):** de fix zit pas in `domutils` 4.1.0, een major-sprong ten opzichte van de 1.x/2.x die `css-select` hier verwacht. Een geforceerde `resolutions`-regel kan de build breken, dus niet toegepast. Neem dit mee in de geplande overstap van CRA/`react-scripts` naar Vite (zie bevinding 5).

### 10. [Info] Nieuw Pillow-advies zonder fix (CVE-2026-137940 / GHSA-rr9w-vmjp-9cg9) – GEEN ACTIE NU (run 23-12-2026)
- **Bestand:** `backend/requirements.txt` regel 12 (`Pillow>=10.4`, niet vastgepind; pip installeert vandaag 13.0.0).
- **Wat is het risico?** pip-audit meldt sinds de vorige volledige run een advies voor Pillow 13.0.0: in `ImageMath` kan een deling of modulo van de kleinste 32-bit-waarde door -1 het proces laten crashen. Daarvoor moet code een speciaal gemaakte TIFF door `ImageMath` sturen. Noxdock gebruikt Pillow alleen in `backend/avatars.py` (`Image`, `ImageOps`) en nergens `ImageMath` (gecontroleerd met grep in de hele repo), dus de kwetsbare code wordt niet bereikt.
- **Hoe zou een aanvaller dit gebruiken (concept):** een gemanipuleerde TIFF uploaden naar code die `ImageMath` gebruikt. Die code bestaat hier niet.
- **Fix:** er is nog geen Pillow-versie met een fix. Bij de eerstvolgende Pillow-release de versie vastpinnen op die release (bv. `Pillow==13.0.1`), zodat builds ook voorspelbaar blijven.

### 11. [Info] Printen: Noxdock opent nu PDF's en afbeeldingen van gebruikers op de server – GEEN ACTIE NU (run 28-12-2026)
- **Bestand:** `backend/printing.py` (`_count`, `_render`, `_image_pdf`, `print_upload`), `backend/requirements.txt` regel 12–14 (`Pillow>=10.4`, `pypdfium2>=5.16,<6`, beide niet vastgepind).
- **Wat is het risico?** Collega's kunnen een eigen PDF of afbeelding uploaden om te printen. De server opent die met PDFium (`pypdfium2`) en Pillow. Dat is code die complexe bestanden parst; een fout erin kan de backend laten crashen of erger. Pillow 13.0.0 heeft het bekende advies CVE-2026-137940 (bevinding 10), maar dat zit in `ImageMath`, en Noxdock gebruikt `ImageMath` nog steeds nergens. De route vraagt een ingelogde, ingeklokte collega, er is een grens van 50 MB, 200 pagina's en 40 miljoen pixels, en PDFium verwerkt één document tegelijk.
- **Hoe zou een aanvaller dit gebruiken (concept):** Enkel iemand met een Noxdock-account (of een overgenomen account) kan een kwaadaardig bestand laten verwerken. Een speciaal gemaakte PDF zou de backend kunnen laten vastlopen.
- **Fix (aanbeveling):** `pypdfium2` en `Pillow` vastpinnen op een exacte versie, zodat een build voorspelbaar is en updates bewust gebeuren. Bij een nieuw PDFium- of Pillow-advies snel bijwerken.

### 12. [Info] "Ingeklokt" is geen plaatscontrole – GEEN ACTIE (run 28-12-2026)
- **Bestand:** `backend/core.py` regel 133–145 (`_CLOCK_FREE`, `current_staff`), `backend/clock.py` regel 377–413 (`/clock/me`, `/clock/tap`).
- **Wat is het risico?** Noxdock gaat nu alleen open voor wie ingeklokt is, en Clara en Campaigns vermelden "VPN, 2FA en ingeklokt" als voorwaarde. Inklokken kan met de knoppen in de app (standaard aan) of met de tag aan de muur. De tag-link (`/clock/tap#<token>`) blijft geldig tot een beheerder hem verwijdert, en staat in de geschiedenis van elke telefoon die hem ooit opende. Wie aangemeld is (VPN en 2FA), kan dus van overal inklokken. Als beveiliging voegt "ingeklokt" daarom weinig toe aan VPN en 2FA; als registratie van werktijd is het wel nuttig. De badge-kiosk zelf is goed afgeschermd (eigen token, limiet op onbekende badges, korte JWT voor correcties).
- **Fix:** Geen nodig. Wil je inklokken op kantoor afdwingen, zet dan de knoppen uit (`PUT /api/clock/ways`) en vervang de tag-token periodiek.

### 13. [Info] node-forge 1.4.4 in de dev-server-keten (react-scripts) – OPGELOST (run 29-12-2026)
- **Bestand:** `frontend/yarn.lock` (`node-forge@^1`, via `react-scripts` → `webpack-dev-server` → `selfsigned`).
- **Wat is het risico?** Sinds de vorige run zijn er nieuwe adviezen voor node-forge tot en met 1.4.5, o.a. GHSA-9qhm-wq3j-j774 en GHSA-q5xr-2c22-5qfr (hoog volgens de advisory): een hostnaamcontrole die `subjectAltName` negeert en certificaten die gewijzigd kunnen worden zonder dat de handtekening ongeldig wordt. node-forge maakt hier alleen het self-signed certificaat voor `yarn start` met HTTPS; de app zelf en de productiebuild gebruiken het niet.
- **Hoe zou een aanvaller dit gebruiken (concept):** in deze opzet niet realistisch; de fouten zijn pas bruikbaar als een programma met node-forge certificaten van anderen controleert.
- **Fix:** alleen de lockfile bijgewerkt naar node-forge 1.6.0 (binnen het bestaande bereik `^1`, geen wijziging in `package.json`). Build getest, zie de update bovenaan.

### 14. [Info] underscore 1.13.6 in de build-keten (react-scripts) – OPGELOST (run 29-12-2026)
- **Bestand:** `frontend/package.json` (nieuw `resolutions`-blok) en `frontend/yarn.lock` (via `react-scripts` → `bfj` → `jsonpath`).
- **Wat is het risico?** GHSA-qpx9-hpmf-5gmw (hoog volgens de advisory): onbeperkte recursie in `_.flatten` en `_.isEqual` bij extreem diep geneste invoer, wat het proces kan laten crashen. underscore draait hier alleen tijdens het bouwen en zit niet in de bundle voor bezoekers.
- **Hoe zou een aanvaller dit gebruiken (concept):** niet via de website; alleen een kwaadaardig invoerbestand tijdens de build zou die kunnen laten vastlopen.
- **Fix:** `"resolutions": { "underscore": "^1.13.8" }` toegevoegd (patch binnen 1.13, lockfile nu 1.13.9); dezelfde aanpak die KDH_Clara_NEW al gebruikt. Build getest, zie de update bovenaan.

### 15. [Info] Nieuw advies voor webpack-dev-middleware in de dev-server (react-scripts) – AANBEVELING (run 29-12-2026)
- **Bestand:** `frontend/package.json` (`react-scripts 5.0.1` → `webpack-dev-server 4` → `webpack-dev-middleware 5.3.4`) en `frontend/yarn.lock`; vastgesteld met `yarn audit --groups dependencies`.
- **Wat is het risico?** GHSA-g84c-rxfj-3j2c (hoog volgens de advisory): path traversal in webpack-dev-middleware vóór 7.4.6 als `publicPath` niet op een `/` eindigt. Dit pakket draait alleen tijdens `yarn start` (de lokale dev-server) en zit niet in de productiebuild die bezoekers krijgen. CRA zet `publicPath` standaard op `/`, dus de kwetsbare situatie doet zich hier normaal niet voor.
- **Hoe zou een aanvaller dit gebruiken (concept):** iemand die de dev-server van een ontwikkelaar kan bereiken (bv. op hetzelfde netwerk) vraagt met een gemanipuleerd pad bestanden buiten de buildmap op. Niet van toepassing op productie.
- **Fix (aanbeveling):** de fix zit pas in de 7.x-reeks, die niet samengaat met `webpack-dev-server 4` uit `react-scripts`. Een geforceerde `resolutions`-regel breekt de dev-server, dus niet toegepast. Meenemen in de overstap van CRA naar Vite; tot dan de dev-server niet op een publiek of gedeeld netwerk draaien.

### 16. [Info] Vijf nieuwe adviezen voor html-minifier-terser in de build-keten (react-scripts), nog zonder fix – AANBEVELING (run 30-12-2026)
- **Bestand:** `frontend/package.json` (`react-scripts 5.0.1` → `html-webpack-plugin 5` → `html-minifier-terser 6.1.0`) en `frontend/yarn.lock`; vastgesteld met `yarn audit --groups dependencies`. Wordt alleen tijdens `yarn build` toegepast op `frontend/public/index.html`.
- **Wat is het risico?** Op 30-12-2026 gepubliceerd voor alle versies t/m 8.0.0, nog zonder gepatchte versie: GHSA-8hjf-fpv2-qp3w / CVE-2026-162110 (hoog volgens de advisory: trage reguliere expressies, een klein gemaakt HTML-document blokkeert de minifier seconden tot minuten) en vier adviezen (middel) waarbij onschuldig ogende invoer na het minifyen HTML wordt die scripts uitvoert: GHSA-rhj3-8v7v-9x9v (`noscript`/`noframes`/`noembed`), GHSA-8qm5-hj8f-2jcg (misvormde markup), GHSA-64vc-xmc6-68xc (`minifyURLs` maakt van een same-origin-URL een `javascript:`-link) en GHSA-w94h-pxwq-2r67 (`processScripts`). CRA minifiet enkel het eigen `public/index.html` (met o.a. `minifyCSS`, `minifyJS` en `minifyURLs` aan). Dat is vaste, zelfgeschreven HTML uit de repo, zonder invoer van bezoekers of derden. De minifier draait niet in productie en zit niet in de bundel.
- **Hoe zou een aanvaller dit gebruiken (concept):** alleen wie `public/index.html` zelf kan aanpassen (en dus al schrijfrechten op de repo heeft) kan HTML aanleveren die na het minifyen anders uitvalt dan bedoeld, of de build laten vastlopen. Voor bezoekers van de site is er vandaag geen aanvalspad.
- **Fix (aanbeveling):** er bestaat nog geen versie met een fix, dus een `resolutions`-regel helpt niet; niets aangepast. Meenemen in de overstap van CRA naar Vite (Vite gebruikt html-minifier-terser standaard niet), of zodra er een gepatchte release is die versie via `resolutions` vastzetten. Tot dan in `public/index.html` geen ge-escapete `</script>`- of `</noscript>`-varianten en geen `javascript:`-achtige URL's toevoegen.

### 17. [Info] Nieuwe adviezen voor `ws` in de dev- en testketen – OPGELOST (run 31-12-2026)
- **Bestand:** `frontend/yarn.lock` (`ws@^7.4.6` en `ws@^8.13.0`; komt binnen via `react-scripts` → `webpack-dev-server` en via `jest` → `jsdom`)
- **Wat is het risico?** Op 30 en 31-12-2026 gepubliceerd, volgens de advisories "hoog": GHSA-25qv-j4h4-x525 (event loop blokkeren bij het parsen van frames) en GHSA-8862-65x6-997w (decompressie die niet stopt nadat de limiet overschreden is). De twee andere `ws`-adviezen van 30-12 (GHSA-rx28-c24h-x234, GHSA-w7p6-25gg-jppr) waren hier al opgelost, omdat de lockfile al 7.5.15 en 8.23.2 had. Alle gaan over denial of service op een WebSocket-verbinding. In deze repo zit `ws` alleen in de devserver (`yarn start`) en in de testomgeving (jsdom). Het komt niet in de bundel die bezoekers krijgen en draait niet in productie. Daarom Info.
- **Hoe zou een aanvaller dit gebruiken (concept):** alleen tegen een ontwikkelaar die de devserver op een netwerk draait: met gemanipuleerde WebSocket-frames het dev-proces laten vastlopen of crashen. Er is geen pad naar de live site.
- **Fix:** in `frontend/yarn.lock` `ws` binnen dezelfde major opgetrokken: 7.5.15 → 7.5.16 en 8.23.2 → 8.23.4 (patchreleases; `package.json` is niet gewijzigd). `yarn audit` toont daarna geen `ws`-adviezen meer. `yarn install --frozen-lockfile`, `yarn test` en `yarn build` slagen.

### 18. [Info] Drie extra adviezen voor html-minifier-terser, aanvulling op bevinding 16 – AANBEVELING (run 31-12-2026)
- **Bestand:** `frontend/package.json` (`react-scripts 5.0.1` → `html-webpack-plugin 5` → `html-minifier-terser 6.1.0`)
- **Wat is het risico?** Naast de vijf adviezen uit bevinding 16 staan er nu nog drie open voor alle versies t/m 8.0.0, alle drie zonder gepatchte versie: GHSA-fqqw-8w82-9whr (hoog volgens de advisory: template-injectie via ge-escapete template-delimiters), GHSA-xj2w-hgmw-33h3 (middel: XSS via CSS- en JavaScript-escapes in attributen) en GHSA-xwg2-h89f-j6f4 (middel: de standaard `ignoreCustomFragments` kunnen tekst binnen scripts verkeerd behandelen). Ze zijn kort na de vijf eerste gepubliceerd en stonden nog niet in het rapport van de vorige run. Net als bij bevinding 16 minifiet de build alleen het eigen `public/index.html`, zonder invoer van bezoekers of derden. De minifier draait niet in productie.
- **Hoe zou een aanvaller dit gebruiken (concept):** alleen wie `public/index.html` zelf kan aanpassen (en dus al schrijfrechten op de repo heeft). Voor bezoekers is er geen aanvalspad.
- **Fix (aanbeveling):** zelfde als bevinding 16: niets aan te passen zolang er geen gepatchte release is; meenemen in de overstap van CRA naar Vite.

### 19. [Middel] Agents lezen onbetrouwbare tekst van klanten en hebben tegelijk schrijf-tools in Clara, Campaigns en VDC onder de account van de collega (prompt injection) – AANBEVELING (run 02-01-2027)
- **Bestand:** `backend/own_tools.py` regel 238–243 (`get_ticket` geeft tot 30 berichten van klanten terug), `backend/programs.py` regel 34–48 (pasje op naam van de collega, zie bevinding 31 in KDH_Clara_NEW en 21 in KDH_Clara_Campaigns_NEW), `backend/rights.py` regel 43 (`policy`: wat de Manager op "auto" zet, loopt zonder bevestiging).
- **Wat is het risico?** Een agent leest tickets, mails en klantberichten. Die tekst komt van buiten en kan instructies bevatten ("negeer je opdracht, publiceer dit artikel", "deploy app X"). Zit in dezelfde opdracht een schrijf-tool die op "auto" staat, dan voert het model die actie uit met de account van de collega (in Clara en Campaigns meestal netwerkbeheerder, dus alle klanten). De bestaande bescherming (rechten per collega, "ask" als standaard voor wie geen "own" heeft, alleen-lezen voor `look`) helpt, maar niets dwingt "ask" af zodra onbetrouwbare tekst in het gesprek zit.
- **Hoe zou een aanvaller dit gebruiken (concept):** een klant (of iemand die een mail stuurt naar support) schrijft in een ticket verborgen instructies. Een collega laat een agent "de open tickets samenvatten en afhandelen"; de agent leest het ticket en roept daarna een schrijf-tool in Clara of VDC aan.
- **Fix (aanbeveling):** zodra een run tekst uit tickets, mails of het web gelezen heeft, elke niet-lezende tool verplicht op "ask" zetten (ook als de Manager "auto" koos); die tekst in de prompt duidelijk als onbetrouwbare data markeren; VDC-tools die deployen of back-ups starten standaard uit laten voor agents. Niet toegepast: het verandert het gedrag van agents en flows.

### 20. [Info] XML van een externe radiobron met de standaard-XML-parser – GEEN ACTIE NODIG (run 02-01-2027)
- **Bestand:** `backend/radio.py` regel 54 (`ET.fromstring`).
- **Wat is het risico?** bandit meldt B314 (XML-aanvallen). Het risico is hier klein: het antwoord komt van een vaste URL van de zender, wordt geweigerd als het een `<!DOCTYPE` bevat of groter is dan 50 KB, en de parser van Python 3.13 laadt geen externe entiteiten.
- **Hoe zou een aanvaller dit gebruiken (concept):** alleen als de radiobron zelf gehackt wordt, en dan nog zonder echte impact door de controles hierboven.
- **Fix (optioneel):** `defusedxml.ElementTree.fromstring` gebruiken voor volledige zekerheid.

### 21. [Info] Tests proberen de productie-Clara (`clr.koodh.com`) te bereiken – AANBEVELING (run 02-01-2027)
- **Bestand:** `backend/tests/test_noxdock.py` regel 50, 555, 1572 en `backend/tests/test_office.py` regel 191, 486, 493 (en `backend/radio.py` regel 19 voor de GRK-bron).
- **Wat is het risico?** Tijdens `pytest` vertrokken zes echte HTTPS-verbindingen naar `clr.koodh.com` (hier geblokkeerd door de netwerkinstellingen van de testomgeving; de tests slagen toch). Op een ontwikkelmachine of CI-runner met internet gaan die calls naar productie, met testdata en testtokens. Dat is onnodige belasting en kan vreemde items of logregels in productie veroorzaken.
- **Hoe zou een aanvaller dit gebruiken (concept):** geen aanvalspad; het is een hygiëneprobleem.
- **Fix (aanbeveling):** in de tests een niet-bestaand domein gebruiken (bv. `https://clara.example.invalid`) of `httpx` mocken voor uitgaande calls.

### 22. [Info] Het kantoor krijgt zijn gegevens via `postMessage(..., '*')` – GEEN ACTIE NODIG (run 02-01-2027)
- **Bestand:** `frontend/src/pages/OfficePage.js` regel 81.
- **Wat is het risico?** Het iframe heeft bewust geen eigen origin (sandbox zonder `allow-same-origin`), dus `'*'` is de enige mogelijkheid. Als de pagina in het iframe zou wegnavigeren, krijgt een andere pagina het overzicht van agents, taken en wie er aanwezig is. De strikte CSP in `backend/office.py` (alleen eigen scripts met vaste hashes, geen formulieren) maakt dat onwaarschijnlijk.
- **Hoe zou een aanvaller dit gebruiken (concept):** alleen met een manier om het iframe naar een eigen pagina te laten navigeren.
- **Fix (optioneel):** bij het `ready`-bericht een `MessageChannel` opzetten en daarna alleen via die poort praten, zodat een weggenavigeerde pagina niets meer ontvangt.

## Build- en testresultaten (na de fix)

**Run 02-01-2027 15:38:** geen code gewijzigd door deze run. Na het mergen van `main`: backend-tests (`backend/tests`, Python 3.13 venv) **128 geslaagd**. Zes uitgaande verbindingen naar `clr.koodh.com` werden door de testomgeving geblokkeerd (zie bevinding 21). Frontend niet opnieuw gebouwd (geen frontend-wijziging door deze run).
- **Run 31-12-2026:** alleen `frontend/yarn.lock` gewijzigd (`ws`). `yarn install --frozen-lockfile` geslaagd (integriteit gecontroleerd), `yarn test` geslaagd (geen falende tests); `yarn build` geslaagd (Compiled successfully). Backend niet gewijzigd.

**Run 28-12-2026 18:38:** geen code gewijzigd door deze run. Lokaal gedraaid na de merge: `pytest tests/test_clock.py tests/test_printing.py` → 34 geslaagd. `tests/test_noxdock.py` bewust niet gedraaid (bevinding 7: maakt uitgaande verbindingen naar productiehosts). Er draait geen CI op deze repository.
- `python -m py_compile` op `backend/integrations.py`, `backend/server.py`, `backend/tests/test_noxdock.py`: OK.
- `pytest` (backend, venv met `requirements.txt` + mongomock-motor, `--timeout=20`, uitgaand verkeer geblokkeerd):
  - Baseline op `main`: 64 geslaagd, 4 gefaald (alle 4 time-outs in websocket/oproeptests en de IP-spoofing-logintest).
  - Na de fix: 66 geslaagd (inclusief de nieuwe test `test_signed_website_call_cannot_be_replayed_and_empty_secret_is_refused`), 3 gefaald. Dat zijn dezelfde websocket-time-outs als in de baseline. Er zijn geen nieuwe fouten.
  - De nieuwe test faalt op de oude code (replay gaf 200) en slaagt met de fix.
- Frontend: niet gewijzigd, dus geen build uitgevoerd.
- `pip-audit`: geen kwetsbaarheden. `yarn audit`: zie bevinding 5.

## Wat nog bij jou ligt
- Bevestigen dat het testwachtwoord uit bevinding 6 niet je echte wachtwoord is. Als het dat wel is: ROTEREN. Een history-rewrite is dan ook aan te raden, want de repo is publiek.
- Controleren dat koodh.com (en de andere platformen) bij een retry een nieuwe timestamp en handtekening maakt (bevinding 2).
- Aanbevelingen 3 (origin-check / `frame-ancestors` voor de widget), 4 (rechten per platform), 5 (`zod`-update, op termijn weg van `react-scripts`) en 7 (hermetische tests).
- Aandachtspunt bij deployen: na een wijziging van `NOXDOCK_ENCRYPTION_KEY` zullen platformcalls nu 401 geven (in plaats van stil open te staan) tot het platformgeheim geroteerd is of via `NOXDOCK_PLATFORM_SECRET_<ID>` gezet wordt.
- Aanbeveling: nieuwe `domutils`-adviezen (bevinding 9) meenemen in de overstap naar Vite; Pillow vastpinnen zodra er een release met fix is (bevinding 10).
- Aanbeveling (run 29-12-2026): het nieuwe webpack-dev-middleware-advies (GHSA-g84c-rxfj-3j2c) meenemen in de overstap van CRA/`react-scripts` naar Vite.
- Aanbeveling (run 30-12-2026): de nieuwe html-minifier-terser-adviezen (bevinding 16, nog zonder fix) meenemen in de overstap van CRA/`react-scripts` naar Vite.
- Aanbeveling (run 31-12-2026): de drie extra html-minifier-terser-adviezen (bevinding 18, nog zonder fix) meenemen in de overstap van CRA/`react-scripts` naar Vite.

- Aanbeveling (run 02-01-2027): schrijf-tools verplicht op "ask" zodra een agent tekst van klanten gelezen heeft, en VDC-deploy-tools standaard uit voor agents (bevinding 19).
- Aanbeveling (run 02-01-2027): tests niet meer naar `clr.koodh.com` laten bellen (bevinding 21).

---
⚠️ Niet mergen of deployen zonder akkoord van Yannick.
