# Payvify: planul complet de testare (manual + automat)

Document de lucru pentru proprietarul platformei. Scop: să poți dovedi, de la A la Z, că fiecare funcție pe care Payvify o are și o oferă funcționează pe payvify.io.

- Ultima verificare față de cod: 2026-11-30 (ramura `main`, cu modificările din arborele de lucru din aceeași zi).
- Sursa adevărului este codul din `C:\Users\butuc\Desktop\Payvify Project CARBON`. Orice etichetă de interfață, meniu, buton sau câmp API este citată exact, în engleză, așa cum apare în produs; explicațiile sunt în română.
- Fapte care nu se negociază în niciun test:
  - payvify.io nu are testnet. O factură pe `base_sepolia` este refuzată. Testul onest este o plată reală de 1 USD în USDC pe Base sau pe Solana.
  - Un webhook primește cel mult 5 încercări de livrare în total (retrimiterile manuale intră în cele 5). Reîncercările automate sunt verificate la fiecare 15 minute de un program Vercel (`payment-sweep`).
  - Taxa platformei (implicit 0,5%) pe Bitcoin, Litecoin, Dogecoin, TRON, monedele native (ETH, POL, BNB) și pe transferurile directe EVM se înregistrează pe soldul de taxe al comerciantului (fee balance). Când soldul atinge limita, aceste metode se pun pe pauză până la plată. Limita este a platformei (implicit 5 USD; o schimbi în Admin > Kill-Switches & Fees, „Fee balance limit (USD)”), iar un cont poate avea o limită proprie, setată din fișa lui. Mai jos, „limita” înseamnă limita care se aplică contului testat (o vezi în dashboard, „Your limit”). Bitcoin se oprește la aceeași limită, exact ca Litecoin, Dogecoin și TRON. Paginile publice, documentația, ghidurile și articolele arată singure limita platformei (TC-ADM-49).
  - Contractul PayvifyRouter nu este auditat. Nu scrie nicăieri, nici în rezultate de test, că ar fi auditat.
  - Payvify nu ține niciodată banii clienților: plata merge direct în portofelul comerciantului.
- Valorile din setări se schimbă din super admin: taxa platformei, limita soldului de taxe, suprataxa white-label și pragul de la care white-label e gratuit, fereastra facturii, minimul și maximul unei facturi, cota și pragul de plată al afiliaților, rețelele, monedele și perechile pornite, confirmările fiecărei rețele. Paginile publice, documentația, ghidurile și blogul le citează prin tokenuri (`{{fee_percent}}` și celelalte, vezi `README.md`, „Settings in public text”) și arată valoarea nouă în cel mult 15 secunde, fără deploy (TC-ADM-49, TC-ADM-50); dashboardul, checkout-ul, turul ghidat și emailurile folosesc și ele valorile curente acolo unde le afișează. Valorile citate în acest document sunt cele implicite (taxa 0,5%, limita 5 USD, white-label 0,5% până la 20.000 USD decontați, fereastra 30 de minute, minim 0,50 USD, maxim 1.000.000 USD, afiliați 20% și 10 USD, 9 rețele, 11 monede și 22 de perechi pornite). Dacă le-ai schimbat, așteaptă-te la valorile tale.

## Cuprins

- [0. Cum folosești documentul](#0-cum-folosești-documentul)
- [1. Testele automate](#1-testele-automate)
- [2. Site public](#2-site-public)
- [3. Cont comerciant](#3-cont-comerciant)
- [4. Magazine și adrese de plată](#4-magazine-și-adrese-de-plată)
- [5. Facturi și checkout](#5-facturi-și-checkout)
- [6. Payment links și profil public](#6-payment-links-și-profil-public)
- [7. Webhooks](#7-webhooks)
- [8. Dashboard comerciant](#8-dashboard-comerciant)
- [9. Pluginuri](#9-pluginuri)
- [10. Super admin](#10-super-admin)
- [11. Taxe și venit](#11-taxe-și-venit)
- [12. Operațiuni](#12-operațiuni)
- [13. Securitate](#13-securitate)
- [14. Lista de verificare înainte de lansare și la fiecare deploy](#14-lista-de-verificare-înainte-de-lansare-și-la-fiecare-deploy)
- [Anexa A. Date de test](#anexa-a-date-de-test)
- [Anexa B. Glosar RO-EN al termenilor din interfață](#anexa-b-glosar-ro-en-al-termenilor-din-interfață)
- [Anexa C. Fișă rapidă API](#anexa-c-fișă-rapidă-api)

---

## 0. Cum folosești documentul

### 0.1 Ordinea recomandată

1. Rulează testele automate din secțiunea 1 (fără bani, fără bază de date). Dacă ceva pică aici, nu începe testele manuale.
2. Pregătește conturile și portofelele de test (0.4) și datele din Anexa A.
3. Parcurge secțiunile 2-13 în ordine. Fiecare caz de test (TC) se poate rula separat; precondițiile spun ce trebuie să existe înainte.
4. La final bifează lista din secțiunea 14 (go-live) și păstrează lista de regresie pentru fiecare deploy.

Cum citești un caz de test:

| Câmp | Ce înseamnă |
|---|---|
| ID | `TC-<ZONĂ>-<NN>`. Zona spune secțiunea (de ex. `TC-WH` = webhooks, `TC-RAIL` = o pereche rețea/monedă). |
| Scop | Ce dovedește testul, într-o frază. |
| Precondiții | Ce trebuie să existe înainte (cont, magazin, adresă, sold de taxe etc.). |
| Pași | Pași numerotați, cu clicuri, URL-uri și câmpuri exacte. Etichetele din interfață sunt între ghilimele, în engleză. |
| Rezultat așteptat | Ce trebuie să vezi ca testul să treacă. Orice abatere = FAIL. |
| Unde verific | Pagina, tabelul, logul sau exploratorul de blocuri unde confirmi. |
| Automatizat de | Verificarea automată care acoperă același lucru (id din `npm run verify`, fișier de test sau script), sau „Manual” când nu există. |

### 0.2 Mediul de test

- **Producție (payvify.io):** singurul mediu în care se poate testa cu bani reali. Nu există sandbox și nici testnet. Orice factură creată prin API sau din dashboard este reală și poate fi plătită de oricine are linkul.
- **Local, fără bază de date:** `npm run typecheck`, `npm test`, `npm run verify` (suita statică), `npm run check:plugins`, `npm run build:plugins -- --check`, testele de pluginuri în Docker cu API-ul simulat (`scripts/plugin-mock-api/server.mjs`). Nu ating baza de date și nici payvify.io.
- **Atenție, `.env.local` indică baza de date LIVE de producție.** Nu rula niciodată pe mașina ta `npm run dev`, `npm run build`, `npm run start`, `npm run db:seed`, `npm run aml:seed-ofac`, `npm run admin:promote` sau scripturile `deploy:*` cu acest fișier. Suitele care citesc baza (`npm run verify -- --db`, `npm run check:sql`, `npm run e2e:*`) lucrează în tranzacții care se termină cu ROLLBACK, dar rulează-le doar conștient, cu variabilele cerute și niciodată în timpul unei migrări.
- **Docker Desktop** este necesar pentru `php -l` și pentru testele de pluginuri (WordPress, PrestaShop, OpenCart, Magento, WHMCS).
- **Browsere:** Chrome sau Edge actual pe desktop; un telefon real (Android sau iOS) pentru QR și pentru lățimea de 360 px.
- **Portofele:** MetaMask sau Rabby (EVM), Phantom sau Solflare (Solana), un portofel Bitcoin/Litecoin/Dogecoin, TronLink pentru TRON. Pentru testele de exchange: un cont la un exchange care permite retrageri pe rețeaua cerută.

### 0.3 Ce costă un test real

| Test | Sumă factură | Taxa rețelei (orientativ) | Taxa Payvify (implicit 0,5%) | Unde ajung banii |
|---|---|---|---|---|
| USDC pe Base (recomandat) | 1,00 USD | sub 0,01 USD (plătită în ETH) | 0,005 USD, separată on-chain de router | portofelul tău de plată, minus taxa |
| USDC pe Solana (recomandat) | 1,00 USD | sub 0,01 USD (plătită în SOL) | 0,005 USD, al doilea transfer în aceeași tranzacție | portofelul tău Solana, minus taxa |
| USDT pe TRON | 1,00 USD | aproximativ 1 USD în energie/TRX | 0,005 USD pe soldul de taxe | portofelul tău TRON, integral |
| BTC | minimum 5 USD (vezi nota) | variabilă, de obicei 0,5-3 USD | pe soldul de taxe | portofelul tău Bitcoin, integral |
| LTC / DOGE / TRX | 1 USD | câțiva cenți | pe soldul de taxe | portofelul tău, integral |
| ETH / POL / BNB nativ | 1 USD | sub 0,10 USD | pe soldul de taxe | portofelul tău, integral |

- Banii unui test ajung în propriul tău portofel de plată, deci costul real al testului este doar taxa rețelei plus taxa Payvify (implicit 0,5%).
- Nota BTC: minimul monedei este 0,00001 BTC. Dacă prețul BTC trece de 100.000 USD, 1 USD este sub acest minim și factura e refuzată cu `AMOUNT_BELOW_COIN_MINIMUM`. Folosește 5 USD pentru BTC.
- Nota DOGE și TRX: minimul este 1 DOGE, respectiv 1 TRX. La prețurile obișnuite 1 USD trece de minim; dacă nu, crește suma.
- Un set complet al celor 22 de perechi costă, în total, aproximativ 30-40 USD în taxe de rețea (mai ales BTC și TRON). Restul banilor rămân la tine.

### 0.4 Conturi și portofele de test

| Cont | Rol | Configurare | Folosit în |
|---|---|---|---|
| `qa_merchant_a` | merchant | 2FA oprit, un magazin, adrese pe toate cele 9 rețele | majoritatea testelor de plată |
| `qa_merchant_b` | merchant | 2FA pornit (Telegram), două magazine | 2FA, wallet lock, comutatorul de magazin |
| `qa_merchant_ban` | merchant | creat doar pentru blocare | testele de ban |
| contul tău de super admin | super_admin | 2FA înrolat (TOTP și/sau Telegram), `ADMIN_MASTER_PIN` cunoscut | secțiunea 10 |
| un cont referit | merchant | înregistrat cu `?ref=<codul lui qa_merchant_a>` | afiliați |

- Folosește nume de utilizator care încep cu `qa_` ca să le găsești ușor în `/admin/merchants` (căutare „qa_”).
- Păstrează cheia personală `pvf_user_...` a fiecărui cont într-un manager de parole. Fără ea nu te poți autentifica.
- Pentru fiecare cont de test notează: ID utilizator (`usr_...`), ID magazin (`mrc_...`), prefixul cheii API (`pvf_live_...`). Nu copia niciodată cheile întregi în rapoarte.
- Un receptor de webhook public pe HTTPS (de exemplu exemplul Node din `/docs`, rulat pe un server propriu). Adresele private (`localhost`, `127.0.0.1`, `10.x`, `192.168.x`, `.local`) sunt refuzate în producție.

### 0.5 Date de test

Toate adresele, sumele, ID-urile de comandă și payload-urile sunt în [Anexa A](#anexa-a-date-de-test). Adresele exemplu sunt valide ca format, dar NU trimite fonduri spre ele.

### 0.6 Legendă

| Marcaj | Sens |
|---|---|
| PASS / FAIL / BLOCAT / N/A | Rezultatul unui TC. BLOCAT = o precondiție lipsește; N/A = funcția e oprită voit (de ex. o monedă pusă pe pauză de tine). |
| P1 / P2 / P3 | Prioritate: P1 = bani sau securitate (blochează lansarea), P2 = funcție importantă, P3 = cosmetic. Prioritatea apare în paranteză după titlu. |
| [cost] | Testul cere o plată reală (vezi 0.3). |
| `static.*`, `db.*`, `external.*`, `http.*` | ID-uri de verificări din `npm run verify` (vezi `docs/VERIFY.md`). |
| `tests/x.test.ts` | Test unitar rulat de `npm test`. |
| `scripts/plugin-tests/...` | Teste de plugin în Docker cu API-ul simulat. |

Regulă de raportare: pentru fiecare FAIL notează ID-ul TC, ora (UTC), ID-ul facturii (`inv_...`), hash-ul tranzacției și o captură de ecran. Nu include chei sau secrete.

### 0.7 Reguli de siguranță în timpul testelor

1. Nu lipi chei API, secrete de webhook, PIN-ul de admin sau coduri 2FA în tichete, chat sau rapoarte.
2. Nu trimite fonduri pe adresele din Anexa A.
3. Testele care schimbă setări globale (kill-switch, comutatoare de rețea sau monedă, taxa) se fac într-o fereastră liniștită și se readuc imediat la valoarea inițială. Notează valoarea inițială înainte.
4. Testele de ban, resetare 2FA și rotire de chei se fac doar pe conturile `qa_`.
5. Rambursările sunt manuale: le trimiți tu din portofelul tău. Payvify nu poate rambursa.

### 0.8 Matrice de acoperire

„Cu acoperire automată” înseamnă că o verificare automată (verify, test unitar sau test de plugin) dovedește logica, total sau parțial; testul manual rămâne necesar acolo unde intră bani reali, browsere, telefoane sau platforme terțe. „Doar manual” = nicio verificare automată.

| Secțiune | Zonă | ID-uri | Cazuri | Cu acoperire automată | Doar manual |
|---|---|---|---|---|---|
| 1 | Teste automate | TC-AUTO-01...25 | 25 | 25 | 0 |
| 2 | Site public | TC-PUB-01...36 | 36 | 25 | 11 |
| 3 | Cont comerciant | TC-ACC-01...22 | 22 | 7 | 15 |
| 4 | Magazine și adrese de plată | TC-STORE-01...21 | 21 | 13 | 8 |
| 5 | Cele 22 de perechi | TC-RAIL-01...22 | 22 | 22 (logica; plata reală e manuală) | 0 |
| 5 | Facturi, reguli, checkout | TC-INV-01...34 | 34 | 33 | 1 |
| 5 | Soldul de taxe | TC-FEEBAL-01...07 | 7 | 4 | 3 |
| 5 | White-label | TC-WL-01...05 | 5 | 5 | 0 |
| 6 | Payment links și profil public | TC-LINK-01...16 | 16 | 6 | 10 |
| 7 | Webhooks | TC-WH-01...16 | 16 | 13 | 3 |
| 8 | Dashboard comerciant | TC-DASH-01...27 | 27 | 17 | 10 |
| 9 | Pluginuri, comune | TC-PLG-01...06 | 6 | 6 | 0 |
| 9 | WooCommerce | TC-WOO-01...10 | 10 | 10 (cu API simulat) | 0 |
| 9 | Easy Digital Downloads | TC-EDD-01...05 | 5 | 5 (cu API simulat) | 0 |
| 9 | PrestaShop | TC-PS-01...08 | 8 | 8 (cu API simulat) | 0 |
| 9 | OpenCart | TC-OC-01...06 | 6 | 6 (cu API simulat) | 0 |
| 9 | Magento 2 | TC-MG-01...06 | 6 | 4 (substituenți, fără Magento real) | 2 |
| 9 | WHMCS | TC-WHMCS-01...05 | 5 | 4 (substituenți, fără WHMCS real) | 1 |
| 10 | Super admin | TC-ADM-01...49 | 49 | 37 | 12 |
| 11 | Taxe și venit | TC-REV-01...12 | 12 | 10 | 2 |
| 12 | Operațiuni | TC-OPS-01...13 | 13 | 11 | 2 |
| 13 | Securitate | TC-SEC-01...16 | 16 | 12 | 4 |
| | **Total** | | **367** | **283** | **84** |

Cazurile marcate [cost] cer o plată reală; restul nu costă nimic.

---

## 1. Testele automate

Toate comenzile se rulează din rădăcina proiectului, în PowerShell sau Git Bash. Niciuna din TC-AUTO-01...09, 14...22 nu atinge baza de date sau payvify.io.

Opțiunile `npm run verify` (detalii complete în `docs/VERIFY.md`):

| Opțiune | Efect | Limită de timp |
|---|---|---|
| (niciuna) sau `--static` | suita statică: tipuri, teste unitare, auto-testele verificatorului, pluginuri, gărzi de rută, acoperirea celor 22 de perechi | 35 min |
| `--external` | API-uri publice de lanț, RPC și preț, doar citire | 6 min |
| `--db` | codul real pe copii temporare ale tabelelor live, cu ROLLBACK; cere `PAYVIFY_VERIFY_ALLOW_PROD=1` | 9 min |
| `--http` (+ `--base <url>`, implicit `https://payvify.io`) | cereri către site-ul live | 25 min |
| `--all` | toate suitele plus `--contracts` | suma celor de mai sus |
| `--contracts` | testele Hardhat ale contractului în suita statică | - |
| `--report <cale>` / `--json <cale>` | unde se scrie raportul Markdown / și o copie JSON | - |
| `--max-pages <n>` | câte URL-uri din sitemap verifică suita HTTP | - |

Cum citești `verify-report.md`: rezultatul global și numărătorile sunt în primul rând; tabelul „Suites” arată fiecare suită („FAIL (time limit)” = suita a fost oprită, „FAIL (crashed)” = s-a terminat cu eroare); „Failed checks” are detaliile complete ale fiecărui eșec; „Skipped checks” spune de ce a fost sărită o verificare; „All checks” listează tot. Exit code 1 la orice FAIL.

#### TC-AUTO-01 — Verificarea tipurilor (P1)
- **Scop:** Codul aplicației din `src/` compilează fără nicio eroare TypeScript.
- **Precondiții:** `npm ci` rulat o dată (sau `node_modules` prezent).
- **Pași:**
  1. Rulează `npm run typecheck` (echivalent `tsc --noEmit`).
- **Rezultat așteptat:** Comanda se termină cu exit code 0 și nu afișează nicio linie `error TS`. Pe o mașină încărcată poate fi nevoie de `NODE_OPTIONS=--max-old-space-size=8192`.
- **Unde verific:** Ieșirea din terminal; `echo $?` (Bash) sau `$LASTEXITCODE` (PowerShell) = 0.
- **Automatizat de:** `static.typecheck` în `npm run verify`.

#### TC-AUTO-02 — Toate testele unitare (P1)
- **Scop:** Logica pură (scheme de cereri, 22 de perechi, taxe, webhooks, linkuri de plată, rapoarte, verificarea sistemului etc.) trece toate testele.
- **Precondiții:** TC-AUTO-01 PASS.
- **Pași:**
  1. Rulează `npm test` (rulează `node --import tsx --test "tests/**/*.test.ts"`).
- **Rezultat așteptat:** La final, rezumatul TAP arată `# fail 0` și `# cancelled 0`. Numărul `# pass` era 676 la ultima rulare completă a echipei; un număr mai mic fără explicație înseamnă teste șterse.
- **Unde verific:** Ultimele linii din terminal (`# tests`, `# pass`, `# fail`).
- **Automatizat de:** `static.unit-tests`.

Ce acoperă fiecare fișier din `tests/` (pentru a ști ce să rulezi când o zonă se strică):

| Fișier | Ce dovedește |
|---|---|
| `request-schemas`, `universal-checkout`, `rail-controls`, `unique-amounts`, `eurc`, `checkout-safety`, `payment-methods` | crearea facturilor, cele 22 de perechi, pauza și limitele per monedă, sume unice, EUR/EURC, avertismentele din checkout, statusurile metodelor de plată |
| `fee-ledger`, `alt-chains`, `evm-payment-logs`, `payment-replay-rules`, `invoice-window`, `log-scan`, `solana-binding`, `amount-correctness` | soldul de taxe, TRON/LTC/DOGE, potrivirea plăților EVM, refolosirea tranzacțiilor, fereastra de plată, legarea Solana, corectitudinea sumelor |
| `webhook-delivery`, `webhook-signature`, `webhook-test-send`, `cron-schedule`, `outbound-and-csv` | livrarea și reîncercarea webhook-urilor, semnătura HMAC, webhook-ul de test, programul de 15 minute, protecția SSRF și CSV |
| `merchant-analytics`, `payment-links`, `merchant-account`, `two-factor`, `telegram-hub`, `tour`, `whitelabel`, `welcome-email`, `analytics` | dashboard, linkuri semnate, parola, 2FA, Telegram, turul ghidat, white-label, emailul de bun venit, statistica vizitelor |
| `admin-access`, `admin-merchant-detail`, `admin-networks`, `system-check`, `solana-gas-wallet`, `route-guards` | accesul de admin, fișa comerciantului, Networks & Coins, System check, gărzile de rută |
| `integrations-pages`, `commercial-pages`, `content-corrections`, `content-verticals`, `seo`, `plugins`, `plugin-woocommerce` | paginile de integrare, `/docs`, corecturile de conținut, SEO, manifestul pluginurilor |

#### TC-AUTO-03 — Un singur fișier de test (depanare) (P3)
- **Scop:** Poți rula rapid doar testele unei zone după o modificare.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Rulează `node --import tsx --test tests/payment-links.test.ts`.
  2. Repetă cu oricare fișier din tabelul de mai sus.
- **Rezultat așteptat:** `# fail 0` pentru fișierul ales.
- **Unde verific:** Terminalul.
- **Automatizat de:** Același fișier, inclus în `static.unit-tests`.

#### TC-AUTO-04 — Suita statică `npm run verify` și raportul (P1)
- **Scop:** Rularea implicită a verificatorului trece și scrie un raport lizibil, fără secrete.
- **Precondiții:** Docker pornit (altfel `static.plugins.php-lint` apare ca SKIP, nu FAIL).
- **Pași:**
  1. Rulează `npm run verify` (implicit doar suita `--static`, limită de timp 35 de minute).
  2. Deschide `verify-report.md` din rădăcina proiectului.
- **Rezultat așteptat:**
  - Ultima linie din terminal: `PASS: <n> passed, 0 failed, <k> skipped in <durată>` și `Report: ...verify-report.md`; exit code 0.
  - Raportul începe cu `# Payvify verification report` și `**Result: PASS**`, apoi tabelul cu `Started`, `Command`, `Suites`, `Code` (commit-ul, cu „plus uncommitted changes” dacă e cazul), `Node`.
  - Secțiunea `## Suites` are o linie per suită; `## Failed checks` lipsește; `## Skipped checks` explică fiecare SKIP (de ex. `static.contracts` fără `--contracts`).
  - `## All checks` listează fiecare verificare cu rezultat, id, zonă, ce dovedește, timp.
- **Unde verific:** Terminalul și `verify-report.md`. Adaugă `verify-report.md` în `.gitignore` înainte de commit.
- **Automatizat de:** `scripts/verify/tests/report-and-runner.test.ts` (auto-testele verificatorului, `static.verifier-self-tests`).

#### TC-AUTO-05 — Gărzile de acces pe rute (P1)
- **Scop:** Fiecare rută de admin, comerciant, utilizator, cron și API v1 verifică autorizarea înainte de a citi corpul cererii sau baza de date.
- **Precondiții:** TC-AUTO-04 rulat.
- **Pași:**
  1. În `verify-report.md` caută rândurile `static.route-guards.admin`, `static.route-guards.admin-unlock`, `static.route-guards.merchant`, `static.route-guards.cron`, `static.route-guards.cron-auth`, `static.route-guards.v1`, `static.route-guards.public`.
- **Rezultat așteptat:** Toate PASS. `static.route-guards.public` confirmă că orice rută publică nouă este pe lista revizuită `PUBLIC_ROUTES` din `scripts/verify/lib/route-guards.ts` și are limită de rată dacă modifică ceva.
- **Unde verific:** `verify-report.md`, secțiunea `## All checks`.
- **Automatizat de:** `tests/route-guards.test.ts` + verificările de mai sus. Notă: auditul citește textul sursă; o verificare făcută într-un helper din alt fișier apare ca lipsă.

#### TC-AUTO-06 — Acoperirea celor 22 de perechi rețea/monedă (P1)
- **Scop:** Lista oficială de 22 de perechi este identică peste tot: cod, checkout universal, schema API, paginile `/networks` și `/accept`, pluginuri.
- **Precondiții:** TC-AUTO-04 rulat.
- **Pași:**
  1. În raport verifică `static.coverage.rails`, `static.coverage.assets`, `static.coverage.customer-rails`, `static.coverage.request-schema`, `static.coverage.network-pages`, `static.coverage.accept-pages`, `static.coverage.check-plugins-rails`, `static.coverage.plugin-meta`, `static.coverage.plugin-rails`, `static.coverage.woocommerce-module`, `static.coverage.plugin-manifest`, `static.coverage.integration-downloads`.
- **Rezultat așteptat:** Toate PASS; detaliul pentru `static.coverage.rails` menționează 22 de perechi, fără Base Sepolia.
- **Unde verific:** `verify-report.md`.
- **Automatizat de:** Verificările de mai sus.

#### TC-AUTO-07 — Pachetele de pluginuri sunt la zi (P1)
- **Scop:** Fișierele zip din `public/downloads`, manifestul și modulul WooCommerce generat corespund exact surselor din `plugins/*`.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Rulează `npm run build:plugins -- --check`.
- **Rezultat așteptat:** `build-plugins: 6 plugin(s) up to date` și exit code 0. Dacă apare `stale: ...` urmat de `Run \`npm run build:plugins\` and commit the result.`, rulează `npm run build:plugins` și refă testul.
- **Unde verific:** Terminalul.
- **Automatizat de:** `static.plugins.build-check`, `tests/plugins.test.ts`.

#### TC-AUTO-08 — Testele contractului (Hardhat) (P2)
- **Scop:** Testele contractului PayvifyRouter trec pe rețeaua în memorie a Hardhat. (Contractul nu este auditat; testele nu înlocuiesc un audit.)
- **Precondiții:** Niciuna (variabila `FORK_URL` este golită automat pentru rulare).
- **Pași:**
  1. Rulează `npm run verify -- --contracts`.
- **Rezultat așteptat:** `static.contracts` PASS.
- **Unde verific:** `verify-report.md`.
- **Automatizat de:** `static.contracts` (`hardhat test`).

#### TC-AUTO-09 — Suita externă (rețele, tokenuri, prețuri) (P1)
- **Scop:** Endpoint-urile publice RPC, contractele de tokenuri și sursele de preț pe care se bazează Payvify răspund corect.
- **Precondiții:** Acces la internet. Fără bază de date, fără secrete.
- **Pași:**
  1. Rulează `npm run verify -- --external` (limită 6 minute).
- **Rezultat așteptat:** PASS pentru `external.checkout-rpc.base|polygon|arbitrum|bsc`, `external.tokens.<rețea>`, `external.tokens.solana`, `external.tron.usdt`, `external.server-rpc.<rețea>` (toate 9 rețelele), `external.price.<BTC|SOL|ETH|POL|BNB|LTC|DOGE|TRX>` (surse în acord sub 5%), `external.price.EUR` (sub 2%), `external.fiat-display-rates`.
- **Unde verific:** `verify-report.md`.
- **Automatizat de:** Verificările de mai sus.

#### TC-AUTO-10 — Sonda de siguranță a bazei de date (P1)
- **Scop:** Înainte de suita DB, dovedești că mecanismul de siguranță (copii TEMP, tranzacție read-only, ROLLBACK) funcționează pe baza live, fără cod de plată și fără rețea.
- **Precondiții:** Nicio migrare în curs. Fereastră liniștită.
- **Pași:**
  1. PowerShell: `$env:PAYVIFY_VERIFY_ALLOW_PROD = "1"`; Bash: `export PAYVIFY_VERIFY_ALLOW_PROD=1`.
  2. Rulează `npx tsx scripts/verify/probe-db.ts`.
- **Rezultat așteptat:** Sonda raportează tabele umbrite, scrierea de probă refuzată cu SQLSTATE 25006, ROLLBACK și nicio linie rămasă. Fără variabila de mai sus, scriptul refuză să pornească.
- **Unde verific:** Terminalul.
- **Automatizat de:** `scripts/verify/tests/db-safety.test.ts`.

#### TC-AUTO-11 — Suita de bază de date (P1)
- **Scop:** Codul real al aplicației creează, decontează și notifică corect pe toate cele 22 de perechi, în copii temporare ale tabelelor, cu ROLLBACK la final.
- **Precondiții:** TC-AUTO-10 PASS.
- **Pași:**
  1. Cu `PAYVIFY_VERIFY_ALLOW_PROD=1` setat, rulează `npm run verify -- --db` (limită 9 minute).
- **Rezultat așteptat:** PASS pentru `db.harness`, `db.config`, `db.fixtures`, `db.rail.<rețea>.<monedă>` (22; o pereche EVM poate fi SKIP dacă niciun RPC public nu răspunde, iar o monedă cu preț poate fi SKIP fără preț), `db.customer-choice`, `db.customer-choice.api`, `db.settle.direct`, `db.settle.router`, `db.settle.once`, `db.webhook.delivery`, `db.webhook.retry`, `db.webhook.fee-settlement`, `db.fee-balance.limit`, `db.rails.coin-paused`, `db.rails.limits`, `db.idempotent.create`, `db.idempotent.api`, `db.api.auth`, `db.api.validation`, `db.api.rate-limit`, `db.cleanup`, `db.network`.
- **Unde verific:** `verify-report.md`; `db.config` listează taxa live, rețelele, monedele pe pauză, limitele și starea de mentenanță.
- **Automatizat de:** Suita `--db`.

#### TC-AUTO-12 — Suita HTTP pe site-ul live (P1)
- **Scop:** Site-ul răspunde, SEO este corect, antetele de securitate sunt prezente, rutele protejate refuză cererile anonime, descărcările de pluginuri au dimensiunea și SHA-256 din manifest.
- **Precondiții:** Deploy-ul de verificat este live. Suita scrie câteva rânduri de rate-limit și security-log pe site (o cerere per handler), deci nu o rula în buclă.
- **Pași:**
  1. Rulează `npm run verify -- --http --base https://payvify.io` (pentru un preview: `--base https://<preview>.vercel.app`).
  2. Opțional: `--max-pages 50` pentru o rulare rapidă.
- **Rezultat așteptat:** PASS pentru `http.reachable`, `http.robots`, `http.llms`, `http.llms-full`, `http.sitemap`, `http.pages.status`, `http.pages.title`, `http.pages.description`, `http.pages.h1`, `http.pages.canonical`, `http.pages.json-ld`, `http.pages.og-image`, `http.pages.hreflang`, `http.pages.headings`, `http.pages.images-alt`, `http.pages.email-rewrite`, `http.pages.settings-tokens`, `http.pages.duplicates`, `http.links`, `http.security-headers`, `http.api.unauthenticated`, `http.health`, `http.plugin-downloads`, `http.woocommerce-plugin-route`. (Verificările de pagină se adaugă pe măsură ce suita crește; orice id nou din raport trebuie să fie PASS.)
- **Unde verific:** `verify-report.md`; pentru un FAIL pe pagini, detaliul listează URL-ul și problema.
- **Automatizat de:** Suita `--http`.

#### TC-AUTO-13 — Toate suitele și raportul JSON (P2)
- **Scop:** O rulare completă înainte de lansare, cu ieșire JSON pentru arhivare.
- **Precondiții:** TC-AUTO-10 PASS; `PAYVIFY_VERIFY_ALLOW_PROD=1` setat.
- **Pași:**
  1. Rulează `npm run verify -- --all --json verify-report.json --report verify-report.md`.
- **Rezultat așteptat:** Rezultat global PASS; `verify-report.json` conține `result` și `runs` cu fiecare verificare. Exit code 1 dacă orice verificare pică sau o suită nu se termină curat (de ex. „FAIL (time limit)” sau „FAIL (crashed)”).
- **Unde verific:** Cele două fișiere.
- **Automatizat de:** Runner-ul `scripts/verify/run.ts`.

#### TC-AUTO-14 — Raportul nu scurge secrete (P1)
- **Scop:** Nici raportul Markdown, nici cel JSON nu conțin chei, secrete, PIN, URL-uri de RPC cu chei sau text criptat.
- **Precondiții:** TC-AUTO-13 rulat.
- **Pași:**
  1. Caută în `verify-report.md` și `verify-report.json` după `pvf_live_`, `whsec_`, `pvf_user_`, `postgres://`, `eyJ` (început de JWT), `ADMIN_MASTER_PIN=`.
- **Rezultat așteptat:** Niciun rezultat cu valoare reală. Un URL de RPC apare doar ca nume de host.
- **Unde verific:** Căutare în editor sau `Select-String`.
- **Automatizat de:** Redactarea din `scripts/verify/lib/sanitize.ts`, testată de `scripts/verify/tests/audits.test.ts`.

#### TC-AUTO-15 — Verificările statice ale pluginurilor (Docker) (P1)
- **Scop:** Fiecare fișier PHP al celor 6 pluginuri trece `php -l` pe PHP 8.3 și pe versiunea minimă a pluginului, are garda de acces direct, oferă toate cele 22 de perechi, fără emoji și fără mențiuni de testnet.
- **Precondiții:** Docker Desktop pornit.
- **Pași:**
  1. Rulează `npm run check:plugins` (sau `node scripts/check-plugins.mjs woocommerce` pentru unul singur).
- **Rezultat așteptat:** Pentru fiecare plugin linii `ok   <slug>: php -l (...) on <n> file(s)` și `ok   <slug>: all 22 network/coin pairs offered`; ultima linie `check-plugins: all checks passed`.
- **Unde verific:** Terminalul.
- **Automatizat de:** `static.plugins.static-checks`, `static.plugins.php-lint`.

#### TC-AUTO-16 — Verificările statice ale pluginurilor fără Docker (P3)
- **Scop:** Pe o mașină fără Docker, restul verificărilor (perechi, gărzi, emoji, testnet) rulează în continuare.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Bash: `PAYVIFY_SKIP_DOCKER=1 npm run check:plugins`; PowerShell: `$env:PAYVIFY_SKIP_DOCKER="1"; npm run check:plugins`.
- **Rezultat așteptat:** Linii `skip <slug>: php -l (PAYVIFY_SKIP_DOCKER=1)`, restul `ok`, final `check-plugins: all checks passed`.
- **Unde verific:** Terminalul.
- **Automatizat de:** `static.plugins.static-checks`.

#### TC-AUTO-17 — Harness unitar WordPress (WooCommerce + EDD) (P1)
- **Scop:** Regulile pluginurilor WooCommerce și Easy Digital Downloads (semnătură, timestamp, sumă, plătit o singură dată, reutilizare, polling, setări) trec pe PHP 8.3 și 7.4.
- **Precondiții:** Docker pornit.
- **Pași:**
  1. `node scripts/plugin-tests/wordpress/run-unit.mjs` (sau `... run-unit.mjs wc` doar pentru WooCommerce).
- **Rezultat așteptat:** WooCommerce 33/33 și EDD 15/15 pe ambele versiuni PHP.
- **Unde verific:** Terminalul.
- **Automatizat de:** Scriptul însuși.

#### TC-AUTO-18 — WordPress real în Docker (WooCommerce + EDD) (P1)
- **Scop:** Pluginurile instalate din zip-urile publicate funcționează într-un WordPress real, cu API-ul simulat.
- **Precondiții:** Docker pornit; `npm run build:plugins` rulat.
- **Pași:**
  1. `node scripts/plugin-tests/wordpress/e2e.mjs --zips` (aproximativ 5 minute; `--keep` lasă site-ul pornit pe http://localhost:8081).
- **Rezultat așteptat:** 68 de verificări trecute, 0 picate (checkout clasic și blocks, plătit o dată, webhook duplicat fără efect, webhook-uri falsificate 401/400, reutilizare, expirare, polling cu webhook reținut, pagina de întoarcere, EUR, GBP ascuns, ecranele de admin fără secrete, Test connection).
- **Unde verific:** Terminalul; logul mock-ului `payvify-wp-e2e-mock.log` în folderul temp al sistemului.
- **Automatizat de:** Scriptul însuși.

#### TC-AUTO-19 — PrestaShop: harness și end-to-end (P1)
- **Scop:** Modulul PrestaShop trece testele unitare pe PHP 8.3 și 7.2 și scenariul real pe PrestaShop 8.2.
- **Precondiții:** Docker pornit.
- **Pași:**
  1. `node scripts/plugin-tests/prestashop/unit/run-unit.mjs`.
  2. O singură dată: `node scripts/plugin-tests/prestashop/e2e/run-e2e.mjs --up` (circa 5 minute). Dacă imaginea `mariadb:11` e coruptă: `PV_PS_DB_IMAGE=mariadb:11-ubi9`.
  3. `node scripts/plugin-tests/prestashop/e2e/run-e2e.mjs --reinstall --zip public/downloads/payvify-prestashop.zip`.
  4. La final `... run-e2e.mjs --down`.
- **Rezultat așteptat:** Unit 50/50 pe ambele versiuni PHP; e2e 77/77 cu `--reinstall` (72 fără).
- **Unde verific:** Terminalul.
- **Automatizat de:** Scripturile de mai sus.

#### TC-AUTO-20 — OpenCart: harness și end-to-end pe două versiuni (P1)
- **Scop:** Extensia OpenCart trece testele unitare și scenariul real pe OpenCart 4.0.2.3 și 4.1.0.4.
- **Precondiții:** Docker pornit.
- **Pași:**
  1. `node scripts/plugin-tests/opencart/run-unit.mjs`.
  2. `node scripts/plugin-tests/opencart/e2e/run.mjs --version 4.0.2.3 --zip public/downloads/payvify.ocmod.zip`.
  3. `node scripts/plugin-tests/opencart/e2e/run.mjs --version 4.1.0.4 --zip public/downloads/payvify.ocmod.zip`.
- **Rezultat așteptat:** Unit 40/40 pe PHP 8.3 și 8.0; e2e 51/51 pe fiecare versiune.
- **Unde verific:** Terminalul.
- **Automatizat de:** Scripturile de mai sus.

#### TC-AUTO-21 — Magento 2: teste unitare și scenariu cu API simulat (P1)
- **Scop:** Modulul Magento trece testele unitare pe PHP 8.1/8.3 (și 8.4 Alpine) și scenariul cu mock.
- **Precondiții:** Docker pornit.
- **Pași:**
  1. `node scripts/plugin-tests/magento/run.mjs`.
  2. `node scripts/plugin-tests/magento/run.mjs --e2e`.
  3. Opțional `node scripts/plugin-tests/magento/run.mjs --php 8.4-alpine`.
- **Rezultat așteptat:** Toate testele unitare trec (62 de teste); e2e 8 teste / 63 de aserțiuni trecute. Atenție: modulul nu a rulat încă pe un Magento real; TC-MG-* manuale rămân obligatorii.
- **Unde verific:** Terminalul.
- **Automatizat de:** Scriptul de mai sus.

#### TC-AUTO-22 — WHMCS: harness și end-to-end cu WHMCS simulat (P1)
- **Scop:** Modulul WHMCS trece testele unitare pe PHP 8.3 și 7.4 și scenariul cu mock și un root WHMCS fals.
- **Precondiții:** Docker pornit.
- **Pași:**
  1. `node scripts/plugin-tests/whmcs/run-unit.mjs`.
  2. `node scripts/plugin-tests/whmcs/e2e/run-e2e.mjs`.
- **Rezultat așteptat:** Unit 57/57 pe ambele versiuni; e2e 33/33. Lipsa unei licențe WHMCS înseamnă că TC-WHMCS-* manuale rămân obligatorii.
- **Unde verific:** Terminalul.
- **Automatizat de:** Scripturile de mai sus.

#### TC-AUTO-23 — Configurația rețelelor față de rețelele reale (P2)
- **Scop:** Ce presupune aplicația despre fiecare rețea (chain id, endpoint-uri publice date browserului, CORS) corespunde realității.
- **Precondiții:** Acces la internet. Scriptul este read-only.
- **Pași:**
  1. Rulează `npm run check:chains`.
- **Rezultat așteptat:** Doar linii `   ok ...`; nicio linie `   FAIL`.
- **Unde verific:** Terminalul.
- **Automatizat de:** `external.checkout-rpc.*` (parțial).

#### TC-AUTO-24 — SQL-ul static față de schema live (P2)
- **Scop:** Fiecare instrucțiune SQL statică din `src/` se poate pregăti (PREPARE) pe schema reală.
- **Precondiții:** Atenție: scriptul se conectează la baza din `.env.local` (live). Rulează-l doar conștient; el doar pregătește instrucțiunile în tranzacții anulate, nu le execută.
- **Pași:**
  1. Rulează `npm run check:sql`.
- **Rezultat așteptat:** Linia `files scanned: <n> | statements checked: <n> | valid: <n> | ...` urmată de `problems: 0`. Exemplele SQL pentru alte baze de date (de ex. MySQL din pluginul WooCommerce generat) apar la „examples for other databases, not checked”.
- **Unde verific:** Terminalul.
- **Automatizat de:** Scriptul însuși.

#### TC-AUTO-25 — Scripturile end-to-end `npm run e2e:*` (opțional) (P3)
- **Scop:** Scenariile vechi end-to-end rulează în copii temporare ale tabelelor, nu pot face commit și se termină cu ROLLBACK.
- **Precondiții:** Atenție: lucrează pe baza live (copii TEMP + ROLLBACK). Scripturile cu fork (`e2e:evm`, `e2e:flow`, `e2e:eurc`, `e2e:native`) cer `FORK_URL` și `npm run e2e:fork` pornit separat.
- **Pași:**
  1. Fără fork: `npm run e2e:guards`, `e2e:alt`, `e2e:analytics`, `e2e:calendar`, `e2e:seo`, `e2e:telegram`, `e2e:universal`, `e2e:welcome`, `e2e:whitelabel`, `e2e:solana`.
  2. Cu fork: pornește `npm run e2e:fork` într-un terminal, apoi `npm run e2e:evm`, `e2e:flow`, `e2e:eurc`, `e2e:native`.
- **Rezultat așteptat:** Fiecare script se termină fără eroare și raportează ROLLBACK; numerele de rânduri rămase după rulare sunt zero.
- **Unde verific:** Terminalul.
- **Automatizat de:** Scripturile înseși. Suita `--db` (TC-AUTO-11) le înlocuiește în mare parte; preferă-o pe ea.

---

## 2. Site public

Testele din această secțiune nu costă nimic. Rulează-le pe desktop (1280 px și 1440 px), pe o fereastră de 768 px și pe telefon (360 px). Rulează-le de două ori: delogat și logat ca `qa_merchant_a`.

#### TC-PUB-01 — Pagina principală: hero și butoane (P1)
- **Scop:** Pagina `/` se încarcă repede și spune corect ce face Payvify, cu taxa reală din setări.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Deschide `https://payvify.io/`.
  2. Citește titlul principal (h1), sub-titlul și cele trei fapte de sub butoane.
  3. Apasă „Create Merchant Account”, apoi revino și apasă „Explore REST API & Webhooks”.
  4. Apasă pe fiecare pastilă de rețea din lista „Supported networks” (Base, Polygon, Arbitrum, BNB Chain, Solana, Bitcoin, Litecoin, Dogecoin, TRON).
- **Rezultat așteptat:** Un singur h1. Faptele arată „<taxa>% per payment, no monthly fee” cu taxa din setări (0.50% implicit), „Sign up without documents”, „Paid straight to your wallet”. Butoanele duc la `/register` și `/docs`. Fiecare pastilă duce la `/networks/<slug>` corect (BNB Chain la `/networks/bnb-chain`). Chitanța de decontare din dreapta folosește aceeași taxă.
- **Unde verific:** Browser; DevTools > Network (fără erori 4xx/5xx), Console (fără erori).
- **Automatizat de:** `http.pages.*` (titlu, descriere, h1, canonical), `tests/seo.test.ts`.

#### TC-PUB-02 — Pagina principală: secțiunile de conținut (P2)
- **Scop:** Toate blocurile paginii principale apar, sunt corecte și duc unde trebuie.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Derulează `/` până jos.
  2. Verifică pe rând secțiunile „How a payment reaches your wallet”, „Where the money goes”, grila „Sovereign Settlement Engineered Without Custodial Bottlenecks”, „Nine networks, eleven ways to pay”, comparația cu procesatorii, calculatorul „Interactive 0.5% Fee & Cross-Border Savings Comparator”, „One request to charge, one check to trust it”, „Security that doesn't ask you to trust us with funds”, „Guides and research from the team”, întrebările frecvente și „Take your first crypto payment today”.
  3. În calculator mută cursorul de volum și scrie o valoare în câmpul „Enter exact monthly USD volume”.
  4. În „Nine networks, eleven ways to pay” apasă pe câteva celule (monede și rețele).
- **Rezultat așteptat:** Matricea arată exact 9 rețele și 11 monede (22 de perechi; titlurile le numără doar pe cele pornite, deci 9 și 11 când totul e pornit), linkurile duc la `/accept/<monedă>` și `/networks/<rețea>`. Calculatorul se actualizează la fiecare schimbare. Nicio mențiune de testnet, sandbox sau „audited”. ID-urile de factură din exemple au formatul `inv_` + 20 de caractere hex.
- **Unde verific:** Browser.
- **Automatizat de:** `tests/commercial-pages.test.ts`, `static.coverage.network-pages`, `static.coverage.accept-pages` (parțial).

#### TC-PUB-03 — Antetul: navigare desktop și meniu mobil (P2)
- **Scop:** Antetul arată toate linkurile principale fără să se rupă pe două rânduri, în toate limbile.
- **Precondiții:** Niciuna.
- **Pași:**
  1. La 1280 px, citește bara: „Integrations”, „Guides”, „No-KYC & AML”, „API Docs”, „Research Blog”, „Security”, apoi „Sign In” și „Start Accepting Crypto” (delogat) sau „Dashboard” / „Super Admin” și butonul „Sign Out” (logat).
  2. Deschide `/integrations/shopify` și `/docs/woocommerce`: „Integrations” trebuie să fie marcat ca activ.
  3. Sub 1280 px folosește butonul de meniu; verifică că „Contact” este în meniu.
  4. Apasă Escape cu un submeniu deschis.
- **Rezultat așteptat:** Nicio depășire orizontală la 1280 px în cele 5 limbi. „Contact” nu este în bara desktop, dar este în meniu și în subsol. Escape închide submeniul.
- **Unde verific:** Browser, DevTools (lățime fixă).
- **Automatizat de:** Manual.

#### TC-PUB-04 — Subsolul (P3)
- **Scop:** Coloanele subsolului au linkuri valide, inclusiv coloana nouă de integrări.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Derulează la subsolul oricărei pagini publice.
  2. Apasă fiecare link, inclusiv „Integrations and plugins” și cele șase pagini de plugin de sub el, „REST API Reference v1”, „Cookie Settings”.
- **Rezultat așteptat:** Fiecare link răspunde 200. Butonul „Cookie Settings” deschide fereastra de preferințe. Textul de responsabilitate spune că Payvify nu deține și nu transmite fondurile.
- **Unde verific:** Browser.
- **Automatizat de:** `http.links`.

#### TC-PUB-05 — Schimbarea limbii (P2)
- **Scop:** Selectorul de limbă schimbă textele în EN, RU, ES, FR, DE și ține minte alegerea.
- **Precondiții:** Niciuna.
- **Pași:**
  1. În selectorul de limbă alege pe rând „RU — Русский”, „ES — Español”, „FR — Français”, „DE — Deutsch”, „EN — English”.
  2. Reîncarcă pagina după fiecare alegere.
- **Rezultat așteptat:** Textele din dicționar (navigare, hero, checkout, dashboard) se schimbă; cookie-ul `NEXT_LOCALE` primește codul limbii (valabil un an). URL-ul nu se schimbă. Paginile tehnice (de ex. `/docs`) pot rămâne în engleză.
- **Unde verific:** Browser; DevTools > Application > Cookies.
- **Automatizat de:** Manual.

#### TC-PUB-06 — Paginile de rețea `/networks/*` (P2)
- **Scop:** Fiecare din cele 9 rețele are o pagină corectă, cu monedele acceptate și diagrama de decontare.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Deschide `/networks/base`, `/networks/polygon`, `/networks/arbitrum`, `/networks/bnb-chain`, `/networks/solana`, `/networks/bitcoin`, `/networks/tron`, `/networks/litecoin`, `/networks/dogecoin`.
  2. Pe fiecare compară lista de monede cu tabelul din [Anexa C](#anexa-c-fișă-rapidă-api).
- **Rezultat așteptat:** Base: USDC, USDT, EURC, ETH. Polygon: USDC, USDT, POL. Arbitrum: USDC, USDT, ETH. BNB Chain: USDC, USDT, BNB. Solana: USDC, USDT, EURC, SOL. Bitcoin: BTC. Litecoin: LTC. Dogecoin: DOGE. TRON: USDT, TRX. Modul de taxare corespunde (router pe USDC/USDT EVM, împărțire în aceeași tranzacție pe Solana, sold de taxe pe BTC, LTC, DOGE, TRON și pe monedele native). Testarea se descrie ca plată reală de 1 USD, nu testnet.
- **Unde verific:** Browser.
- **Automatizat de:** `static.coverage.network-pages`, `tests/commercial-pages.test.ts`, `http.pages.*`.

#### TC-PUB-07 — Paginile de monedă `/accept/*` (P2)
- **Scop:** Fiecare din cele 11 monede are o pagină care listează exact rețelele pe care este acceptată.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Deschide `/accept/usdc`, `/accept/usdt`, `/accept/eurc`, `/accept/sol`, `/accept/btc`, `/accept/eth`, `/accept/pol`, `/accept/bnb`, `/accept/trx`, `/accept/ltc`, `/accept/doge`.
- **Rezultat așteptat:** USDC și USDT: Base, Polygon, Arbitrum, BNB Smart Chain, Solana (USDT și pe TRON). EURC: Base și Solana. ETH: Base și Arbitrum One. POL: Polygon. BNB: BNB Smart Chain. Paginile ETH, POL, BNB spun că taxa merge pe soldul de taxe și că plata se potrivește după hash-ul tranzacției. `/accept/eth` este o pagină proprie, nu o redirecționare.
- **Unde verific:** Browser.
- **Automatizat de:** `static.coverage.accept-pages`, `tests/commercial-pages.test.ts`.

#### TC-PUB-08 — Paginile de soluții și comparații (P3)
- **Scop:** Paginile `/solutions/*` și `/compare/*` se încarcă și nu fac afirmații false.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Deschide `/solutions/freelancers`, `/solutions/saas`, `/solutions/woocommerce`, `/solutions/digital-products`, `/solutions/agencies`, `/solutions/creators`.
  2. Deschide `/compare/non-custodial-vs-custodial`, `/compare/crypto-vs-cards-and-wires`, `/compare/payvify-vs-traditional-gateways`.
- **Rezultat așteptat:** 200 pe toate. Pagina WooCommerce menționează webhook-ul `?wc-api=wc_payvify_gateway`, magazine în USD sau EUR și toate cele 22 de perechi (când toate sunt pornite). Nicio mențiune de testnet sau „audited”.
- **Unde verific:** Browser.
- **Automatizat de:** `tests/commercial-pages.test.ts`, `http.pages.*`.

#### TC-PUB-09 — Hub-ul de integrări `/integrations` (P2)
- **Scop:** Hub-ul arată cele trei moduri de integrare și grupurile de platforme.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Deschide `/integrations`.
  2. Verifică titlul „Add crypto payments to any website” și secțiunile „Three ways to accept Payvify”, „Compare the three ways”, grupurile „E-commerce plugins”, „Billing”, „Website builders and no-code”, „Developers”, apoi „Which one should I use?” și „Create your account, then pick a guide”.
  3. Apasă fiecare card de platformă.
- **Rezultat așteptat:** 20 de carduri (WooCommerce, Easy Digital Downloads, PrestaShop, OpenCart, Magento, WHMCS, Shopify, Wix, Squarespace, Webflow, WordPress, HTML website, Payment links, Node.js, Next.js, PHP, Laravel, Python, Ruby on Rails, Go). WooCommerce duce la `/docs/woocommerce`, restul la `/integrations/<slug>`.
- **Unde verific:** Browser.
- **Automatizat de:** `tests/integrations-pages.test.ts`.

#### TC-PUB-10 — Paginile de platformă și redirecționarea WooCommerce (P2)
- **Scop:** Fiecare ghid de platformă are pașii, verificările după fiecare pas, depanarea și întrebările frecvente; adresa veche WooCommerce redirecționează.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Deschide fiecare din cele 19 pagini `/integrations/<slug>` și `/docs/woocommerce`.
  2. Deschide `https://payvify.io/integrations/woocommerce`.
  3. Pe `/integrations/shopify` citește limitările.
- **Rezultat așteptat:** Fiecare pagină are pași numerotați, fiecare cu o propoziție „You should see ...”, tabel de depanare, FAQ, limitări și linkuri către pagini existente. `/integrations/woocommerce` răspunde cu redirecționare permanentă (308) spre `/docs/woocommerce`. Pagina Shopify spune clar că comenzile nu se actualizează automat (metodă manuală „Crypto (Payvify)” plus un payment link blocat pe comandă). Paginile Wix/Squarespace/Webflow/WordPress/HTML folosesc „Copy button code” din Dashboard > Payment links.
- **Unde verific:** Browser; DevTools > Network pentru 308.
- **Automatizat de:** `tests/integrations-pages.test.ts`, `http.links`.

#### TC-PUB-11 — Caseta de descărcare a unui plugin (P1)
- **Scop:** Pe paginile de plugin, caseta de descărcare arată versiunea, mărimea, SHA-256, cerințele, versiunile testate, changelog-ul și lista de fișiere, iar fișierul descărcat corespunde.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Pe `/docs/woocommerce`, `/integrations/easy-digital-downloads`, `/integrations/prestashop`, `/integrations/opencart`, `/integrations/magento`, `/integrations/whmcs` apasă „Download <fișier>”.
  2. Apasă „Copy SHA-256” și calculează hash-ul local: PowerShell `Get-FileHash .\payvify-woocommerce.zip -Algorithm SHA256`, macOS/Linux `shasum -a 256 payvify-woocommerce.zip`.
- **Rezultat așteptat:** Fișierele: `payvify-woocommerce.zip` (2.0.0), `payvify-easy-digital-downloads.zip`, `payvify-prestashop.zip`, `payvify.ocmod.zip`, `payvify-magento2.zip`, `payvify-whmcs.zip` (toate 1.0.0). Hash-ul calculat este identic cu cel afișat (comparat fără diferență de majuscule). Secțiunea „Files in the package (<n>)” listează fișierele din zip.
- **Unde verific:** Browser și terminal.
- **Automatizat de:** `http.plugin-downloads`, `static.coverage.plugin-manifest`, `static.coverage.integration-downloads`.

#### TC-PUB-12 — Referința API `/docs`: structură (P1)
- **Scop:** Referința API are toate secțiunile și cuprinsul funcționează.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Deschide `/docs`.
  2. Folosește cuprinsul: „Authentication”, „Create an invoice”, „Networks and coins”, „Customer-choice checkout”, „Responses”, „Repeating a request”, „Read an invoice”, „Statuses”, „Webhooks”, „Verify a webhook”, „Errors”, „Rate limits”, „Testing”, „Other endpoints”, „Integrations”.
- **Rezultat așteptat:** Fiecare link sare la secțiunea lui. Exemplele de cod (curl, Node.js Express, PHP, Python Flask) au butoane de copiere care funcționează.
- **Unde verific:** Browser.
- **Automatizat de:** `tests/commercial-pages.test.ts`.

#### TC-PUB-13 — Referința API `/docs`: corectitudinea datelor (P1)
- **Scop:** Ce scrie în `/docs` corespunde comportamentului real (verificat de testul care compară datele cu codul).
- **Precondiții:** Niciuna.
- **Pași:**
  1. În „Networks and coins” numără rândurile tabelului.
  2. În „Webhooks” citește numărul de încercări și intervalele.
  3. În „Repeating a request” citește regula de idempotență.
  4. În „Testing” citește cum se testează.
- **Rezultat așteptat:**
  - Tabelul are 22 de rânduri cu standardul tokenului, modul de taxare și confirmările implicite.
  - Webhooks: maximum 5 încercări în total, așteptări de aproximativ 2, 10, 30 și 120 de minute, reîncercări rulate la fiecare 15 minute, răspuns 2xx în 8 secunde, redirecționările nu sunt urmate.
  - Idempotență: aceeași factură deschisă este returnată cu HTTP 200 doar când întreaga cerere este identică (același `order_id`, `amount`, `amount_currency`, `network`/`currency`, `callback_url`, `success_url`, `description` și `metadata`); orice diferență creează o factură nouă cu 201.
  - Testing: „payvify.io has no testnet”, factură de 1 USD plătită în USDC pe Base sau Solana, „Send test webhook” din Dashboard > Developers.
- **Unde verific:** Browser.
- **Automatizat de:** `tests/commercial-pages.test.ts` (compară `src/lib/commercial/api-reference.ts` cu schema, constructorul de webhook, maparea erorilor și programul de reîncercare).

#### TC-PUB-14 — Pagina WooCommerce și fișierul PHP (P2)
- **Scop:** `/docs/woocommerce` oferă zip-ul, fișierul PHP unic și sursa, iar ruta API servește exact același PHP.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Deschide `/docs/woocommerce`.
  2. Descarcă zip-ul și fișierul PHP.
  3. Deschide `/api/docs/woocommerce-plugin`.
- **Rezultat așteptat:** Ruta API servește `payvify-woocommerce.php` versiunea 2.0.0, identic cu fișierul din zip.
- **Unde verific:** Browser; compară fișierele (de ex. `Get-FileHash`).
- **Automatizat de:** `http.woocommerce-plugin-route`, `static.coverage.woocommerce-module`.

#### TC-PUB-15 — Ghiduri `/guides` (P3)
- **Scop:** Hub-ul de ghiduri și paginile de ghid se încarcă, căutarea și filtrele merg, numărătorile sunt reale.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Deschide `/guides`. Caută „WooCommerce”. Folosește filtrele de nivel și de traseu („Show All Learning Tracks”).
  2. Deschide un ghid și folosește „Previous Guide” / „Next Guide”.
- **Rezultat așteptat:** Numărul de ghiduri și de trasee vine din ghidurile publicate (nu un „20” fix). Căutarea filtrează. Ghidul WooCommerce descrie pluginul 2.0 (zip, euro, alegerea monedei de către client), nu un singur fișier PHP și nu testnet.
- **Unde verific:** Browser.
- **Automatizat de:** `tests/content-corrections.test.ts`, `e2e:seo` (parțial).

#### TC-PUB-16 — Blog `/blog` (P3)
- **Scop:** Lista de articole, căutarea, categoriile, paginarea și articolele funcționează; articolele programate apar doar după ora publicării.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Deschide `/blog`. Caută un termen. Schimbă categoria. Folosește „Previous” / „Next”.
  2. Deschide un articol.
- **Rezultat așteptat:** 200 pe toate; un articol programat în viitor nu apare în listă, în sitemap sau la adresa lui directă.
- **Unde verific:** Browser.
- **Automatizat de:** `e2e:calendar`, `http.pages.status`.

#### TC-PUB-17 — Glosarul `/glossary` (P3)
- **Scop:** Căutarea și filtrele de dificultate funcționează.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Deschide `/glossary`. Scrie „HMAC” în căutare. Apasă pe rând „All Terms”, „Beginner”, „Intermediate”, „Expert”. Folosește „A-Z Index”.
- **Rezultat așteptat:** Rezultatele se filtrează; fără rezultate apare „No glossary definitions matched your search or difficulty filter.”
- **Unde verific:** Browser.
- **Automatizat de:** Manual.

#### TC-PUB-18 — Paginile de încredere (P2)
- **Scop:** `/security`, `/no-kyc-compliance`, `/about`, `/editorial-policy` se încarcă și sunt corecte.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Deschide fiecare pagină și citește afirmațiile despre custodie, contract și screening AML.
- **Rezultat așteptat:** 200. Contractul router nu este descris ca auditat. Payvify nu deține fondurile.
- **Unde verific:** Browser.
- **Automatizat de:** `http.pages.*`.

#### TC-PUB-19 — Pagina de stare `/status` (P2)
- **Scop:** Pagina de stare arată sănătatea furnizorilor RPC și mentenanța.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Deschide `/status`.
  2. Citește banner-ul și tabelul (coloanele „Pool Health”, „Avg Latency”, „Latest Tip”).
- **Rezultat așteptat:** Banner-ul arată „All Non-Custodial Multi-Chain Routing Systems Operational” când totul e sănătos, „Partial Provider Pool Degradation — Automatic Failover Active” când un pool e degradat și „Scheduled Maintenance Mode Active” în mentenanță (vezi TC-OPS-09).
- **Unde verific:** Browser.
- **Automatizat de:** Manual.

#### TC-PUB-20 — Formularul de contact `/contact` (P2)
- **Scop:** Mesajele ajung în Inbox-ul de admin; validarea și limita de rată funcționează.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Deschide `/contact`. Trimite formularul gol.
  2. Completează „Your Name or Organization”, „Reply Email Address”, alege „Department / Category”, „Subject”, „Message Details” și apasă „Submit Inquiry”.
  3. Trimite încă 5 mesaje în 15 minute de pe aceeași rețea.
- **Rezultat așteptat:** Pas 1: mesajele de eroare („Please enter your name (at least 2 characters).” etc.). Pas 2: „Inquiry Logged Successfully” și butonul „Send Another Inquiry”; mesajul apare în Admin > Inbox (TC-ADM-33). Pas 3: al 6-lea mesaj este refuzat (5 per 15 minute).
- **Unde verific:** Browser; Admin > Inbox.
- **Automatizat de:** Manual.

#### TC-PUB-21 — Programul de afiliere `/affiliates` și captura `?ref=` (P3)
- **Scop:** Pagina publică explică programul (cota afiliaților din setări, implicit 20%) și un link cu `?ref=` este reținut la înregistrare.
- **Precondiții:** Codul de referință al lui `qa_merchant_a` (din Dashboard, modul „Affiliates (20%)”).
- **Pași:**
  1. Deschide `/affiliates`, folosește estimatorul.
  2. Într-o fereastră privată deschide `https://payvify.io/?ref=<COD>`, apoi `/register`.
- **Rezultat așteptat:** Cookie-ul `PAYVIFY_REF` este setat; contul nou înregistrat apare în „Referred Merchants” al lui `qa_merchant_a` (TC-DASH-31).
- **Unde verific:** DevTools > Cookies; dashboard-ul afiliatului.
- **Automatizat de:** Manual.

#### TC-PUB-22 — Paginile legale și cookie-urile (P2)
- **Scop:** `/terms`, `/privacy`, `/cookies` se încarcă; bannerul de cookie respectă alegerea.
- **Precondiții:** Fereastră privată (fără consimțământ salvat).
- **Pași:**
  1. Deschide `/`. În banner-ul „Privacy & Cookie Controls (Zero Tracking by Default)” apasă „Customize Preferences”.
  2. În „Granular Cookie & Storage Preferences” lasă doar „Strictly Necessary Cookies” și apasă „Save Selected Preferences”.
  3. Reîncarcă; apoi din subsol „Cookie Settings” alege „Accept All”.
- **Rezultat așteptat:** După pasul 2 banner-ul nu mai apare și sloturile publicitare care cer consimțământ nu se încarcă. Cookie-ul `payvify_cookie_consent` reține alegerea. Paginile legale răspund 200 cu versiunile setate în admin (TC-ADM-07).
- **Unde verific:** Browser; DevTools > Cookies și Network.
- **Automatizat de:** Manual.

#### TC-PUB-23 — Pagina 404 (P3)
- **Scop:** O adresă inexistentă răspunde 404 cu pagina proprie.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Deschide `/aceasta-pagina-nu-exista`, `/blog/slug-inexistent`, `/networks/ethereum`.
- **Rezultat așteptat:** Status HTTP 404 (nu 200), pagina Payvify de „not found”, cu linkuri spre pagina principală.
- **Unde verific:** DevTools > Network.
- **Automatizat de:** Manual.

#### TC-PUB-24 — Nicio mențiune de testnet pe site-ul public (P1)
- **Scop:** Nicio pagină publică nu promite testnet, sandbox sau „test tokens”.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Caută pe site (de ex. cu Google `site:payvify.io testnet` și citind paginile `/docs`, `/integrations/*`, `/networks/*`, `/accept/*`, ghidurile).
  2. Citește `https://payvify.io/llms.txt` și `/llms-full.txt` după „testnet” și „Sepolia”.
- **Rezultat așteptat:** Singurele mențiuni explică faptul că payvify.io NU are testnet și că o factură `base_sepolia` este refuzată.
- **Unde verific:** Browser.
- **Automatizat de:** `tests/content-corrections.test.ts`, `tests/commercial-pages.test.ts`, verificarea de cuvinte interzise din `check-plugins`.

#### TC-PUB-25 — Meta SEO pe fiecare pagină (P2)
- **Scop:** Titluri de cel mult 60 de caractere, descrieri de 70-160, canonical spre pagina însăși, un singur h1, niveluri de titlu fără salturi, imagini cu `alt`, imagine `og:image`, fără `noindex`, fără titluri sau descrieri duplicate.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Rulează TC-AUTO-12 sau verifică manual câteva pagini cu View Source.
- **Rezultat așteptat:** PASS pentru `http.pages.title`, `http.pages.description`, `http.pages.h1`, `http.pages.canonical`, `http.pages.headings`, `http.pages.images-alt`, `http.pages.og-image`, `http.pages.hreflang` (site într-o singură limbă în URL-uri, fără hreflang), `http.pages.duplicates`, `http.pages.email-rewrite` (fără adrese rescrise de Cloudflare). Notă: titlurile lungi din cod (de ex. cel al paginii `/status`) sunt scurtate automat pentru căutare; verifică pe pagina reală că rezultatul are sens și nu e tăiat în mijlocul unui cuvânt.
- **Unde verific:** `verify-report.md` sau View Source.
- **Automatizat de:** `http.pages.*`, `tests/seo.test.ts`.

#### TC-PUB-26 — Date structurate JSON-LD (P3)
- **Scop:** Fiecare bloc JSON-LD este valid; paginile de plugin au un `SoftwareApplication` gratuit cu `downloadUrl`.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Trece `/`, `/docs`, `/docs/woocommerce` și o pagină `/integrations/<plugin>` prin Rich Results Test (Google) sau Schema Markup Validator.
- **Rezultat așteptat:** Niciun bloc invalid; organizația și lista de funcții spun 9 rețele și 11 monede (numărul celor pornite; 9 și 11 când totul e pornit).
- **Unde verific:** Instrumentul de validare.
- **Automatizat de:** `http.pages.json-ld`.

#### TC-PUB-27 — `sitemap.xml` (P2)
- **Scop:** Harta site-ului conține toate paginile publice pe gazda proprie și nimic privat.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Deschide `https://payvify.io/sitemap.xml`.
- **Rezultat așteptat:** Conține `/`, `/guides`, `/docs`, `/no-kyc-compliance`, `/security`, `/affiliates`, `/glossary`, cele 11 pagini `/accept/*`, 9 `/networks/*`, 6 `/solutions/*`, 3 `/compare/*`, `/blog`, `/about`, `/editorial-policy`, `/contact`, `/register`, `/status`, `/privacy`, `/terms`, `/cookies`, `/integrations` și paginile de integrare (inclusiv `/docs/woocommerce`), ghidurile și articolele publicate. Nu conține `/admin`, `/dashboard`, `/pay/` sau `/api/`.
- **Unde verific:** Browser.
- **Automatizat de:** `http.sitemap`, `http.pages.status`.

#### TC-PUB-28 — `robots.txt` (P2)
- **Scop:** Motoarele de căutare (inclusiv cele AI) nu indexează zonele private.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Deschide `https://payvify.io/robots.txt`.
- **Rezultat așteptat:** Pentru `*`, Googlebot, Bingbot, OAI-SearchBot, GPTBot, ChatGPT-User, ClaudeBot, PerplexityBot, Google-Extended și Applebot-Extended: `Allow: /`, `Disallow: /admin`, `/admin/`, `/dashboard`, `/dashboard/`, `/api/`, `/pay/`. Linia `Sitemap: https://payvify.io/sitemap.xml`.
- **Unde verific:** Browser.
- **Automatizat de:** `http.robots`.

#### TC-PUB-29 — `llms.txt` și `llms-full.txt` (P3)
- **Scop:** Fișierele pentru asistenți AI răspund ca text simplu și sunt corecte.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Deschide `/llms.txt` și `/llms-full.txt`; verifică antetul `Content-Type`.
- **Rezultat așteptat:** `text/plain; charset=utf-8`. Secțiunea Integrations listează pluginurile cu versiunile din manifest (WooCommerce 2.0.0, nu 1.1.0) și cele 22 de perechi (când toate sunt pornite).
- **Unde verific:** Browser, DevTools > Network.
- **Automatizat de:** `http.llms`, `http.llms-full`.

#### TC-PUB-30 — Imagini de previzualizare (Open Graph) (P3)
- **Scop:** Linkurile distribuite pe rețele sociale au imagine și titlu corect.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Deschide `/opengraph-image` și o pagină de integrare în Facebook Sharing Debugger sau LinkedIn Post Inspector.
- **Rezultat așteptat:** Imaginea se generează; pe hub eticheta este „Integrations”, pe ghiduri „Integration”.
- **Unde verific:** Instrumentul extern.
- **Automatizat de:** `tests/seo.test.ts` (imaginea OG semnată).

#### TC-PUB-31 — Antetele de securitate (P1)
- **Scop:** Fiecare răspuns trimite antetele de securitate corecte și nu trimite `X-Powered-By`.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Rulează `curl -sI https://payvify.io/` (sau DevTools > Network > Headers).
- **Rezultat așteptat:** `Content-Security-Policy` conține `frame-ancestors 'self'`, `object-src 'none'`, `form-action 'self'`; `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`; `X-Content-Type-Options: nosniff`; `X-Frame-Options: SAMEORIGIN`; `Referrer-Policy: strict-origin-when-cross-origin`; `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(self)`. Fără `X-Powered-By`.
- **Unde verific:** Terminal sau DevTools.
- **Automatizat de:** `http.security-headers`.

#### TC-PUB-32 — `/api/health` (P1)
- **Scop:** Endpoint-ul de sănătate confirmă că baza de date răspunde.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Deschide `https://payvify.io/api/health`.
- **Rezultat așteptat:** HTTP 200 cu `{"ok": true, "status": "ok", "database": "postgresql", "latencyMs": <n>, "guidesLive": <n>, "blogTotal": <n>, "blogLive": <n>}` și `Cache-Control: no-store, max-age=0`. La o problemă de bază de date: 503 cu `"error": "Database health check failed"`.
- **Unde verific:** Browser.
- **Automatizat de:** `http.health`.

#### TC-PUB-33 — Performanță (Lighthouse) (P2)
- **Scop:** Paginile publice principale sunt rapide pe mobil și desktop.
- **Precondiții:** Chrome, fereastră privată, fără extensii.
- **Pași:**
  1. Rulează Lighthouse (Mobile și Desktop) pe `/`, `/docs`, `/integrations`, `/networks/base`, `/accept/usdc`, `/blog`, `/@<username>` și o pagină `/pay/<id>` a unei facturi de test.
- **Rezultat așteptat (ținte recomandate, nu sunt fixate în cod):** Performance mobil de cel puțin 85 și desktop de cel puțin 95; Accessibility de cel puțin 95; Best Practices de cel puțin 95; SEO 100 pe paginile publice. Core Web Vitals în zona „good”: LCP sub 2,5 s, CLS sub 0,1, INP sub 200 ms.
- **Unde verific:** Raportul Lighthouse; Search Console > Core Web Vitals după lansare.
- **Automatizat de:** Manual.

#### TC-PUB-34 — Accesibilitate (P2)
- **Scop:** Site-ul și checkout-ul se pot folosi doar din tastatură și cu cititor de ecran.
- **Precondiții:** NVDA (Windows) sau VoiceOver (macOS/iOS).
- **Pași:**
  1. Pe `/`, `/register`, `/login`, `/dashboard`, `/pay/<id>` navighează doar cu Tab / Shift+Tab / Enter / Space / Escape.
  2. Pe `/dashboard` primul Tab trebuie să arate legătura de sărit la conținut („Skip to content”).
  3. Rulează axe DevTools sau Lighthouse Accessibility.
- **Rezultat așteptat:** Focusul este vizibil peste tot; meniurile și dialogurile se închid cu Escape; câmpurile au etichete; mesajele de stare (copiere, erori) sunt anunțate; nicio problemă „critical” în axe.
- **Unde verific:** Browser, cititor de ecran.
- **Automatizat de:** Manual.

#### TC-PUB-35 — Telefon la 360 px (P1)
- **Scop:** Nicio pagină importantă nu derulează pe orizontală la 360 px.
- **Precondiții:** Telefon real sau DevTools cu lățime 360.
- **Pași:**
  1. Deschide `/`, `/docs`, `/integrations/woocommerce` (redirecționat), `/register`, `/login`, `/dashboard` (toate secțiunile), `/pay/<id>`, `/@<username>`, `/admin`.
- **Rezultat așteptat:** Fără bară de derulare orizontală a paginii; tabelele late derulează în containerul lor; navigarea dashboard-ului derulează lateral și ține secțiunea curentă vizibilă.
- **Unde verific:** Telefon / DevTools.
- **Automatizat de:** Manual.

#### TC-PUB-36 — Zonele private nu sunt indexate (P1)
- **Scop:** Dashboard-ul, adminul și paginile de plată nu apar în căutări.
- **Precondiții:** Logat.
- **Pași:**
  1. View Source pe `/dashboard/payments`, `/dashboard/links`, `/admin`.
- **Rezultat așteptat:** `<meta name="robots" content="noindex, nofollow">` pe paginile de dashboard; `robots.txt` blochează `/dashboard`, `/admin`, `/pay/`, `/api/`.
- **Unde verific:** View Source.
- **Automatizat de:** `http.robots` (parțial).

---

## 3. Cont comerciant

Autentificarea cere trei lucruri: numele de utilizator, parola și cheia personală `pvf_user_...` (afișată o singură dată la înregistrare). Canalele 2FA din cod: comercianții primesc coduri de 6 cifre prin Telegram; super adminul are aplicație Authenticator (TOTP), coduri Telegram și 10 coduri de recuperare. Nu există cod 2FA prin email; emailul este folosit doar pentru mesajul de bun venit și pentru răspunsurile din Inbox.

#### TC-ACC-01 — Înregistrare cont nou (P1)
- **Scop:** Un comerciant își face cont fără documente și primește cheia personală o singură dată.
- **Precondiții:** Un portofel EVM al tău (adresă `0x...`). Fereastră privată.
- **Pași:**
  1. Deschide `/register`.
  2. Completează „Account Username” (de ex. `qa_merchant_a`), „Master Password (Min. 12 characters)”, „Default EVM Payout Wallet (0x...)”, opțional „Initial Store Name (Optional)”, „Optional Email (AES-256-GCM)” și „Partner Referral Code (Optional)”.
  3. Apasă „Generate Merchant Account & Access Key”.
  4. Pe ecranul „Back Up Your Personal Access API Key” apasă „Copy” și salvează cheia `pvf_user_...`.
  5. Observă butonul „Proceed to Sign In” înainte și după ce bifezi „I have securely saved my Personal Access API Key...”.
- **Rezultat așteptat:** HTTP 201. Cheia se afișează o singură dată. „Proceed to Sign In” este dezactivat până la bifare, apoi duce la `/login`. Se creează automat un magazin („<username> Primary Store” dacă nu ai dat nume) cu adresa EVM pe Base, Polygon, Arbitrum și BNB Smart Chain. Evenimentul `USER_REGISTERED` apare în jurnalul de securitate; adminul primește alerta „New Merchant Registered” pe Telegram (dacă e activă).
- **Unde verific:** Browser; Dashboard > Security > „Account activity”; Admin > Merchants.
- **Automatizat de:** Manual (fluxul de sesiune nu poate fi rulat din scripturi).

#### TC-ACC-02 — Validarea formularului de înregistrare (P2)
- **Scop:** Datele greșite sunt refuzate cu mesaje clare.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Încearcă un nume de 2 caractere, unul cu spațiu sau cu `@`.
  2. Încearcă o parolă de 9 caractere.
  3. Încearcă adresa `0x000000000000000000000000000000000000dEa` (39 de caractere hex).
  4. Încearcă un email invalid.
- **Rezultat așteptat:** HTTP 400 cu primul mesaj de validare: „Username must be at least 3 characters”, „Username may contain letters, numbers, underscores, dots, and hyphens”, „Password must be at least 12 characters”, „Provide a valid 0x EVM payout wallet address”, „Invalid email format”.
- **Unde verific:** Mesajul din formular.
- **Automatizat de:** Manual.

#### TC-ACC-03 — Nume de utilizator deja folosit (P2)
- **Scop:** Două conturi nu pot avea același nume (indiferent de majuscule).
- **Precondiții:** `qa_merchant_a` există.
- **Pași:**
  1. Înregistrează `QA_Merchant_A`.
- **Rezultat așteptat:** HTTP 409 „Username is already registered.”
- **Unde verific:** Formular.
- **Automatizat de:** Manual.

#### TC-ACC-04 — Portofel blocat de screening AML la înregistrare (P1)
- **Scop:** O adresă de pe lista AML nu poate fi folosită pentru un cont nou când modul AML este „Strict Block (Recommended)”.
- **Precondiții:** Admin > AML Screening în modul strict; o adresă EVM de test adăugată în listă (TC-ADM-31), de ex. `0x000000000000000000000000000000000000dEaD` cu categoria „Custom Compliance Block”.
- **Pași:**
  1. Înregistrează un cont cu acea adresă ca „Default EVM Payout Wallet (0x...)”.
- **Rezultat așteptat:** HTTP 403 cu „This payout wallet address is restricted under automated AML/sanctions screening and cannot be registered.” și `code: AML_ADDRESS_BLOCKED`. Jurnalul de securitate are `REGISTER_AML_WALLET_BLOCKED` (critical). După test scoate adresa din listă.
- **Unde verific:** Formular; Admin > Overview > „Security Event Stream”.
- **Automatizat de:** Manual.

#### TC-ACC-05 — Cod de afiliere: valid, invalid, auto-referire (P3)
- **Scop:** Codul de afiliere se aplică doar când e valid și nu aparține aceleiași persoane.
- **Precondiții:** Codul lui `qa_merchant_a`.
- **Pași:**
  1. Înregistrează un cont cu un cod inexistent în „Partner Referral Code (Optional)”.
  2. Înregistrează un cont cu codul lui `qa_merchant_a` și ACEEAȘI adresă de plată ca `qa_merchant_a`.
  3. Înregistrează un cont cu codul corect și altă adresă.
- **Rezultat așteptat:** 1: 400 „Referral code is invalid or inactive.” (`INVALID_REFERRAL_CODE`). 2: 400 „Self-referral is prohibited: ...” (`SELF_REFERRAL_BLOCKED`) și `REGISTER_SELF_REFERRAL_BLOCKED` în jurnal. 3: 201, contul apare ca referit.
- **Unde verific:** Formular; dashboard-ul de afiliat.
- **Automatizat de:** Manual.

#### TC-ACC-06 — Limita de înregistrări (P2)
- **Scop:** Înregistrările repetate de pe același IP sunt limitate.
- **Precondiții:** Rulează la final, de pe un IP care nu mai e folosit pentru alte teste.
- **Pași:**
  1. Trimite 11 înregistrări în 15 minute de pe același IP (pot fi și cu date invalide).
- **Rezultat așteptat:** A 11-a primește HTTP 429 „Too many registration attempts. Try again later.”
- **Unde verific:** Formular / DevTools.
- **Automatizat de:** Manual.

#### TC-ACC-07 — Emailul de bun venit (P3)
- **Scop:** Când contul are email, se trimite emailul de bun venit, fără să întârzie înregistrarea.
- **Precondiții:** Cheia Resend setată în Admin > API Vault; un email real al tău.
- **Pași:**
  1. Înregistrează un cont cu „Optional Email (AES-256-GCM)” completat.
- **Rezultat așteptat:** Înregistrarea răspunde imediat; emailul ajunge în câteva minute cu detaliile contului și pașii de configurare, fără parolă sau cheie.
- **Unde verific:** Căsuța de email.
- **Automatizat de:** `tests/welcome-email.test.ts`, `e2e:welcome`.

#### TC-ACC-08 — Autentificare reușită (P1)
- **Scop:** Un comerciant intră cu nume, parolă și cheia personală; super adminul este trimis spre `/admin`.
- **Precondiții:** `qa_merchant_a` (2FA oprit).
- **Pași:**
  1. Deschide `/login`. Completează „Account Username”, „Master Password”, „Personal Access API Key (pvf_user_...)”.
  2. Apasă „Sign In to Console”.
  3. Repetă cu contul de super admin.
- **Rezultat așteptat:** Comerciantul ajunge pe `/dashboard`. Super adminul ajunge pe `/admin` (unde i se cere PIN-ul, TC-ADM-02). Cookie-ul `payvify_session` este HttpOnly, SameSite=Lax, Secure pe HTTPS, valabil 24 de ore. Evenimentul `LOGIN_SUCCESS` apare în „Sign-in history”.
- **Unde verific:** Browser; DevTools > Cookies; Dashboard > Security.
- **Automatizat de:** Manual.

#### TC-ACC-09 — Autentificare greșită (P1)
- **Scop:** Orice combinație greșită primește același mesaj generic și este înregistrată.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Nume inexistent. 2. Parolă greșită. 3. Cheie personală greșită. 4. Câmpul cheii gol.
- **Rezultat așteptat:** 1-3: HTTP 401 „Invalid credentials or Personal Access API Key.” (același text, nu se dezvăluie ce e greșit). 4: 400 „Provide username, password, and Personal Access API Key.” Jurnalul are `LOGIN_FAILED_UNKNOWN_USER` sau `LOGIN_FAILED_BAD_CREDENTIALS`; pentru super admin și `ADMIN_LOGIN_FAILED` în Audit Trail.
- **Unde verific:** Formular; Dashboard > Security > „Sign-in history” (rândurile refuzate).
- **Automatizat de:** Manual.

#### TC-ACC-10 — Limita de încercări de autentificare (P1)
- **Scop:** Ghicirea parolelor este limitată.
- **Precondiții:** IP dedicat testului.
- **Pași:**
  1. Trimite 13 autentificări greșite în 10 minute.
- **Rezultat așteptat:** A 13-a primește HTTP 429 „Too many login attempts. Please wait 10 minutes.” (12 încercări per 10 minute per IP).
- **Unde verific:** Formular.
- **Automatizat de:** Manual.

#### TC-ACC-11 — Cont suspendat (banned) (P1)
- **Scop:** Un cont blocat nu mai poate intra, iar sesiunea deschisă se termină.
- **Precondiții:** `qa_merchant_ban` logat într-un browser; în alt browser ești super admin.
- **Pași:**
  1. Din `/admin/merchants/<id>` blochează contul (TC-ADM-40).
  2. În browserul comerciantului reîncarcă `/dashboard`.
  3. Încearcă să te autentifici din nou.
  4. Încearcă `POST /api/v1/invoices` cu cheia API a magazinului lui.
  5. Deschide `https://payvify.io/@qa_merchant_ban`.
- **Rezultat așteptat:** 2: redirecționare la `/login` (sesiunea nu mai e acceptată). 3: HTTP 403 „This merchant account has been suspended.” și `LOGIN_BLOCKED_BANNED` (critical). 4: HTTP 403 „Merchant account is suspended or inactive.” 5: pagina de 404. Facturile create înainte de ban pot fi plătite în continuare și webhook-urile lor pleacă.
- **Unde verific:** Browser; Admin > Overview > „Security Event Stream”.
- **Automatizat de:** `db.api.auth` (403 pentru proprietar suspendat).

#### TC-ACC-12 — Activarea 2FA prin Telegram (P1)
- **Scop:** Comerciantul activează 2FA cu codurile trimise în Telegram.
- **Precondiții:** `qa_merchant_b`; botul Telegram configurat de admin; Telegram conectat din cardul „Telegram Notifications & 2FA” (TC-ACC-20) sau ID-ul de chat cunoscut.
- **Pași:**
  1. Deschide Dashboard > Security, cardul „Two-factor authentication”.
  2. Dacă nu ai Telegram conectat, completează „Telegram chat id that receives the codes”.
  3. Apasă „Step 1: send a code”, apoi introdu codul în „Step 2: code received in Telegram” și apasă „Turn on two-factor authentication”.
- **Rezultat așteptat:** Mesajul „Two-factor authentication is on.”; în rezumatul „Account” apare 2FA activ; în antetul dashboard-ului „2FA Lock: ACTIVE”. Codul expiră după 5 minute.
- **Unde verific:** Dashboard > Security; Telegram.
- **Automatizat de:** `tests/two-factor.test.ts` (logica codurilor).

#### TC-ACC-13 — Autentificare cu 2FA (P1)
- **Scop:** Cu 2FA pornit, după parolă se cere codul din Telegram.
- **Precondiții:** TC-ACC-12 PASS.
- **Pași:**
  1. Autentifică-te ca `qa_merchant_b`.
  2. Pe ecranul „Two-Factor Verification Required” introdu codul în „6-Digit Verification Code” și apasă „Verify 6-Digit Code”.
- **Rezultat așteptat:** Ecranul spune că s-a trimis un cod pe Telegram („valid for 5 minutes”). Cu codul corect intri în dashboard; jurnalul are `LOGIN_2FA_CHALLENGE_ISSUED` și `LOGIN_2FA_VERIFIED`.
- **Unde verific:** Browser; Dashboard > Security.
- **Automatizat de:** Manual.

#### TC-ACC-14 — Coduri 2FA greșite, expirate, repetate (P1)
- **Scop:** Codurile sunt limitate în timp și în număr de încercări.
- **Precondiții:** TC-ACC-12 PASS.
- **Pași:**
  1. Introdu un cod greșit de 6 ori pe aceeași provocare.
  2. Cere un cod nou și introdu-l după 6 minute.
  3. Folosește același cod corect de două ori.
  4. Trimite 11 verificări greșite în 15 minute.
- **Rezultat așteptat:** 1: după 5 încercări provocarea se blochează (`LOGIN_2FA_FAILED`, apoi `LOGIN_2FA_LOCKED`). 2: „2FA code expired (5-minute limit). Request a fresh code.” 3: „This 2FA code has already been used.” 4: „Too many 2FA verification attempts. Wait 15 minutes.” (10 per 15 minute per IP) sau „Too many incorrect codes. Wait 15 minutes before trying again.”
- **Unde verific:** Formular; jurnalul de securitate.
- **Automatizat de:** `tests/two-factor.test.ts` (parțial).

#### TC-ACC-15 — Mutarea codurilor 2FA în alt chat (P2)
- **Scop:** Codurile pot fi mutate în alt chat Telegram doar cu dovada chat-ului curent.
- **Precondiții:** 2FA pornit; un al doilea chat Telegram unde ai apăsat Start la bot.
- **Pași:**
  1. Dashboard > Security > „Send the codes to another chat”.
  2. „Step 1: send a code to your current chat and enter it here.”
  3. Completează „New Telegram chat id”, apasă „Step 2: send a code to the new chat”, introdu codul în „Code received in the new chat”, apasă „Move the codes”.
- **Rezultat așteptat:** „Two-factor codes now go to the new chat.” Fără codul din chat-ul curent apare „First enter a code from your current chat (Send code).”
- **Unde verific:** Dashboard > Security; Telegram.
- **Automatizat de:** Manual.

#### TC-ACC-16 — Dezactivarea 2FA (P1)
- **Scop:** Oprirea 2FA cere confirmare, este înregistrată și declanșează alertă.
- **Precondiții:** 2FA pornit; alertele de securitate pornite în Telegram.
- **Pași:**
  1. Dashboard > Security > „Turn off two-factor authentication”.
  2. În dialogul „Turn off two-factor authentication?” apasă întâi „Keep it on”, apoi repetă și apasă „Turn it off”.
- **Rezultat așteptat:** „Keep it on” nu schimbă nimic. „Turn it off” arată „Two-factor authentication is off.”; Telegram primește alerta; o încercare refuzată apare ca `USER_2FA_DISABLE_REJECTED`. Un super admin NU poate opri 2FA de aici („Super Admin accounts cannot disable mandatory 2FA protection.”).
- **Unde verific:** Dashboard > Security; Telegram.
- **Automatizat de:** Manual.

#### TC-ACC-17 — Schimbarea parolei (P1)
- **Scop:** Parola nouă respectă regulile, cere parola curentă și, cu 2FA, un cod.
- **Precondiții:** `qa_merchant_a` (fără 2FA) și `qa_merchant_b` (cu 2FA).
- **Pași:**
  1. Dashboard > Security > „Change password”. Completează „Current password”, „New password”, „New password again”. Bifează „Show passwords” ca să verifici ce ai scris.
  2. Încearcă o parolă de 11 caractere, una care conține numele de utilizator, una egală cu cea curentă, `password12345`, `aaaaaaaaaaaa`.
  3. Încearcă o parolă curentă greșită.
  4. Pe `qa_merchant_b` încearcă fără cod, apoi cu codul trimis („Send code”).
  5. Încearcă de 6 ori în 15 minute.
- **Rezultat așteptat:** Lista de reguli arată „At least 12 characters”, „Does not contain your username”, „Different from your current password” (bifate pe rând). Mesaje: „Use at least 12 characters.”, „Do not use your username in the password.”, „Choose a password that is different from your current one.”, „This password is too easy to guess. Choose something less common.”, „Do not repeat a single character.” Parola curentă greșită: 403 „Your current password is not correct.” (`WRONG_PASSWORD`). Fără cod pe 2FA: 403 cu `OTP_REQUIRED`. La reușită: „Password changed. Devices that are signed in now stay signed in until their 24-hour session ends.” A 6-a încercare: 429 „Too many password change attempts. Wait 15 minutes and try again.” Minimul este de 12 caractere atât la înregistrare, cât și la schimbare.
- **Unde verific:** Dashboard > Security > „Account activity”.
- **Automatizat de:** `tests/merchant-account.test.ts` (regulile).

#### TC-ACC-18 — Deconectarea (P2)
- **Scop:** „Sign Out” șterge sesiunea.
- **Precondiții:** Logat.
- **Pași:**
  1. Apasă butonul „Sign Out” din antet.
  2. Apasă Back în browser și reîncarcă `/dashboard`.
- **Rezultat așteptat:** Ajungi pe `/login`; cookie-ul `payvify_session` este șters; `/dashboard` redirecționează la `/login`.
- **Unde verific:** Browser; DevTools > Cookies.
- **Automatizat de:** Manual.

#### TC-ACC-19 — Expirarea sesiunii (P2)
- **Scop:** O sesiune durează 24 de ore.
- **Precondiții:** Logat.
- **Pași:**
  1. Notează ora autentificării. După 24 de ore (sau ștergând cookie-ul) reîncarcă `/dashboard`.
- **Rezultat așteptat:** Redirecționare la `/login`. Cererile API ale dashboard-ului răspund 401 „Unauthorized”; butonul „Export CSV” arată „Your session has ended. Sign in again to export.”
- **Unde verific:** Browser.
- **Automatizat de:** Manual.

#### TC-ACC-20 — Conectarea Telegram pentru notificări (P2)
- **Scop:** Comerciantul conectează Telegram, alege notificările și primește un mesaj de test.
- **Precondiții:** Botul configurat de admin (TC-ADM-19).
- **Pași:**
  1. Pe Dashboard (mod „Freelancer (No-Code)”) sau Dashboard > Security, cardul „Telegram Notifications & 2FA”: apasă „Connect Telegram”, apasă Start în Telegram, revino.
  2. Bifează/debifează „Payment received”, „Bitcoin, Litecoin or Dogecoin payment seen”, „Invoice created”, „Invoice expired”, „Webhook failures”, „Security alerts”.
  3. Apasă „Send test message”.
  4. Fără 2FA, apasă „Disconnect”; alternativ „Connect with a chat id instead”.
- **Rezultat așteptat:** Cardul arată „Connected: <nume>” fără reîncărcare. „Test message sent. Check Telegram.” și mesajul sosește. Fiecare comutator se salvează. „Disconnect” arată „Telegram disconnected.” Cu 2FA pornit, butonul „Disconnect” nu apare și schimbarea chat-ului se face doar din secțiunea 2FA. Linkul de conectare este valabil 15 minute, o singură dată.
- **Unde verific:** Dashboard; Telegram.
- **Automatizat de:** `tests/telegram-hub.test.ts`, `e2e:telegram`.

#### TC-ACC-21 — Alertă la autentificare de pe un IP nou (P2)
- **Scop:** O autentificare de pe o adresă nouă trimite alertă de securitate.
- **Precondiții:** Telegram conectat cu „Security alerts” bifat.
- **Pași:**
  1. Autentifică-te de pe altă rețea (de ex. date mobile).
- **Rezultat așteptat:** Mesaj Telegram despre autentificarea de pe o adresă nouă; „Sign-in history” arată IP-ul nou, browserul și sistemul de operare.
- **Unde verific:** Telegram; Dashboard > Security.
- **Automatizat de:** Manual.

#### TC-ACC-22 — Pagina Security: rezumat și istoricuri (P2)
- **Scop:** Pagina „Security” arată contul, istoricul de autentificări și activitatea, paginate.
- **Precondiții:** Cont cu câteva autentificări și modificări.
- **Pași:**
  1. Deschide `/dashboard/security`.
  2. Verifică secțiunea „Account” („Username”, „Email” mascat, „Two-factor authentication”, „Telegram”, „Account created”, „Last sign-in”).
  3. Verifică „Sign-in history” (coloanele „Time (UTC)”, „Result”, „IP address”, „Browser”, „Operating system”) și „Account activity” („Time (UTC)”, „What happened”, „Details”, „IP address”, „Device”); folosește paginarea.
- **Rezultat așteptat:** Emailul apare mascat. Afișarea sau rotirea cheilor, schimbarea portofelelor, a URL-ului de webhook, testele de webhook, schimbarea parolei și a 2FA apar în „Account activity”. Acțiunile făcute de suportul Payvify apar cu IP-ul `admin-console` (de ex. ban, verificare, resetare 2FA), fără numele adminului.
- **Unde verific:** `/dashboard/security`.
- **Automatizat de:** `tests/merchant-account.test.ts`.

---

## 4. Magazine și adrese de plată

Adresele de test sunt în [Anexa A](#anexa-a-date-de-test). Ele sunt valide ca format; nu trimite bani spre ele. Pentru plățile reale folosește adresele proprii. Rulează TC-STORE-05...10 pe un magazin de test separat și readu imediat adresele tale reale: nu crea și nu distribui facturi cât timp o adresă exemplu este salvată (plata ar ajunge la o adresă fără proprietar).

#### TC-STORE-01 — Magazinul implicit creat la înregistrare (P1)
- **Scop:** Contul nou are un magazin cu cheie API, secret de webhook și adresa EVM pe cele 4 rețele EVM.
- **Precondiții:** TC-ACC-01 PASS.
- **Pași:**
  1. Deschide `/dashboard/developers`.
- **Rezultat așteptat:** Un card de magazin cu „Store ID (merchant_id)” `mrc_...`, „API key (X-Payvify-Key header)” mascat `pvf_live_...`, „Webhook secret (whsec_)” mascat, „Webhook URL” gol. Pe Home, panoul „Payment methods” arată Base, Polygon, Arbitrum One și BNB Smart Chain active, iar Solana, Bitcoin, Litecoin, Dogecoin, TRON cu „Add a payout address”.
- **Unde verific:** `/dashboard/developers`; `/dashboard` (Home).
- **Automatizat de:** `db.fixtures` (parțial).

#### TC-STORE-02 — Crearea unui magazin suplimentar (P2)
- **Scop:** Un comerciant poate avea mai multe magazine, fiecare cu cheile lui.
- **Precondiții:** `qa_merchant_b`.
- **Pași:**
  1. Dashboard > comută pe „Developer & Stores” > fila „Stores & API Keys (<n>)”.
  2. În „Provision Additional Store” completează „Store / SaaS App Name” și „0x... Initial Payout Wallet”.
  3. Deschide „More payout addresses (optional)” și completează Solana, Bitcoin, Litecoin, Dogecoin, TRON cu adrese valide.
  4. Apasă „Create Store & Keys”.
- **Rezultat așteptat:** Mesajul „Store created with its own API key and webhook secret. Show them with Reveal key and secret when you need them.” Magazinul nou apare în „Merchant Stores / Applications” cu ID-ul și prefixul cheii. Fiecare adresă dată pornește rețeaua ei. Evenimentul `MERCHANT_STORE_CREATED` apare în „Account activity”. Apare comutatorul „Store” pe Home (TC-DASH-04).
- **Unde verific:** Dashboard; `/dashboard/developers`.
- **Automatizat de:** Manual.

#### TC-STORE-03 — Limitele pentru magazine (P3)
- **Scop:** Cel mult 20 de magazine per cont și 10 creări pe oră.
- **Precondiții:** Cont de test dedicat.
- **Pași:**
  1. Creează 11 magazine într-o oră.
- **Rezultat așteptat:** Al 11-lea primește 429 (limita de 10 pe oră, cu `Retry-After`). Peste 20 de magazine în total: 400 „Maximum 20 stores per merchant account.”
- **Unde verific:** Mesajul din dashboard.
- **Automatizat de:** Manual.

#### TC-STORE-04 — Editarea magazinului (P2)
- **Scop:** Numele, modul de decontare, URL-ul de webhook și adresele se salvează împreună.
- **Precondiții:** `qa_merchant_a`.
- **Pași:**
  1. „Developer & Stores” > „Stores & API Keys” > formularul „Webhook Endpoint & Per-Chain Payout Wallets”.
  2. Schimbă „Store Name”, „Default Settlement Mode” („Auto (router split wherever a router is deployed)” sau „Prefer Smart Contract Router Split”), „Default Webhook Callback URL”.
  3. Apasă „Save Store Configuration”.
- **Rezultat așteptat:** „Updated store webhook endpoint and per-network payout wallets.” Opțiunea „Direct transfer (only if enabled for your store by Payvify)” apare doar dacă adminul a permis decontarea directă (TC-ADM-44).
- **Unde verific:** Dashboard.
- **Automatizat de:** Manual.

#### TC-STORE-05 — Adrese EVM valide și invalide (P1)
- **Scop:** Doar adresele `0x` + 40 de caractere hex sunt acceptate pe Base, Polygon, Arbitrum și BNB Smart Chain.
- **Precondiții:** `qa_merchant_a`, 2FA oprit.
- **Pași:**
  1. În „Base Mainnet Payout Wallet” pune pe rând: `0x000000000000000000000000000000000000dEaD` (valid), `0x000000000000000000000000000000000000dEa` (39 hex), `0x000000000000000000000000000000000000dEaG` (caracter non-hex).
  2. Apasă „Save Store Configuration” după fiecare.
  3. Repetă pentru „Polygon Mainnet Payout Wallet”, „Arbitrum One Payout Wallet”, „BNB Smart Chain (BSC) Payout Wallet”.
- **Rezultat așteptat:** Prima adresă se salvează; celelalte sunt refuzate cu un mesaj de validare. Câmpul „Base Sepolia Testnet Payout Wallet” NU apare în producție.
- **Unde verific:** Dashboard. Readu apoi adresa ta reală.
- **Automatizat de:** `tests/request-schemas.test.ts` (parțial).

#### TC-STORE-06 — Adrese Solana valide și invalide (P1)
- **Scop:** Doar chei publice Base58 de 32 de octeți.
- **Precondiții:** Ca mai sus.
- **Pași:**
  1. În „Solana Mainnet Payout Address (Optional — Enables USDC, USDT & SOL)” pune `11111111111111111111111111111111`, apoi `0PjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` (conține „0”), apoi `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGG` (prea scurtă).
- **Rezultat așteptat:** Prima: eticheta „Valid Base58 (32 bytes)”. Celelalte: „Invalid Base58 Solana address” după ce ieși din câmp, iar salvarea e refuzată. În editorul „Payout wallets” (Freelancer) mesajul este „Enter a valid 32-byte Base58 Solana address.”
- **Unde verific:** Dashboard.
- **Automatizat de:** `tests/solana-binding.test.ts` (parțial).

#### TC-STORE-07 — Adrese Bitcoin valide și invalide (P1)
- **Scop:** Se acceptă SegWit v0 (`bc1q`), Taproot (`bc1p`), Legacy (`1...`) și P2SH (`3...`) cu checksum corect; testnet și checksum greșit sunt refuzate.
- **Precondiții:** Ca mai sus.
- **Pași:**
  1. În „Bitcoin Mainnet Payout Address (Optional — Enables Native BTC)” încearcă pe rând adresele Bitcoin din Anexa A (4 valide, 3 invalide).
- **Rezultat așteptat:** Valide: „Valid Mainnet BTC Address”. `tb1q...` (testnet), checksum modificat și Legacy cu ultimul caracter schimbat: „Invalid BTC Mainnet address”, salvare refuzată.
- **Unde verific:** Dashboard.
- **Automatizat de:** `tests/alt-chains.test.ts` (validatorii).

#### TC-STORE-08 — Adrese Litecoin valide și invalide (P1)
- **Scop:** Se acceptă `ltc1...`, `L...`, `M...` cu checksum corect; adresele Bitcoin nu.
- **Precondiții:** Ca mai sus.
- **Pași:**
  1. În „Litecoin Payout Address (Optional — Enables LTC)” încearcă adresele Litecoin din Anexa A.
- **Rezultat așteptat:** Valide: „Valid Litecoin address”. O adresă Bitcoin (`1A1zP1...`) sau cu checksum greșit: „Invalid Litecoin address”; în editorul Freelancer „Enter a valid Litecoin address (the checksum did not match).”
- **Unde verific:** Dashboard.
- **Automatizat de:** `tests/alt-chains.test.ts`.

#### TC-STORE-09 — Adrese Dogecoin valide și invalide (P1)
- **Scop:** Se acceptă `D...`, `A...`, `9...` cu checksum corect.
- **Precondiții:** Ca mai sus.
- **Pași:**
  1. În „Dogecoin Payout Address (Optional — Enables DOGE)” încearcă adresele Dogecoin din Anexa A și o adresă Litecoin.
- **Rezultat așteptat:** Valide: „Valid Dogecoin address”. Adresa Litecoin: „Invalid Dogecoin address”.
- **Unde verific:** Dashboard.
- **Automatizat de:** `tests/alt-chains.test.ts`.

#### TC-STORE-10 — Adrese TRON valide și invalide (P1)
- **Scop:** Se acceptă `T...` de 34 de caractere cu checksum; forma hex `41...` nu.
- **Precondiții:** Ca mai sus.
- **Pași:**
  1. În „TRON Payout Address (Optional — Enables USDT TRC-20 and TRX)” încearcă adresele TRON din Anexa A.
- **Rezultat așteptat:** Valide: „Valid TRON address”. Checksum modificat sau forma hex: „Invalid TRON address”; în editorul Freelancer „Enter a valid TRON address (T..., 34 characters).”
- **Unde verific:** Dashboard.
- **Automatizat de:** `tests/alt-chains.test.ts`.

#### TC-STORE-11 — Editorul „Payout wallets” din modul Freelancer (P1)
- **Scop:** Toate cele 6 tipuri de adrese se pot schimba dintr-un singur loc; rețelele EVM care urmau adresa Base o urmează și pe cea nouă.
- **Precondiții:** `qa_merchant_a`, mod „Freelancer (No-Code)”.
- **Pași:**
  1. Pe Home, în cardul „Receiving Wallet” apasă „Change”.
  2. Completează „EVM wallet (Base, Polygon, Arbitrum, BNB Smart Chain) *”, „Solana wallet (Base58, optional)”, „Bitcoin wallet (bc1q / bc1p / 1 / 3, optional)”, „Litecoin wallet (ltc1 / L / M, optional)”, „Dogecoin wallet (D / A / 9, optional)”, „TRON wallet for USDT TRC-20 and TRX (T..., optional)”.
  3. Apasă „Save wallets”.
- **Rezultat așteptat:** „Payout wallets saved.” Panoul „Payment methods” trece rețelele respective pe „Active”. O rețea EVM setată separat (în modul Developer) își păstrează adresa proprie.
- **Unde verific:** Home > „Payment methods”.
- **Automatizat de:** Manual.

#### TC-STORE-12 — Blocarea portofelului (wallet lock): fără cod (P1)
- **Scop:** Pe un cont cu 2FA, schimbarea oricărei adrese de plată cere un cod nou.
- **Precondiții:** `qa_merchant_b` (2FA pornit).
- **Pași:**
  1. Schimbă o adresă și salvează fără cod.
- **Rezultat așteptat:** HTTP 403 „2FA Wallet-Lock Active: Modifying payout wallet addresses requires a fresh 6-digit OTP code.” Adresa nu se schimbă.
- **Unde verific:** Mesajul din dashboard; „Account activity”.
- **Automatizat de:** Manual.

#### TC-STORE-13 — Wallet lock: cod greșit sau expirat (P1)
- **Scop:** Un cod greșit sau vechi este refuzat și înregistrat.
- **Precondiții:** Ca mai sus.
- **Pași:**
  1. Apasă „Send 6-Digit OTP” (Developer) sau „Send code” (Freelancer), introdu un cod greșit și salvează.
  2. Folosește un cod mai vechi de 5 minute.
- **Rezultat așteptat:** 403 cu mesajul codului (de ex. „2FA code expired (5-minute limit). Request a fresh code.”); jurnalul are `MERCHANT_WALLET_LOCK_REJECTED`. Peste 10 cereri de cod în 15 minute: „Too many verification codes requested. Wait 15 minutes.”
- **Unde verific:** Dashboard; Dashboard > Security.
- **Automatizat de:** Manual.

#### TC-STORE-14 — Wallet lock: cod corect (P1)
- **Scop:** Cu codul corect adresa se schimbă, iar schimbarea este înregistrată și anunțată.
- **Precondiții:** Ca mai sus; alertele de securitate pornite.
- **Pași:**
  1. Cere codul, introdu-l în „Enter 6-digit OTP if changing any payout address” (sau „6-digit OTP”) și salvează.
- **Rezultat așteptat:** Salvare reușită; `MERCHANT_PAYOUT_WALLET_UPDATED` în „Account activity”; alertă Telegram despre schimbarea portofelului.
- **Unde verific:** Dashboard > Security; Telegram.
- **Automatizat de:** Manual.

#### TC-STORE-15 — Refuz AML la salvarea unei adrese (P1)
- **Scop:** În modul strict, o adresă de pe lista AML nu poate fi salvată ca adresă de plată pe nicio rețea.
- **Precondiții:** Adresa de test pe lista AML (TC-ADM-31), mod „Strict Block (Recommended)”.
- **Pași:**
  1. Salvează adresa ca adresă Base.
  2. Comută adminul pe „Flag Only (Metadata)” și repetă.
- **Rezultat așteptat:** Strict: 403 „Payout wallet <adresa> on base is restricted under automated AML/sanctions screening.” cu `AML_ADDRESS_BLOCKED` și `MERCHANT_PAYOUT_AML_BLOCKED` în jurnal. Flag only: salvarea trece, evenimentul apare în „Recent Automated Screening Hits”. Readu modul strict.
- **Unde verific:** Dashboard; Admin > AML Screening.
- **Automatizat de:** Manual.

#### TC-STORE-16 — Panoul „Payment methods”: metode active (P1)
- **Scop:** Panoul arată corect ce poate plăti un client al magazinului.
- **Precondiții:** Magazin cu adrese pe toate cele 9 rețele; nicio pauză.
- **Pași:**
  1. Deschide Home, panoul „Payment methods”.
- **Rezultat așteptat:** Insigna „22 of 22 active”. Fiecare rețea are „Active”, iar fiecare monedă arată standardul (de ex. „ERC-20”, „BEP-20”, „SPL token”, „TRC-20”, „Native BTC”) și modul de taxare („on-chain” sau „fee balance”) cu procentul. Textul de jos explică taxa on-chain și soldul de taxe (plătibil de la 1 USD, pauză la limita contului: „When it reaches your limit of $<limita>, those coins pause until it is paid.”; limita platformei e implicit 5 USD).
- **Unde verific:** Home.
- **Automatizat de:** `tests/payment-methods.test.ts`.

#### TC-STORE-17 — „Add a payout address” (P2)
- **Scop:** O rețea fără adresă este semnalată și butonul deschide editorul de adrese.
- **Precondiții:** Magazin fără adresă TRON.
- **Pași:**
  1. În „Payment methods” apasă „Add a payout address” pe TRON sau butonul „Add <tip> address” din caseta galbenă.
- **Rezultat așteptat:** Se deschide editorul de adrese pe câmpul potrivit; după salvare TRON devine „Active”. În checkout-ul universal TRON nu este oferit cât timp lipsește adresa.
- **Unde verific:** Home.
- **Automatizat de:** `tests/payment-methods.test.ts`.

#### TC-STORE-18 — Rețea oprită de platformă (P1)
- **Scop:** Când adminul oprește o rețea, panoul o arată „Paused by the platform”.
- **Precondiții:** Admin: Networks & Coins, oprește Dogecoin (TC-ADM-12).
- **Pași:**
  1. Reîncarcă Home.
- **Rezultat așteptat:** Dogecoin: „Paused by the platform”; insigna „21 of 22 active”. Pornește rețeaua la loc după test.
- **Unde verific:** Home.
- **Automatizat de:** `db.rails.coin-paused` (pentru monedă), `tests/payment-methods.test.ts`.

#### TC-STORE-19 — Monedă oprită de platformă (P1)
- **Scop:** O singură monedă oprită (de ex. TRX pe TRON) apare „Coin paused by the platform”, restul rețelei merge.
- **Precondiții:** Admin: oprește doar TRX pe TRON (TC-ADM-13).
- **Pași:**
  1. Reîncarcă Home.
- **Rezultat așteptat:** TRON rămâne activ pentru USDT; pastila TRX arată „Coin paused by the platform”.
- **Unde verific:** Home.
- **Automatizat de:** `db.rails.coin-paused`.

#### TC-STORE-20 — Pauză din cauza soldului de taxe (P1)
- **Scop:** Când soldul atinge limita contului (limita platformei, implicit 5 USD, sau limita proprie a contului), metodele fără taxă on-chain apar „Paused until the fee balance is paid”.
- **Precondiții:** Sold de taxe cel puțin egal cu limita contului (TC-FEEBAL-03).
- **Pași:**
  1. Reîncarcă Home.
- **Rezultat așteptat:** Caseta albastră „Coins that cannot take the fee inside the payment are paused: the fee balance has reached your limit of $<limita>. They turn back on as soon as the balance is paid.” (cu „, set by Payvify for your account” când contul are limită proprie). Bitcoin, Litecoin, Dogecoin, TRON (USDT și TRX), ETH/POL/BNB și transferurile directe: „Paused until the fee balance is paid”. USDC și USDT prin router rămân active; Solana rămâne activă când platforma are portofel de taxe Solana.
- **Unde verific:** Home.
- **Automatizat de:** `db.fee-balance.limit`.

#### TC-STORE-21 — Limite proprii pe monedă afișate (P2)
- **Scop:** Când adminul setează limite pe o monedă, panoul le arată.
- **Precondiții:** Admin: limită minimă 10 USD pe BTC (TC-ADM-14).
- **Pași:**
  1. Reîncarcă Home.
- **Rezultat așteptat:** Pastila BTC arată „$10.00 to $<max>”. Readu limita după test.
- **Unde verific:** Home.
- **Automatizat de:** `db.rails.limits`.

---

## 5. Facturi și checkout

### 5.1 Tabel de referință pentru cele 22 de perechi

Confirmările sunt cele implicite din cod; adminul le poate schimba în Networks & Coins (TRON și Solana sunt fixe). „Sumă unică” înseamnă că Payvify adaugă un mic decalaj ca două facturi deschise pe aceeași adresă să nu ceară aceeași sumă.

| # | Pereche (eticheta din interfață) | Standard | Taxa | Confirmări | Precizia sumei cerute | Cum se găsește plata | Explorer |
|---|---|---|---|---|---|---|---|
| 1 | USDC on Base | ERC-20 | router (on-chain) | 2 | suma exactă, 2 zecimale | evenimentul routerului | basescan.org |
| 2 | USDT on Base | ERC-20 | router | 2 | exactă, 2 zecimale | evenimentul routerului | basescan.org |
| 3 | EURC on Base | ERC-20 | router dacă EURC e pe lista routerului, altfel sold de taxe | 2 | prin router: exactă; direct: 4 zecimale cu decalaj unic | eveniment router sau transfer ERC-20 | basescan.org |
| 4 | ETH on Base | Native ETH | sold de taxe | 2 | 8 zecimale + 1...999 pași de 0,00000001 | doar hash-ul tranzacției (butonul de portofel îl trimite singur) | basescan.org |
| 5 | USDC on Polygon | ERC-20 | router | 3 | exactă, 2 zecimale | evenimentul routerului | polygonscan.com |
| 6 | USDT on Polygon | ERC-20 | router | 3 | exactă, 2 zecimale | evenimentul routerului | polygonscan.com |
| 7 | POL on Polygon | Native POL | sold de taxe | 3 | 8 zecimale + decalaj unic | doar hash-ul tranzacției | polygonscan.com |
| 8 | USDC on Arbitrum One | ERC-20 | router | 2 | exactă, 2 zecimale | evenimentul routerului | arbiscan.io |
| 9 | USDT on Arbitrum One | ERC-20 | router | 2 | exactă, 2 zecimale | evenimentul routerului | arbiscan.io |
| 10 | ETH on Arbitrum One | Native ETH | sold de taxe | 2 | 8 zecimale + decalaj unic | doar hash-ul tranzacției | arbiscan.io |
| 11 | USDC on BNB Smart Chain | BEP-20 (18 zecimale on-chain) | router | 3 | exactă, 2 zecimale | evenimentul routerului | bscscan.com |
| 12 | USDT on BNB Smart Chain | BEP-20 (18 zecimale) | router | 3 | exactă, 2 zecimale | evenimentul routerului | bscscan.com |
| 13 | BNB on BNB Smart Chain | Native BNB | sold de taxe | 3 | 8 zecimale + decalaj unic | doar hash-ul tranzacției | bscscan.com |
| 14 | USDC on Solana | SPL token | al doilea transfer în aceeași tranzacție (dacă există portofel de taxe Solana) | 1 („confirmed”) | exactă | cheia de referință a facturii | solscan.io |
| 15 | USDT on Solana | SPL token | ca mai sus | 1 | exactă | cheia de referință | solscan.io |
| 16 | EURC on Solana | SPL token | ca mai sus | 1 | exactă | cheia de referință | solscan.io |
| 17 | SOL on Solana | Native SOL | ca mai sus (taxele SOL foarte mici trec pe sold) | 1 | 9 zecimale | cheia de referință | solscan.io |
| 18 | Bitcoin (BTC) | Native BTC | sold de taxe | 1 | 8 zecimale + 1...999 sats | adresa + suma exactă, sau TXID | mempool.space |
| 19 | Litecoin (LTC) | Native LTC | sold de taxe | 2 | 8 zecimale + 1...999 litoshi | adresa + suma exactă, sau TXID | litecoinspace.org |
| 20 | Dogecoin (DOGE) | Native DOGE | sold de taxe | 6 | 8 zecimale + 1...999 koinu | adresa + suma exactă, sau TXID | dogechain.com |
| 21 | USDT on TRON (TRC-20) | TRC-20 | sold de taxe | finalitate (circa 1 minut) | 4 zecimale cu decalaj unic | transfer TRC-20 sau TXID | tronscan.org |
| 22 | TRON (TRX) | Native TRX | sold de taxe | finalitate | 6 zecimale + 1...999 sun | transfer TRX sau TXID | tronscan.org |

Minimele per monedă (sub ele factura e refuzată cu `AMOUNT_BELOW_COIN_MINIMUM`, niciodată rotunjită în sus): BTC 0,00001; LTC 0,0001; DOGE 1; TRX 1; SOL 0,0001; ETH/POL/BNB 0,00000001.

### 5.2 Procedura comună P-RAIL (folosită de TC-RAIL-01...22)

Pași de bază (fiecare TC-RAIL spune doar valorile specifice):

1. **Creare din dashboard:** Dashboard > „Payment links” > secțiunea „One-off invoice links” (sau Home în modul „Freelancer (No-Code)”, cardul „Invoice link and QR code”). Alege fila „Fixed Price”, completează „Invoice amount (USD) *”, alege „Network” și „Coin” conform perechii, opțional „Service Description / Invoice Memo (optional)”, apasă „Create invoice link”. Așteaptă „Invoice link ready”, apoi apasă „Open checkout”.
2. **Creare prin API:** `POST https://payvify.io/api/v1/invoices` cu antetul `X-Payvify-Key: <cheia magazinului>` și corpul `{"amount": 1.00, "order_id": "QA-RAIL-<nn>", "network": "<rețea>", "currency": "<monedă>"}`. Așteaptă HTTP 201 cu `checkout_mode: "fixed"`, `payment_url` și `payment_instructions` (`network`, `currency`, `pay_amount`, `merchant_wallet`, `settlement_mode`, `fee_percent`, `fee_amount`, `merchant_amount`). Deschide `payment_url`.
3. **Pe pagina de plată `/pay/<invoice_id>`:** verifică numele magazinului, comanda, numărătoarea inversă „Rate & Invoice Valid For <mm:ss>”, bara „Payment progress” (Awaiting, Detected, Confirming, Confirmed), avertismentul „Selected network: <rețea> (<standard>)” cu „Important: send only <monedă> on <rețea>”, suma „Exact Amount Due”; la transferurile directe (QR) și adresa „Recipient Address” cu butoanele „Copy Address” / „Copy Exact Amount”; la facturile prin router, „Token Contract:” și „PayvifyRouter Contract:” cu butonul de plată din portofel.
4. **Plătește** conform fluxului din TC.
5. **Urmărește statusul:** pe pagina de plată, apoi în Dashboard > „Payments” > factura > „Timeline”.
6. **Verifică pe explorer** tranzacția din linkul „Tx: ...” al paginii de plată și din „Transaction and wallets” în dashboard.
7. **Verifică webhook-ul** `invoice.paid` în Dashboard > „Webhooks” (dacă magazinul are URL).

Rezultatul comun așteptat (pe lângă ce spune fiecare TC): statusul trece `pending` -> (`confirming`) -> `paid`; pagina arată „Payment Settled On-Chain” cu „Verified <sumă> <monedă> settled directly on <rețea>.” și linkul „Tx: ...”; „Return to Merchant Store” apare doar dacă factura are `success_url`; în dashboard „Payments” rândul are statusul „Paid”; webhook-ul `invoice.paid` are cele 22 de chei; pe explorer suma ajunge în portofelul tău.

#### TC-RAIL-01 — USDC on Base [cost] (P1)
- **Scop:** Plata cea mai importantă (recomandată pentru testul de 1 USD) funcționează cap-coadă cu împărțirea taxei de către router.
- **Precondiții:** Adresă EVM pe Base; router configurat pe Base; portofel MetaMask/Rabby cu cel puțin 1,01 USDC și puțin ETH pe Base.
- **Pași:**
  1. P-RAIL 1 sau 2 cu `network: "base"`, `currency: "USDC"`, 1,00 USD.
  2. Pe pagina de plată, fila „1-Click Web3 Wallet”: apasă „Pay Instantly with Web3 Wallet (1.00 USDC)”, aprobă tokenul (prima dată) și confirmă tranzacția routerului.
  3. Repetă pe telefon: fila „Open on Mobile Wallet”, scanează QR-ul cu portofelul și plătește din browserul portofelului.
- **Rezultat așteptat:** `pay_amount` „1.00”, `settlement_mode: "router_split"`, `fee_percent: 0.5`, `fee_amount` „0.005”, `merchant_amount` „0.995” (rata exactă este cea citită din contract; vezi TC-REV-03). Pașii de portofel arată „Waiting for token approval confirmation...” apoi „Executing atomic PayvifyRouter settlement...”. După 2 confirmări: „Paid”. Pe explorer: un singur apel la router, cu două transferuri USDC (aproximativ 0,995 către tine și 0,005 către trezorerie) și evenimentul `PaymentRouted`. Nicio înregistrare pe soldul de taxe.
- **Unde verific:** `/pay/<id>`; Dashboard > Payments > detaliu; basescan.org/tx/<hash>.
- **Automatizat de:** `db.rail.base.USDC`, `db.settle.router`, `tests/evm-payment-logs.test.ts`.

#### TC-RAIL-02 — USDT on Base [cost] (P2)
- **Scop:** USDT pe Base merge prin router.
- **Precondiții:** Ca TC-RAIL-01, cu USDT pe Base.
- **Pași:**
  1. P-RAIL 1 sau 2 cu `base` / `USDT`; plătește din fila „1-Click Web3 Wallet”.
  2. Încearcă și o retragere de pe exchange spre adresa ta (fără apel la router).
- **Rezultat așteptat:** Plata prin buton: „Paid” după 2 confirmări, taxa separată de router. Avertismentul spune „Pay this invoice from a wallet you control (MetaMask, Rabby, Coinbase Wallet) with the button below. A withdrawal from an exchange cannot pay it...”; transferul de pe exchange NU marchează factura plătită.
- **Unde verific:** Ca la TC-RAIL-01.
- **Automatizat de:** `db.rail.base.USDT`.

#### TC-RAIL-03 — EURC on Base [cost] (P2)
- **Scop:** EURC pe Base funcționează prin router (dacă e listat) sau ca transfer direct cu taxa pe sold.
- **Precondiții:** EURC în portofel; verifică în Admin > Networks & Coins dacă EURC este acceptat de routerul Base.
- **Pași:**
  1. P-RAIL 2 cu `{"amount": 1, "amount_currency": "EUR", "network": "base", "currency": "EURC", ...}`.
  2. Plătește suma afișată.
- **Rezultat așteptat:** Clientul trimite exact 1,00 EURC (sumă în euro plătită în EURC = fără conversie). Răspunsul are `amount_currency: "EUR"` și `requested_amount: 1`. Prin router: taxa separată on-chain. Direct: suma cu 4 zecimale (decalaj unic), plată integrală la tine, intrare „Fee owed on a payment” în istoricul soldului de taxe. Webhook-ul are `amount_currency: "EUR"`, `requested_amount: 1`.
- **Unde verific:** Pagina de plată; Dashboard > Payments; istoricul soldului de taxe.
- **Automatizat de:** `db.rail.base.EURC`, `tests/eurc.test.ts`.

#### TC-RAIL-04 — ETH on Base [cost] (P2)
- **Scop:** ETH nativ pe Base se plătește direct la comerciant și se potrivește după hash.
- **Precondiții:** ETH pe Base în portofel.
- **Pași:**
  1. P-RAIL 1 sau 2 cu `base` / `ETH`, 1,00 USD.
  2. Varianta A: fila „1-Click Web3 Wallet”, butonul de plată.
  3. Varianta B (factură nouă): fila „QR / Direct Wallet Transfer”, bifează „I confirm I am sending ETH on Base Mainnet.”, trimite manual suma exactă, apoi lipește hash-ul în „Optional Transaction Identifier” și apasă „Verify TxHash”.
- **Rezultat așteptat:** Suma are 8 zecimale. Avertismentul spune că plata din portofel prin buton se potrivește automat, iar după QR sau exchange trebuie lipit hash-ul („without it the payment cannot be matched to this invoice”). Ambele variante ajung „Paid” după 2 confirmări; plata ajunge integral la tine; soldul de taxe crește cu 0,5% din valoare.
- **Unde verific:** Pagina de plată; basescan.org; istoricul soldului de taxe.
- **Automatizat de:** `db.rail.base.ETH`, `e2e:native` (fork).

#### TC-RAIL-05 — USDC on Polygon [cost] (P2)
- **Scop:** Router pe Polygon.
- **Precondiții:** USDC și POL (gaz) pe Polygon; router Polygon configurat.
- **Pași:**
  1. P-RAIL cu `polygon` / `USDC`; plătește prin „1-Click Web3 Wallet”.
- **Rezultat așteptat:** „Paid” după 3 confirmări; taxa separată de router; avertismentul cere „a little POL” pentru gaz.
- **Unde verific:** polygonscan.com.
- **Automatizat de:** `db.rail.polygon.USDC`.

#### TC-RAIL-06 — USDT on Polygon [cost] (P3)
- **Scop:** USDT pe Polygon prin router.
- **Precondiții:** Ca TC-RAIL-05, cu USDT.
- **Pași:**
  1. P-RAIL cu `polygon` / `USDT`.
- **Rezultat așteptat:** Ca la TC-RAIL-05.
- **Unde verific:** polygonscan.com.
- **Automatizat de:** `db.rail.polygon.USDT`.

#### TC-RAIL-07 — POL on Polygon [cost] (P3)
- **Scop:** POL nativ, direct la comerciant, potrivit după hash.
- **Precondiții:** POL în portofel.
- **Pași:**
  1. P-RAIL cu `polygon` / `POL`; plătește prin buton, apoi o a doua factură prin QR + „Verify TxHash”.
- **Rezultat așteptat:** Ca la TC-RAIL-04, cu 3 confirmări; taxa pe soldul de taxe.
- **Unde verific:** polygonscan.com; istoricul soldului de taxe.
- **Automatizat de:** `db.rail.polygon.POL`, `e2e:native`.

#### TC-RAIL-08 — USDC on Arbitrum One [cost] (P3)
- **Scop:** Router pe Arbitrum.
- **Precondiții:** USDC și ETH pe Arbitrum; router Arbitrum configurat.
- **Pași:**
  1. P-RAIL cu `arbitrum` / `USDC`.
- **Rezultat așteptat:** „Paid” după 2 confirmări; taxa separată de router.
- **Unde verific:** arbiscan.io.
- **Automatizat de:** `db.rail.arbitrum.USDC`.

#### TC-RAIL-09 — USDT on Arbitrum One [cost] (P3)
- **Scop:** USDT pe Arbitrum prin router.
- **Precondiții:** Ca TC-RAIL-08, cu USDT.
- **Pași:**
  1. P-RAIL cu `arbitrum` / `USDT`.
- **Rezultat așteptat:** Ca la TC-RAIL-08.
- **Unde verific:** arbiscan.io.
- **Automatizat de:** `db.rail.arbitrum.USDT`.

#### TC-RAIL-10 — ETH on Arbitrum One [cost] (P3)
- **Scop:** ETH nativ pe Arbitrum.
- **Precondiții:** ETH pe Arbitrum.
- **Pași:**
  1. P-RAIL cu `arbitrum` / `ETH`; buton, apoi QR + hash.
- **Rezultat așteptat:** Ca la TC-RAIL-04, pe Arbitrum (2 confirmări).
- **Unde verific:** arbiscan.io.
- **Automatizat de:** `db.rail.arbitrum.ETH`, `e2e:native`.

#### TC-RAIL-11 — USDC on BNB Smart Chain [cost] (P3)
- **Scop:** Router pe BNB Smart Chain, cu token de 18 zecimale.
- **Precondiții:** USDC (Binance-Peg) și BNB pe BSC; router BSC configurat.
- **Pași:**
  1. P-RAIL cu `bsc` / `USDC`.
- **Rezultat așteptat:** `token_decimals: 18` în instrucțiuni; suma afișată „1.00”; „Paid” după 3 confirmări; taxa separată.
- **Unde verific:** bscscan.com.
- **Automatizat de:** `db.rail.bsc.USDC`, `external.tokens.bsc`.

#### TC-RAIL-12 — USDT on BNB Smart Chain [cost] (P3)
- **Scop:** USDT (BSC-USD) prin router.
- **Precondiții:** Ca TC-RAIL-11, cu USDT.
- **Pași:**
  1. P-RAIL cu `bsc` / `USDT`.
- **Rezultat așteptat:** Ca la TC-RAIL-11.
- **Unde verific:** bscscan.com.
- **Automatizat de:** `db.rail.bsc.USDT`.

#### TC-RAIL-13 — BNB on BNB Smart Chain [cost] (P3)
- **Scop:** BNB nativ.
- **Precondiții:** BNB în portofel.
- **Pași:**
  1. P-RAIL cu `bsc` / `BNB`; buton, apoi QR + hash.
- **Rezultat așteptat:** Ca la TC-RAIL-04, cu 3 confirmări; taxa pe sold.
- **Unde verific:** bscscan.com.
- **Automatizat de:** `db.rail.bsc.BNB`, `e2e:native`.

#### TC-RAIL-14 — USDC on Solana [cost] (P1)
- **Scop:** A doua plată recomandată pentru testul de 1 USD: împărțirea taxei în aceeași tranzacție Solana.
- **Precondiții:** Adresă Solana pe magazin; portofel de taxe Solana setat de admin; Phantom sau Solflare cu USDC și puțin SOL.
- **Pași:**
  1. P-RAIL cu `solana` / `USDC`, 1,00 USD.
  2. Fila „Phantom / Solflare”: apasă butonul de plată, confirmă în portofel.
  3. A doua factură: fila „Solana Pay QR / Tx”, scanează cu portofelul mobil și plătește.
  4. A treia factură: plătește de pe un exchange, apoi lipește semnătura în „Already sent? Paste Base58 Solana transaction signature” și apasă „Verify Signature”.
- **Rezultat așteptat:** Pașii afișați: „Connecting Phantom / Solflare...”, „Fetching latest Solana blockhash...”, „Confirm atomic transaction in wallet...”, „Verifying Solana confirmation...”. „Paid” la nivelul „confirmed” (1). Pe solscan: aceeași tranzacție are transferul către tine și transferul de 0,5% către trezoreria Solana. Plata de pe exchange: fără al doilea transfer, deci integral la tine și taxa pe sold (dacă se potrivește după semnătură).
- **Unde verific:** solscan.io/tx/<semnătură>.
- **Automatizat de:** `db.rail.solana.USDC`, `e2e:solana`, `tests/solana-binding.test.ts`.

#### TC-RAIL-15 — USDT on Solana [cost] (P3)
- **Scop:** USDT SPL cu împărțirea taxei.
- **Precondiții:** Ca TC-RAIL-14, cu USDT.
- **Pași:**
  1. P-RAIL cu `solana` / `USDT`; fila „Phantom / Solflare”.
- **Rezultat așteptat:** Ca la TC-RAIL-14.
- **Unde verific:** solscan.io.
- **Automatizat de:** `db.rail.solana.USDT`.

#### TC-RAIL-16 — EURC on Solana [cost] (P3)
- **Scop:** EURC SPL; factură în euro plătită exact în EURC.
- **Precondiții:** EURC pe Solana.
- **Pași:**
  1. P-RAIL 2 cu `amount_currency: "EUR"`, `solana` / `EURC`.
- **Rezultat așteptat:** Clientul trimite exact suma în euro; webhook cu `amount_currency: "EUR"`.
- **Unde verific:** solscan.io.
- **Automatizat de:** `db.rail.solana.EURC`, `tests/eurc.test.ts`, `e2e:eurc`.

#### TC-RAIL-17 — SOL on Solana [cost] (P3)
- **Scop:** SOL nativ cu 9 zecimale.
- **Precondiții:** SOL în portofel.
- **Pași:**
  1. P-RAIL cu `solana` / `SOL`; fila „Phantom / Solflare”.
- **Rezultat așteptat:** Suma cu 9 zecimale („Native SOL (9 decimals)”), „Paid” după confirmare. Dacă taxa în SOL ar fi sub minimul de existență al unui cont (aproximativ 0,00089 SOL), taxa se înregistrează pe sold în loc să ajungă în trezorerie.
- **Unde verific:** solscan.io.
- **Automatizat de:** `db.rail.solana.SOL`.

#### TC-RAIL-18 — Bitcoin (BTC) [cost] (P1)
- **Scop:** Plata BTC directă la comerciant, cu detectare în mempool și confirmare în bloc.
- **Precondiții:** Adresă Bitcoin pe magazin; portofel BTC; cel puțin 5 USD în BTC plus taxa rețelei.
- **Pași:**
  1. P-RAIL cu `bitcoin` / `BTC`, 5,00 USD.
  2. Bifează „I confirm I am sending BTC on Bitcoin Mainnet.”, scanează QR-ul sau copiază adresa și suma exactă (8 zecimale).
  3. Trimite exact suma afișată (taxa portofelului se adaugă peste).
  4. Pe o a doua factură trimite plata și lipește TXID-ul în „Optional Transaction Identifier”, apoi „Verify TXID”.
- **Rezultat așteptat:** Suma are 8 zecimale și un decalaj unic de 1-999 sats. După difuzare: „In Mempool (0/1)” și „Detected in the Bitcoin mempool — waiting for 1 block confirmation”; Telegram trimite „payment seen” dacă e activ. După un bloc: „Paid”. Plata ajunge integral la tine; soldul de taxe crește cu 0,5%. Fără ca pagina să fie deschisă, plata e găsită de sweep în 15-30 de minute.
- **Unde verific:** mempool.space/tx/<txid>; Dashboard > Payments; istoricul soldului de taxe.
- **Automatizat de:** `db.rail.bitcoin.BTC`, `e2e:flow` (fork), `tests/payment-replay-rules.test.ts`.

#### TC-RAIL-19 — Litecoin (LTC) [cost] (P2)
- **Scop:** Plata LTC directă, 2 confirmări.
- **Precondiții:** Adresă Litecoin; portofel LTC.
- **Pași:**
  1. P-RAIL cu `litecoin` / `LTC`, 1,00 USD; plătește prin QR cu suma exactă.
- **Rezultat așteptat:** 8 zecimale cu decalaj unic de 1-999 litoshi; „In Mempool (0/2)”, apoi „Paid” după 2 blocuri (aproximativ 5 minute); taxa pe sold.
- **Unde verific:** litecoinspace.org/tx/<txid>.
- **Automatizat de:** `db.rail.litecoin.LTC`, `e2e:alt`, `tests/alt-chains.test.ts`.

#### TC-RAIL-20 — Dogecoin (DOGE) [cost] (P2)
- **Scop:** Plata DOGE directă, 6 confirmări.
- **Precondiții:** Adresă Dogecoin; portofel DOGE; suma de cel puțin 1 DOGE.
- **Pași:**
  1. P-RAIL cu `dogecoin` / `DOGE`, 1,00 USD (sau mai mult dacă 1 USD < 1 DOGE).
  2. Plătește prin QR.
- **Rezultat așteptat:** „In Mempool (0/6)”, apoi „Paid” după 6 blocuri (aproximativ 6 minute); taxa pe sold. Sub 1 DOGE factura e refuzată (TC-INV-17).
- **Unde verific:** dogechain.com/tx/<txid>.
- **Automatizat de:** `db.rail.dogecoin.DOGE`, `e2e:alt`.

#### TC-RAIL-21 — USDT on TRON (TRC-20) [cost] (P1)
- **Scop:** USDT pe TRON, direct la comerciant, inclusiv plata de pe exchange.
- **Precondiții:** Adresă TRON; TronLink cu USDT și TRX (energie) sau un exchange cu retragere TRC20.
- **Pași:**
  1. P-RAIL cu `tron` / `USDT`, 1,00 USD.
  2. Bifează confirmarea rețelei, trimite exact suma cu 4 zecimale.
  3. Pe a doua factură trimite de pe exchange (rețeaua „TRC20”) și, dacă nu e găsită în 2 minute, lipește TXID-ul și apasă „Verify Transaction”.
- **Rezultat așteptat:** Suma are 4 zecimale (de ex. 1.0037). Avertismentul: „Exchanges label this network TRC20 or TRON. The payment is confirmed about a minute after it is sent...” și „Keep some TRX (or energy) in the sending wallet...”. Nu există etapa „Confirming”: factura trece direct în „Paid” după finalitate (aproximativ 1 minut). Taxa pe sold.
- **Unde verific:** tronscan.org/#/transaction/<txid>.
- **Automatizat de:** `db.rail.tron.USDT`, `external.tron.usdt`, `e2e:alt`.

#### TC-RAIL-22 — TRON (TRX) [cost] (P3)
- **Scop:** TRX nativ.
- **Precondiții:** TRX în portofel (cel puțin 1 TRX).
- **Pași:**
  1. P-RAIL cu `tron` / `TRX`.
- **Rezultat așteptat:** 6 zecimale cu decalaj unic în sun; „Paid” după finalitate; taxa pe sold.
- **Unde verific:** tronscan.org.
- **Automatizat de:** `db.rail.tron.TRX`, `e2e:alt`.

### 5.3 Crearea facturilor, validare și reguli

#### TC-INV-01 — Factură din dashboard cu alegerea clientului (P1)
- **Scop:** Un „Invoice link” fără rețea și monedă lasă clientul să aleagă dintre metodele active.
- **Precondiții:** Magazin cu mai multe rețele active.
- **Pași:**
  1. Dashboard > „Payment links” > „One-off invoice links”: „Fixed Price”, „Invoice amount (USD) *” = 1, „Network” = „Customer chooses (universal checkout)”, „Coin” = „Any coin (customer chooses)”. Apasă „Create invoice link”.
- **Rezultat așteptat:** „Invoice link ready”, eticheta „Network and coin chosen by the customer”, „Expires <data> UTC”. Linkul `/pay/<id>` arată pașii „1. Choose a network” și „2. Choose a coin on <rețea>”.
- **Unde verific:** Dashboard; `/pay/<id>`.
- **Automatizat de:** `db.customer-choice`, `tests/universal-checkout.test.ts`.

#### TC-INV-02 — Factură API cu alegerea clientului (P1)
- **Scop:** Fără `network` și `currency`, API-ul creează o factură cu alegerea clientului și listează perechile oferite.
- **Precondiții:** Cheia API a magazinului.
- **Pași:**
  1. Rulează exemplul „curl” din `/docs` cu `amount` 1.00, `amount_currency` „USD”, `order_id` „QA-CHOICE-1”, `description`, `callback_url`, `success_url`, `metadata`.
- **Rezultat așteptat:** HTTP 201 cu `checkout_mode: "customer_selects_rail"`, `customer_choice.network: null`, `customer_choice.currency: null`, `customer_choice.offered` = exact metodele active ale magazinului (niciodată `base_sepolia`), `payment_instructions: null`, `expires_at` la 30 de minute (implicit), `base_amount`, `amount_currency`, `requested_amount`.
- **Unde verific:** Răspunsul JSON.
- **Automatizat de:** `db.customer-choice.api`, `static.coverage.customer-rails`.

#### TC-INV-03 — Factură API cu pereche fixă (P1)
- **Scop:** Cu `network` + `currency`, răspunsul conține toate instrucțiunile de plată.
- **Precondiții:** Ca mai sus.
- **Pași:**
  1. Rulează al doilea exemplu curl din `/docs` (`network: "base"`, `currency: "USDC"`).
- **Rezultat așteptat:** HTTP 201, `checkout_mode: "fixed"`, `payment_instructions` cu `settlement_mode`, `payment_family: "evm"`, `network_name: "Base Mainnet"`, `chain_id: 8453`, `token_address`, `token_decimals: 6`, `pay_amount`, `pay_amount_units`, `fee_percent`, `fee_amount`, `merchant_amount`, `merchant_wallet`, `router_address`, `invoice_bytes32`.
- **Unde verific:** Răspunsul JSON.
- **Automatizat de:** `db.rail.base.USDC`, `db.idempotent.api`.

#### TC-INV-04 — Autentificarea API (P1)
- **Scop:** Doar o cheie validă de magazin activ poate crea facturi.
- **Precondiții:** Cheia unui magazin activ și a unuia al unui cont blocat.
- **Pași:**
  1. `POST /api/v1/invoices` fără `X-Payvify-Key`.
  2. Cu `X-Payvify-Key: abc` (nu începe cu `pvf_live_`).
  3. Cu `pvf_live_` + caractere inventate.
  4. Cu cheia magazinului lui `qa_merchant_ban` (după ban).
- **Rezultat așteptat:** 1-2: HTTP 401 „Missing or invalid X-Payvify-Key header. Provide your Merchant Store API Key (pvf_live_...).” 3: HTTP 401 „Invalid X-Payvify-Key.” și evenimentul `INVALID_MERCHANT_API_KEY` în jurnalul de securitate. 4: HTTP 403 „Merchant account is suspended or inactive.”
- **Unde verific:** Răspunsul HTTP.
- **Automatizat de:** `db.api.auth`, `static.route-guards.v1`, `http.api.unauthenticated`.

#### TC-INV-05 — Validarea cererii API (P1)
- **Scop:** Câmpurile greșite sunt refuzate cu 400 și mesaje clare.
- **Precondiții:** Cheie validă.
- **Pași:**
  1. Corp care nu e JSON.
  2. `"amount": "1.00"` (șir).
  3. `"order_id": 123` (număr).
  4. `"network": "polygon", "currency": "ETH"`.
  5. `"network": "base_sepolia", "currency": "USDC"`.
  6. `metadata` mai mare de 4000 de caractere.
  7. `"callback_url": "http://localhost/hook"`.
  8. `"description"` de 300 de caractere.
- **Rezultat așteptat:** 1: 400 „Invalid JSON payload.” 2-4, 7, 8: 400 cu `error: "Validation failed"` și `issues` pe câmp (de ex. `"currency": ["ETH is not supported on Polygon Mainnet. Supported: USDC, USDT, POL."]`; callback: „The callback URL must be a public internet host name.”). 5: 400, testnetul este refuzat (fie la validare, fie cu „Testnet invoices are disabled in current configuration.”). 6: 400 „metadata is larger than 4000 characters” (niciodată tăiat).
- **Unde verific:** Răspunsul HTTP.
- **Automatizat de:** `db.api.validation`, `tests/request-schemas.test.ts`.

#### TC-INV-06 — Limita de rată la creare (P2)
- **Scop:** Peste 120 de cereri pe minut de pe un IP primesc 429 cu `Retry-After`.
- **Precondiții:** Script care trimite 121 de cereri (pot fi invalide).
- **Pași:**
  1. Trimite 121 de cereri `POST /api/v1/invoices` într-un minut.
- **Rezultat așteptat:** A 121-a: HTTP 429 „Rate limit exceeded. Try again shortly.” cu antet `Retry-After` (secunde).
- **Unde verific:** Răspunsul HTTP.
- **Automatizat de:** `db.api.rate-limit`.

#### TC-INV-07 — Citirea unei facturi fără cheie (polling) (P1)
- **Scop:** `GET /api/v1/invoices/{invoice_id}` merge fără cheie, verifică blockchain-ul și are limită de rată.
- **Precondiții:** O factură existentă.
- **Pași:**
  1. `curl https://payvify.io/api/v1/invoices/<id>`.
  2. `curl https://payvify.io/api/v1/invoices/inv_00000000000000000000`.
  3. 181 de cereri într-un minut de pe același IP.
- **Rezultat așteptat:** 1: 200 cu `status`, `checkout_mode`, `rail_selected`, `base_amount`, `amount_currency`, `requested_amount`, `pay_amount`, `currency`, `network`, `tx_hash`, `paid_at`, `expires_at` (și câmpurile de lanț după alegerea monedei). 2: 404 `{"error": "Invoice not found."}`. 3: 429 „Polling rate limit exceeded.” (180/minut).
- **Unde verific:** Răspunsul JSON.
- **Automatizat de:** `static.route-guards.v1` (limita înainte de orice citire).

#### TC-INV-08 — Idempotență: aceeași cerere întreagă (P1)
- **Scop:** Repetarea exactă a unei cereri cât timp factura e deschisă returnează aceeași factură cu HTTP 200.
- **Precondiții:** Cheie validă.
- **Pași:**
  1. Trimite cererea A: `order_id` „QA-IDEM-1”, `amount` 1.00, `amount_currency` „USD”, `network` „base”, `currency` „USDC”, `callback_url`, `success_url`, `description` „Test”, `metadata` `{"k": "v"}`.
  2. Trimite exact aceeași cerere încă o dată, cât timp prima factură e deschisă (fereastra facturii, implicit 30 de minute).
- **Rezultat așteptat:** 1: HTTP 201. 2: HTTP 200 cu același `invoice_id`. Aceeași regulă se aplică pentru alegerea clientului (aceleași filtre de rețea/monedă).
- **Unde verific:** Răspunsuri; Dashboard > Payments (o singură factură „QA-IDEM-1”).
- **Automatizat de:** `db.idempotent.create`, `db.idempotent.api`.

#### TC-INV-09 — Idempotență: orice câmp diferit creează altă factură (P1)
- **Scop:** HTTP 200 se întoarce doar când TOATĂ cererea se potrivește; altfel se creează o factură nouă.
- **Precondiții:** Factura A din TC-INV-08 încă deschisă.
- **Pași:**
  1. Repetă cererea A schimbând pe rând câte un singur câmp: `amount` (2.00), `amount_currency` („EUR”), `currency` („USDT”), `callback_url`, `success_url`, `description`, `metadata` (`{"k": "w"}`).
- **Rezultat așteptat:** Fiecare variantă: HTTP 201 cu un `invoice_id` nou. Doar cererea identică (TC-INV-08) primește 200.
- **Unde verific:** Răspunsuri; Dashboard > Payments.
- **Automatizat de:** `db.idempotent.create` (pentru sumă și pereche); restul manual.

#### TC-INV-10 — Idempotență: factura anterioară expirată sau în confirmare (P2)
- **Scop:** O factură expirată sau aflată în `confirming` nu este refolosită.
- **Precondiții:** O factură „QA-IDEM-2” expirată; una „QA-IDEM-3” în `confirming`.
- **Pași:**
  1. Repetă exact cererile acelor facturi.
- **Rezultat așteptat:** HTTP 201 cu facturi noi în ambele cazuri.
- **Unde verific:** Răspunsuri.
- **Automatizat de:** `db.idempotent.create`.

#### TC-INV-11 — Cereri identice simultane (P2)
- **Scop:** Două cereri identice trimise în aceeași clipă produc o singură factură.
- **Precondiții:** Script care trimite două cereri în paralel.
- **Pași:**
  1. Trimite în paralel două cereri identice cu `order_id` nou.
- **Rezultat așteptat:** Una primește 201, cealaltă 200 cu același `invoice_id`.
- **Unde verific:** Răspunsuri.
- **Automatizat de:** `tests/unique-amounts.test.ts` (curse pierdute și reîncercări).

#### TC-INV-12 — Limitele globale de sumă (P1)
- **Scop:** Factura trebuie să fie între minimul (0,50 USD implicit) și maximul (1.000.000 USD implicit) platformei.
- **Precondiții:** Limitele implicite (Admin > Kill-Switches & Fees).
- **Pași:**
  1. Creează o factură de 0,49 USD.
  2. Creează una de 1.000.001 USD.
  3. În generatorul „Invoice link” încearcă 0,40.
- **Rezultat așteptat:** 400 cu motivul (sub minim / peste maxim). Câmpul din dashboard are minimul 0,50.
- **Unde verific:** Răspuns; formular.
- **Automatizat de:** `db.rails.limits` (parțial), `tests/rail-controls.test.ts`.

#### TC-INV-13 — Limitele per monedă (P1)
- **Scop:** Limitele setate de admin pe o pereche refuză sumele din afară.
- **Precondiții:** Admin: BTC minim 10 USD, USDC on Base maxim 100 USD (TC-ADM-14).
- **Pași:**
  1. Factură BTC de 5 USD.
  2. Factură USDC on Base de 150 USD.
  3. Factură cu alegerea clientului de 150 USD pe un magazin care are doar Base (USDC/USDT/EURC/ETH) cu toate limitate la 100.
- **Rezultat așteptat:** 1: 400 `AMOUNT_BELOW_RAIL_MINIMUM` („This amount is below the $10.00 minimum for BTC on Bitcoin Mainnet.”). 2: 400 `AMOUNT_ABOVE_RAIL_MAXIMUM`. 3: 400 `AMOUNT_OUTSIDE_RAIL_LIMITS`. Pe checkout-ul cu alegere, monedele din afara limitelor apar „Not available for this amount”. Readu limitele după test.
- **Unde verific:** Răspunsuri; `/pay/<id>`.
- **Automatizat de:** `db.rails.limits`, `tests/rail-controls.test.ts`.

#### TC-INV-14 — Sumă sub minimul monedei (P2)
- **Scop:** O sumă prea mică pentru o monedă este refuzată, nu rotunjită în sus.
- **Precondiții:** Prețul DOGE sub 0,60 USD.
- **Pași:**
  1. Factură DOGE de 0,50 USD.
- **Rezultat așteptat:** 400 `AMOUNT_BELOW_COIN_MINIMUM` cu „This amount is too small to pay in DOGE (minimum 1 DOGE ...)”.
- **Unde verific:** Răspuns.
- **Automatizat de:** `tests/unique-amounts.test.ts` (minimele).

#### TC-INV-15 — Monedă pusă pe pauză (P1)
- **Scop:** O monedă oprită de admin este refuzată cu 503 și nu este oferită clienților.
- **Precondiții:** Admin: oprește TRX pe TRON.
- **Pași:**
  1. Factură API `tron` / `TRX`.
  2. Factură cu alegerea clientului; deschide `/pay/<id>`, alege TRON.
- **Rezultat așteptat:** 1: HTTP 503 `COIN_PAUSED` „TRX on TRON Mainnet is paused by the platform. Choose another coin.” 2: TRX nu este oferit (sau apare indisponibil); USDT pe TRON merge. Facturile TRX create înainte de pauză se verifică și se decontează în continuare.
- **Unde verific:** Răspuns; `/pay/<id>`.
- **Automatizat de:** `db.rails.coin-paused`.

#### TC-INV-16 — Rețea pusă pe pauză (P1)
- **Scop:** O rețea oprită refuză facturi noi cu 503.
- **Precondiții:** Admin: Kill-Switches & Fees, oprește „Dogecoin Mainnet” (TC-ADM-26) sau Networks & Coins (TC-ADM-12).
- **Pași:**
  1. Factură API `dogecoin` / `DOGE`.
- **Rezultat așteptat:** HTTP 503 `CHAIN_PAUSED` („Payments on Dogecoin Mainnet are paused at the moment. ...”). Readu comutatorul.
- **Unde verific:** Răspuns.
- **Automatizat de:** `db.rails.coin-paused` (logica comună), `tests/rail-controls.test.ts`.

#### TC-INV-17 — Checkout oprit global (mentenanță) (P1)
- **Scop:** Pauza globală refuză orice factură nouă cu 503 și mesajul setat.
- **Precondiții:** Admin: „GLOBAL CHECKOUT PAUSED (HTTP 503)” (TC-ADM-25) cu un mesaj de test.
- **Pași:**
  1. Factură API pe orice pereche; factură din dashboard; plată pe `/@username`.
- **Rezultat așteptat:** HTTP 503 `CHECKOUT_PAUSED` cu mesajul setat. Facturile existente se verifică în continuare. Readu imediat comutatorul.
- **Unde verific:** Răspunsuri.
- **Automatizat de:** `tests/rail-controls.test.ts` (parțial).

#### TC-INV-18 — Lipsă adresă de plată pe rețea (P2)
- **Scop:** O factură pe o rețea fără adresă este refuzată.
- **Precondiții:** Magazin fără adresă Litecoin.
- **Pași:**
  1. Factură API `litecoin` / `LTC`.
  2. În generatorul „Invoice link” alege „Litecoin (LTC)”.
- **Rezultat așteptat:** 1: 400 cu motivul (fără adresă pentru rețea). 2: textul „Add your Litecoin payout address first:” cu linkul „Payout wallets” sau butonul „Configure Litecoin wallet”.
- **Unde verific:** Răspuns; formular.
- **Automatizat de:** `tests/universal-checkout.test.ts`.

#### TC-INV-19 — Factură în EUR plătită în EURC [cost] (P2)
- **Scop:** O sumă în euro plătită în EURC cere exact acel număr de EURC.
- **Precondiții:** EURC pe Base sau Solana.
- **Pași:**
  1. Factură API cu `amount_currency: "EUR"`, fără monedă (alegerea clientului), 1,00.
  2. Pe `/pay/<id>` alege EURC.
- **Rezultat așteptat:** Suma cerută = 1,00 EURC exact. Pe checkout apare suma în euro. Webhook: `amount_currency: "EUR"`, `requested_amount: 1`, `base_amount` = valoarea în USD.
- **Unde verific:** `/pay/<id>`; webhook.
- **Automatizat de:** `tests/eurc.test.ts`, `e2e:eurc`.

#### TC-INV-20 — Factură în EUR plătită în altă monedă [cost] (P2)
- **Scop:** Orice altă combinație se convertește la cursul live EUR/USD.
- **Precondiții:** USDC.
- **Pași:**
  1. Factură API `amount_currency: "EUR"`, `amount: 1.00`, `network: "base"`, `currency: "USDC"`.
  2. Factură cu alegerea clientului în EUR; alege USDC pe Solana.
- **Rezultat așteptat:** Suma în USDC = 1 EUR convertit la cursul live (fixat la creare pentru factura fixă, la alegerea monedei pentru cea cu alegere). Fără curs disponibil: 503 `PRICE_UNAVAILABLE`.
- **Unde verific:** Răspuns; `/pay/<id>`.
- **Automatizat de:** `tests/eurc.test.ts`, `external.price.EUR`.

#### TC-INV-21 — Factură cu sumă deschisă (P2)
- **Scop:** Clientul introduce suma; linkul stă deschis 30 de zile, iar fereastra de plată începe la introducerea sumei.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Generatorul „Invoice link”, fila „Client Enters Amount” (sau API `allow_open_amount: true`, fără `amount`), creează linkul.
  2. Deschide-l: „Enter Payment Amount”, câmpul „Payment Amount in USD”, încearcă 0,40, apoi 1,00 și apasă „Confirm Amount & Continue to Payment”.
- **Rezultat așteptat:** Generatorul arată „Open-amount link” și „Open until <data> UTC” (30 de zile). La 0,40 (sub minimul din setări, implicit 0,50 USD): „Enter a valid amount of at least $0.50 USD.” (mesajul numește minimul în vigoare). După confirmare apar instrucțiunile și numărătoarea inversă a ferestrei de plată (implicit 30 de minute). În dashboard timeline-ul arată „Waiting for the customer to enter the amount”, apoi „Amount entered by the customer”.
- **Unde verific:** `/pay/<id>`; Dashboard > Payments > detaliu.
- **Automatizat de:** `tests/invoice-window.test.ts`.

#### TC-INV-22 — Expirarea facturii (P1)
- **Scop:** După fereastra de plată (30 de minute implicit) factura expiră, fără webhook.
- **Precondiții:** O factură nouă neplătită.
- **Pași:**
  1. Așteaptă 31 de minute (sau setează temporar fereastra la 5 minute în Admin > Kill-Switches & Fees, „Invoice Expiry Window (Minutes)”).
  2. Reîncarcă `/pay/<id>`.
- **Rezultat așteptat:** Pagina arată „Invoice Window Expired” și „This payment window has closed. Generate a fresh invoice to continue.” Pentru o factură cu alegere: „This invoice has expired without a payment. Ask <magazin> for a new one.” Statusul devine „Expired” în dashboard și nu se trimite niciun webhook. Readu fereastra.
- **Unde verific:** `/pay/<id>`; Dashboard > Payments; Dashboard > Webhooks (nimic nou).
- **Automatizat de:** `tests/invoice-window.test.ts`.

#### TC-INV-23 — Plată întârziată pe o factură expirată [cost] (P1)
- **Scop:** În 26 de ore după expirare, o plată care aparține dovedit facturii (hash trimis sau referință Solana) o decontează și trimite `invoice.paid`.
- **Precondiții:** O factură USDC on Base expirată.
- **Pași:**
  1. Plătește suma exactă după expirare (prin QR / transfer).
  2. Pe pagina expirată completează „Already paid this invoice? Paste your transaction hash and we will check it on-chain.” și apasă „Check payment”.
- **Rezultat așteptat:** Factura devine „Paid”; se trimite `invoice.paid`. După 26 de ore aceeași acțiune nu mai decontează factura.
- **Unde verific:** `/pay/<id>`; Dashboard > Payments.
- **Automatizat de:** `tests/invoice-window.test.ts`, `tests/payment-replay-rules.test.ts`.

#### TC-INV-24 — Plată insuficientă [cost] (P1)
- **Scop:** O plată mai mică nu marchează niciodată factura plătită.
- **Precondiții:** O factură TRON USDT de 1 USD.
- **Pași:**
  1. Trimite 0,90 USDT la adresa afișată.
  2. Lipește TXID-ul și apasă „Verify Transaction”.
- **Rezultat așteptat:** Factura rămâne „Pending” și apoi expiră; verificarea răspunde că tranzacția nu plătește factura. Banii trimiși sunt deja în portofelul tău; rambursarea o faci tu.
- **Unde verific:** `/pay/<id>`; Dashboard > Payments.
- **Automatizat de:** `tests/amount-correctness.test.ts`.

#### TC-INV-25 — Plată mai mare decât suma [cost] (P2)
- **Scop:** O plată mai mare, trimisă cu hash-ul ei, decontează factura; diferența rămâne la comerciant.
- **Precondiții:** O factură LTC.
- **Pași:**
  1. Trimite cu 10% mai mult decât suma.
  2. Așteaptă 2 minute fără să lipești TXID-ul; apoi lipește TXID-ul și apasă „Verify TXID”.
- **Rezultat așteptat:** Scanarea automată a adresei cere suma exactă, deci nu potrivește singură plata; cu TXID-ul trimis factura devine „Paid”. Payvify nu returnează diferența; nu există status „overpaid”.
- **Unde verific:** `/pay/<id>`; litecoinspace.org.
- **Automatizat de:** `tests/payment-replay-rules.test.ts` (regulile de potrivire).

#### TC-INV-26 — Rețea sau monedă greșită [cost] (P1)
- **Scop:** O plată pe altă rețea sau în alt token nu este creditată.
- **Precondiții:** O factură USDC on Polygon.
- **Pași:**
  1. Trimite USDC pe Base la aceeași adresă 0x.
  2. Lipește hash-ul Base pe pagina facturii Polygon.
- **Rezultat așteptat:** Factura nu devine plătită; verificarea poate răspunde `WRONG_NETWORK`. Avertismentul din pagină a spus „A payment sent on another network ... cannot be credited to this invoice and may be lost.”
- **Unde verific:** `/pay/<id>`.
- **Automatizat de:** `tests/checkout-safety.test.ts`.

#### TC-INV-27 — O tranzacție nu poate plăti două facturi (P1)
- **Scop:** Hash-ul unei plăți deja folosite este refuzat pentru o altă factură.
- **Precondiții:** O factură plătită (de ex. din TC-RAIL-01) și una nouă cu aceeași sumă.
- **Pași:**
  1. Pe factura nouă lipește hash-ul plății vechi.
- **Rezultat așteptat:** Refuz cu `TX_REPLAY_REJECTED`; factura nouă rămâne neplătită.
- **Unde verific:** `/pay/<id>`; DevTools > Network (răspunsul `/api/verify-payment`).
- **Automatizat de:** `db.settle.once`, `tests/payment-replay-rules.test.ts`.

#### TC-INV-28 — Erorile `/api/verify-payment` (P2)
- **Scop:** Endpoint-ul de verificare a hash-ului refuză cererile greșite și are limită de rată.
- **Precondiții:** O factură deschisă și una plătită.
- **Pași:**
  1. Trimite un hash malformat; un hash de pe altă rețea; un hash pentru o factură deja plătită.
  2. 61 de cereri într-un minut.
- **Rezultat așteptat:** `MALFORMED_TX_HASH`, `WRONG_NETWORK`, `INVOICE_ALREADY_PAID`; a 61-a cerere: 429 „Verification rate limit exceeded. Please wait before retrying.” În interfață: „Enter a valid 66-character 0x transaction hash.”, „Enter a valid 64-character hexadecimal Bitcoin TXID.” sau „Enter a valid Base58 Solana transaction signature.”
- **Unde verific:** DevTools > Network.
- **Automatizat de:** `static.route-guards.public` (limita).

#### TC-INV-29 — Siguranța paginii de plată (P1)
- **Scop:** Pagina de plată previne greșelile de rețea și arată clar suma.
- **Precondiții:** O factură BTC și una USDC on Base.
- **Pași:**
  1. Pe factura BTC încearcă să vezi adresa înainte de a bifa confirmarea.
  2. Bifează „I confirm I am sending BTC on Bitcoin Mainnet.” și reîncarcă pagina.
  3. Folosește „Copy Address” și „Copy Exact Amount”.
  4. În „Show equivalent in” alege o monedă locală.
- **Rezultat așteptat:** Înainte de bifare detaliile sunt estompate cu „Tick the confirmation above to show the payment details.”; bifarea se păstrează la reîncărcare în aceeași sesiune. Copierea pune exact adresa și suma. Echivalentul local apare cu „Converted at a live market rate for information only.”
- **Unde verific:** `/pay/<id>`.
- **Automatizat de:** `tests/checkout-safety.test.ts`.

#### TC-INV-30 — Checkout cu alegerea clientului: schimbarea alegerii (P1)
- **Scop:** Clientul poate schimba rețeaua și moneda până plătește, cu limită.
- **Precondiții:** O factură cu alegere.
- **Pași:**
  1. Alege o rețea și o monedă; pe pagina următoare apasă „Change network or coin” și confirmă dialogul.
  2. Alege altă pereche.
  3. Schimbă de 13 ori într-o oră.
- **Rezultat așteptat:** Dialogul avertizează: „Change the network or coin? Only do this if you have not sent a payment yet...”. Alegerea nouă apare cu suma ei. După 12 schimbări pe oră: „Too many changes for this invoice. Try again later.” După ce o plată e văzută, alegerea nu se mai poate schimba („The network and coin can no longer be changed.”).
- **Unde verific:** `/pay/<id>`.
- **Automatizat de:** `db.customer-choice.api`, `tests/universal-checkout.test.ts`.

#### TC-INV-31 — Ce vede clientul la alegere (P2)
- **Scop:** Lista de rețele și monede corespunde metodelor active, cu sume și motive.
- **Precondiții:** Magazin cu toate rețelele; o monedă pe pauză; sold de taxe la limita contului (opțional).
- **Pași:**
  1. Deschide o factură cu alegere.
- **Rezultat așteptat:** Fiecare rețea arată standardele, „network fee paid in <gaz>”, „Confirms in <timp>” și „typical fee <cost>”. Monedele arată „Send <sumă> <monedă>” (exactă) sau „About <sumă> <monedă>” cu „At the current price; fixed when you choose it.” Monedele indisponibile sunt dezactivate cu motivul (pauză, limită, sold de taxe). Fără nicio rețea: „No payment network is available for this invoice at the moment...”.
- **Unde verific:** `/pay/<id>`.
- **Automatizat de:** `tests/universal-checkout.test.ts`.

#### TC-INV-32 — Screening AML al plătitorului (P2)
- **Scop:** Un plătitor de pe lista AML este refuzat (strict) sau semnalat (flag only).
- **Precondiții:** Adresa ta de test de plătitor adăugată în lista AML.
- **Pași:**
  1. Modul strict: plătește o factură din acea adresă și trimite hash-ul.
  2. Modul „Flag Only (Metadata)”: repetă.
- **Rezultat așteptat:** Strict: „Settlement verification rejected: sender wallet matched automated AML/sanctions screening.” Flag only: plata se decontează, iar `metadata` primește `aml_flagged`, `aml_risk_category`, `aml_flagged_address`, `aml_screened_at`; detaliul plății arată „Flagged by the address screening”.
- **Unde verific:** `/pay/<id>`; Dashboard > Payments > detaliu; webhook.
- **Automatizat de:** Manual.

#### TC-INV-33 — Sume unice pe aceeași adresă (P2)
- **Scop:** Două facturi deschise pe aceeași adresă directă nu cer aceeași sumă.
- **Precondiții:** Magazin cu adresă TRON.
- **Pași:**
  1. Creează rapid două facturi `tron` / `USDT` de 1,00 USD cu `order_id` diferit.
  2. Creează două facturi BTC de 5 USD.
- **Rezultat așteptat:** Sumele diferă în ultimele zecimale (USDT TRON: a 4-a zecimală; BTC: ultimii sats). Facturile Solana și cele prin router nu au decalaj (se potrivesc după referință / eveniment).
- **Unde verific:** Răspunsuri API.
- **Automatizat de:** `tests/unique-amounts.test.ts`.

#### TC-INV-34 — Factură inexistentă și pagina de plată protejată (P3)
- **Scop:** `/pay/<id>` inexistent dă 404; paginile de plată nu sunt indexate.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Deschide `/pay/inv_00000000000000000000`.
- **Rezultat așteptat:** 404; `robots.txt` blochează `/pay/`.
- **Unde verific:** Browser.
- **Automatizat de:** `http.robots`.

### 5.4 Soldul de taxe (fee balance)

#### TC-FEEBAL-01 — Acumularea taxei pe o plată directă [cost] (P1)
- **Scop:** O plată pe o metodă fără taxă on-chain adaugă taxa pe soldul de taxe.
- **Precondiții:** Sold 0; o plată LTC, DOGE, TRON, BTC sau nativă (de ex. TC-RAIL-21).
- **Pași:**
  1. După plată deschide Home și caseta soldului de taxe; deschide „Fee balance history”.
- **Rezultat așteptat:** „Fee balance: $0.01” și „Your limit: $<limita>” (limita platformei, implicit 5 USD, sau limita proprie a contului; sau valorile corespunzătoare); intrarea „Fee owed on a payment” = valoarea în USD x taxa (0,5%), cu link spre `/dashboard/payments/<id>`. Webhook-ul plății are `fee_amount: "0.00"`, `fee_percent: 0` și `merchant_amount` = întreaga sumă.
- **Unde verific:** Home; „Fee balance history”; webhook.
- **Automatizat de:** `db.settle.direct`, `tests/fee-ledger.test.ts`.

#### TC-FEEBAL-02 — Caseta soldului sub limită (P2)
- **Scop:** Sub limita contului comerciantul vede soldul și ce se va opri la limită.
- **Precondiții:** Sold peste 0 și sub limita contului (de ex. între 0,01 și 4,99 USD cu limita implicită de 5 USD).
- **Pași:**
  1. Deschide Home.
- **Rezultat așteptat:** „Fee balance: $X”, „Your limit: $<limita>” și textul „The 0.5% platform fee on payments that go straight to your wallet cannot be taken on-chain, so it is added here, together with any white-label surcharge. When the balance reaches your limit of $<limita>, these payment methods pause until you pay it:” cu lista „Payment methods paused at the limit”. Butonul de plată apare doar de la 1 USD.
- **Unde verific:** Home.
- **Automatizat de:** `tests/fee-ledger.test.ts`.

#### TC-FEEBAL-03 — Pauza la limita soldului (P1)
- **Scop:** Când soldul atinge limita contului (limita platformei, implicit 5 USD, sau limita proprie a contului), Bitcoin, Litecoin, Dogecoin, TRON (USDT și TRX), ETH/POL/BNB și transferurile directe se opresc; USDC/USDT prin router merg în continuare.
- **Precondiții:** Sold cel puțin egal cu limita contului. Ca să nu acumulezi o sumă mare când limita platformei e ridicată, setează contului de test o limită proprie mică în fișa lui (secțiunea Fee ledger), apoi adaugă o ajustare de test (TC-ADM-45); după test anulează ajustarea și revino la „Use the platform default”.
- **Pași:**
  1. Deschide Home.
  2. Creează prin API facturi pe `bitcoin`/`BTC`, `litecoin`/`LTC`, `dogecoin`/`DOGE`, `tron`/`USDT`, `tron`/`TRX`, `base`/`ETH` și `base`/`USDC`.
  3. Deschide o factură cu alegere.
- **Rezultat așteptat:** Caseta „Some payment methods are paused until you pay your fee balance” cu „Paused payment methods” și „Payment methods that keep working” („USDC and USDT through the Payvify router”, Solana dacă are portofel de taxe). API: 400 `FEE_BALANCE_DUE` pentru BTC, LTC, DOGE, TRON, ETH (mesaj de tipul „Bitcoin payments are paused for this store: its Payvify fee balance has reached $<sold> (limit $<limita>)...”); `base`/`USDC` primește 201. Checkout-ul cu alegere arată metodele oprite ca indisponibile.
- **Unde verific:** Home; răspunsuri API; `/pay/<id>`.
- **Automatizat de:** `db.fee-balance.limit`.

#### TC-FEEBAL-04 — Plata soldului pe o rețea EVM [cost] (P1)
- **Scop:** Comerciantul plătește soldul în USDC/USDT pe Base, Polygon, Arbitrum sau BNB Smart Chain și metodele se redeschid.
- **Precondiții:** Sold de cel puțin 1 USD; USDC pe Base.
- **Pași:**
  1. Home > caseta soldului: „Network” = Base Mainnet, „Coin” = USDC, apasă „Pay $X now”.
  2. Plătește pe pagina deschisă.
- **Rezultat așteptat:** Pagina de plată spune că factura plătește soldul de taxe (trezoreria platformei). După plată soldul devine 0, istoricul are „Fee balance payment” (negativ), metodele oprite redevin „Active”. Nu se trimite niciun webhook către magazin; plata nu apare în cifrele de vânzări.
- **Unde verific:** Home; Dashboard > Payments (marcată ca plată a soldului); explorer (suma la trezorerie).
- **Automatizat de:** `db.fee-balance.limit`, `db.webhook.fee-settlement`.

#### TC-FEEBAL-05 — Plata soldului pe Solana, sumă exactă [cost] (P1)
- **Scop:** Plata soldului în USDC/USDT pe Solana se potrivește doar cu suma exactă.
- **Precondiții:** Sold de cel puțin 1 USD; USDC pe Solana.
- **Pași:**
  1. „Network” = Solana Mainnet, „Coin” = USDC, „Pay $X now”; plătește exact.
  2. Pentru o a doua plată de sold, trimite o sumă diferită de cea cerută.
- **Rezultat așteptat:** Suma exactă decontează soldul. O sumă diferită NU decontează plata de sold.
- **Unde verific:** Home; solscan.io.
- **Automatizat de:** Manual.

#### TC-FEEBAL-06 — Plata soldului pe TRON, sumă exactă [cost] (P1)
- **Scop:** Plata soldului în USDT pe TRON se potrivește doar cu suma exactă (cu decalajul unic).
- **Precondiții:** Sold de cel puțin 1 USD; USDT pe TRON.
- **Pași:**
  1. „Network” = TRON Mainnet, „Coin” = USDT, „Pay $X now”; plătește exact suma cu 4 zecimale.
  2. Pe o altă plată de sold trimite o sumă rotunjită (fără zecimalele de decalaj).
- **Rezultat așteptat:** Suma exactă decontează soldul; suma diferită nu.
- **Unde verific:** Home; tronscan.org.
- **Automatizat de:** Manual.

#### TC-FEEBAL-07 — Reguli la plata soldului (P2)
- **Scop:** Plata soldului are minim, validare, limită de rată și jurnal.
- **Precondiții:** Sold sub 1 USD, apoi peste 1 USD.
- **Pași:**
  1. Cu sold sub 1 USD apelează `POST /api/merchant/fee-balance` (din DevTools) cu o pereche validă.
  2. Trimite o pereche neoferită (de ex. `bitcoin`/`BTC`).
  3. Trimite 11 cereri în 10 minute.
- **Rezultat așteptat:** 1: „Nothing to pay yet: the balance is $X and can be paid from $1.00.” 2: „That network and coin cannot be used for the fee balance. Pay with ...” (USDC sau USDT pe Base, Polygon, Arbitrum, BNB Smart Chain sau Solana, sau USDT pe TRON). 3: 429 „Too many attempts. Try again in a few minutes.” Deschiderea unei plăți apare ca `FEE_BALANCE_PAYMENT_OPENED` în „Account activity”. Fără nicio rețea disponibilă: „The fee balance cannot be paid online right now: no network is available for it.” cu „Contact support”.
- **Unde verific:** DevTools; Dashboard > Security.
- **Automatizat de:** Manual.

### 5.5 White-label

#### TC-WL-01 — Activarea white-label cere acceptarea suprataxei (P2)
- **Scop:** Nu poți porni white-label fără să accepți suprataxa.
- **Precondiții:** Magazin fără white-label.
- **Pași:**
  1. Home > cardul „White-label checkout”: bifează „Enable white-label checkout” și apasă „Save white-label settings” fără a bifa declarația.
  2. Bifează „I understand that white-label adds 0.50% per paid invoice to my fee balance until $20,000 of payments are settled, and is free after that.” și salvează.
- **Rezultat așteptat:** 1: butonul rămâne dezactivat (API: `SURCHARGE_NOT_ACCEPTED`). 2: „White-label settings saved.”, insigna „Active (+0.50%)”. Procentul și pragul din declarație și din insignă sunt cele din setări (implicit 0.50% și $20,000).
- **Unde verific:** Home.
- **Automatizat de:** `tests/whitelabel.test.ts`.

#### TC-WL-02 — Marca proprie și logo (P2)
- **Scop:** Numele, emailul de suport, culoarea și logoul apar pe checkout.
- **Precondiții:** TC-WL-01 PASS.
- **Pași:**
  1. Completează „Brand name shown to customers”, „Support email for customers”, alege „Accent colour”, încarcă un PNG/JPG cu „Upload logo”, salvează.
  2. Deschide o factură nouă; apoi apasă „Remove” la logo.
- **Rezultat așteptat:** Logoul este convertit în WebP. Checkout-ul arată marca ta și „Secure crypto payment”, iar routerul apare ca „Payment router contract” în loc de „PayvifyRouter Contract”. După „Remove”, logoul dispare.
- **Unde verific:** `/pay/<id>`.
- **Automatizat de:** `tests/whitelabel.test.ts`, `e2e:whitelabel`.

#### TC-WL-03 — Suprataxa pe fiecare plată sub prag [cost] (P2)
- **Scop:** Sub prag (implicit 20.000 USD), fiecare plată plătită adaugă suprataxa pe soldul de taxe; taxa on-chain rămâne neschimbată.
- **Precondiții:** White-label activ; o plată USDC on Base de 1 USD.
- **Pași:**
  1. Plătește o factură; deschide „Fee balance history”.
- **Rezultat așteptat:** Intrarea „White-label surcharge” egală cu suprataxa din setări (implicit 0,5%) din valoare; routerul a luat oricum taxa lui on-chain (implicit 0,5%).
- **Unde verific:** Home; Reports („White-label surcharges”).
- **Automatizat de:** `tests/whitelabel.test.ts`.

#### TC-WL-04 — Marca se oprește când soldul e la limită (P2)
- **Scop:** Când soldul atinge limita contului, checkout-ul revine la marca Payvify, dar plățile nu sunt blocate.
- **Precondiții:** White-label activ; sold cel puțin egal cu limita contului (vezi TC-FEEBAL-03).
- **Pași:**
  1. Deschide o factură USDC on Base.
- **Rezultat așteptat:** Insigna „Paused: fee balance due”; checkout-ul arată Payvify; plata prin router merge.
- **Unde verific:** Home; `/pay/<id>`.
- **Automatizat de:** `tests/whitelabel.test.ts`.

#### TC-WL-05 — Pragul gratuit (P3)
- **Scop:** După 20.000 USD decontați (implicit), white-label devine gratuit.
- **Precondiții:** Un magazin cu volum peste prag sau pragul coborât temporar de admin (TC-ADM-29).
- **Pași:**
  1. Reîncarcă Home.
- **Rezultat așteptat:** Bara „... settled toward free white-label” plină, insigna „Free white-label tier unlocked”; plățile noi nu mai adaugă suprataxă. Readu pragul.
- **Unde verific:** Home.
- **Automatizat de:** `tests/whitelabel.test.ts`.

---

## 6. Payment links și profil public

Două lucruri diferite, cu nume diferite în interfață:
- **Payment links** (Dashboard > „Payment links”, butonul „Create payment link”): linkuri semnate care nu expiră niciodată, spre pagina publică `/@username`; fiecare plată devine propria factură.
- **Invoice link** (secțiunea „One-off invoice links” de pe aceeași pagină și cardul „Invoice link and QR code” din modul Freelancer, butonul „Create invoice link”): o singură factură, care expiră (30 de minute implicit pentru sumă fixă, 30 de zile pentru sumă deschisă).

#### TC-LINK-01 — Payment link blocat (sumă, notă, o monedă) (P1)
- **Scop:** Un link blocat fixează suma, moneda fiat, nota și moneda cripto cu o semnătură.
- **Precondiții:** `qa_merchant_a` cu adresă Solana.
- **Pași:**
  1. Dashboard > „Payment links” > „Create payment link”.
  2. „Amount” = 49, „Currency” = USD, lasă nebifat „Let the customer change the amount”, „What is it for?” = „Logo design”, „Coins” = „One coin” și alege „USDC on Solana”.
  3. Apasă „Create payment link”.
- **Rezultat așteptat:** Secțiunea „Your payment link” cu „$49.00 USD for "Logo design", in USDC on Solana. It never expires and can be paid any number of times.” și insigna „Locked”. URL-ul are forma `https://payvify.io/@qa_merchant_a?amount=49&cur=USD&note=Logo%20design&coin=solana:USDC&sig=<43 caractere>`. Previzualizarea butonului arată „Pay $49.00 with crypto”.
- **Unde verific:** Dashboard > „Payment links”.
- **Automatizat de:** `tests/payment-links.test.ts`.

#### TC-LINK-02 — Payment link editabil (P2)
- **Scop:** Cu „Let the customer change the amount” bifat, linkul doar precompletează și nu are semnătură.
- **Precondiții:** Ca mai sus.
- **Pași:**
  1. Bifează „Let the customer change the amount”, lasă „Amount” gol, „Coins” = „All coins on my store”, creează linkul.
- **Rezultat așteptat:** Insigna „Editable”; textul „Amount chosen by the customer ... in any coin your store accepts”; URL fără `sig` și fără `coin`; butonul „Pay with crypto”.
- **Unde verific:** Dashboard.
- **Automatizat de:** `tests/payment-links.test.ts`.

#### TC-LINK-03 — Validarea în constructorul de linkuri (P3)
- **Scop:** Datele greșite sunt explicate înainte de trimitere.
- **Precondiții:** Ca mai sus.
- **Pași:**
  1. Fără sumă și fără bifă, apasă „Create payment link”.
  2. Sumă -5.
  3. „One coin” fără monedă aleasă (dacă e posibil).
  4. 61 de linkuri în 10 minute.
- **Rezultat așteptat:** „Enter an amount, or tick "Let the customer change the amount".”; „Enter the amount as a number above zero, for example 49 or 49.50.”; „Choose the coin, or pick All coins on my store.”; la al 61-lea, refuz de limită de rată (60 per 10 minute).
- **Unde verific:** Dashboard.
- **Automatizat de:** Manual.

#### TC-LINK-04 — Monede indisponibile în constructor (P2)
- **Scop:** Constructorul arată doar monedele pe care magazinul le poate primi acum, cu motivul pentru celelalte.
- **Precondiții:** Magazin fără adresă TRON; o monedă pe pauză.
- **Pași:**
  1. Alege „One coin” și deschide lista; deschide „Why <n> coins are not available”.
- **Rezultat așteptat:** Monedele fără adresă sau pe pauză apar cu „(not available)” și nu se pot alege; lista explicativă dă motivul pentru fiecare. Un magazin fără nicio monedă: „Your store "<nume>" cannot take any coin yet. Add a payout wallet on the dashboard home, then come back.”
- **Unde verific:** Dashboard.
- **Automatizat de:** Manual.

#### TC-LINK-05 — Acțiunile pe link: copiere, cod de buton, QR, deschidere (P1)
- **Scop:** Fiecare acțiune din „Your payment link” funcționează.
- **Precondiții:** TC-LINK-01 PASS.
- **Pași:**
  1. Apasă „Copy link”, „Copy button code”, „Download QR code”, „Open the link”.
  2. Scanează QR-ul descărcat cu telefonul.
- **Rezultat așteptat:** Clipboard-ul conține URL-ul, respectiv HTML-ul `<a href="..." target="_blank" rel="noopener" aria-label="Pay $49.00 with crypto (opens in a new tab)" style="...">Pay $49.00 with crypto</a>`. Fișierul `payvify-payment-link-<username>.png` se descarcă; QR-ul deschide exact linkul. „Open the link” deschide o filă nouă.
- **Unde verific:** Clipboard; fișierul PNG; telefon.
- **Automatizat de:** `tests/payment-links.test.ts` (escaparea HTML).

#### TC-LINK-06 — Pagina publică cu link blocat [cost] (P1)
- **Scop:** Linkul blocat arată suma fixă fără câmpuri și creează o factură corectă.
- **Precondiții:** TC-LINK-01 PASS.
- **Pași:**
  1. Deschide linkul (fereastră privată).
  2. Apasă „Proceed to Instant Crypto Checkout”.
  3. Ca să nu plătești 49 USD, repetă pașii cu un link blocat de 1 USD și plătește-l pe acela.
- **Rezultat așteptat:** Caseta „Amount set by @qa_merchant_a” cu „Amount”, „For” și „Coin”, fără câmpuri editabile. Checkout-ul se deschide în pagină, cu „Open this payment on its own page” și „Back”. Factura are metadata `amount_locked`. După plată, factura apare în Dashboard > „Payments” cu nota „Logo design”.
- **Unde verific:** `/@qa_merchant_a?...`; Dashboard > Payments.
- **Automatizat de:** `tests/payment-links.test.ts`.

#### TC-LINK-07 — Link modificat (semnătură invalidă) (P1)
- **Scop:** Orice modificare a unui link blocat este detectată.
- **Precondiții:** URL-ul din TC-LINK-01.
- **Pași:**
  1. Schimbă în URL `amount=49` în `amount=1` și deschide-l.
  2. Trimite plata (POST `/api/public/pay/<username>`) cu sumă/notă/monedă și `sig` care nu se potrivesc (din DevTools sau curl).
- **Rezultat așteptat:** Pagina arată avertismentul „This link was changed after @qa_merchant_a created it, so the details below are only a suggestion. Check the amount with @qa_merchant_a before you pay.” și câmpurile editabile. API-ul răspunde 400 „This payment link was changed. Ask the seller for a new link.”
- **Unde verific:** Pagina publică; răspunsul API.
- **Automatizat de:** `tests/payment-links.test.ts` (fiecare valoare modificată).

#### TC-LINK-08 — Pagina publică fără parametri [cost] (P1)
- **Scop:** `/@username` permite plata oricărei sume, în orice monedă a magazinului.
- **Precondiții:** `qa_merchant_a` activ, cu bio setat.
- **Pași:**
  1. Deschide `https://payvify.io/@qa_merchant_a`.
  2. Folosește butoanele de sumă ($10, $25, $50, $100, $250), apoi scrie 1 în „Amount”, alege „Currency” USD sau EUR, „Coin” = „Any coin (choose on the next page)”, completează „Invoice Reference or Client Note (Optional)”.
  3. Apasă „Proceed to Instant Crypto Checkout” și plătește.
- **Rezultat așteptat:** Titlul paginii „Pay @qa_merchant_a in crypto”, bio-ul, insigna „Verified Freelancer” dacă e cazul, „Paid straight to their own wallet”. Textul de taxă spune că taxa Payvify este plătită de comerciant, nu adăugată plății. „Any coin” creează o factură cu alegerea clientului; o monedă anume creează o factură fixă. Sub minim apare „The smallest payment is $0.50.”
- **Unde verific:** Pagina publică; Dashboard > Payments.
- **Automatizat de:** Manual.

#### TC-LINK-09 — Profil inexistent, blocat sau fără metode (P2)
- **Scop:** Paginile publice care nu pot încasa sunt tratate corect.
- **Precondiții:** `qa_merchant_ban` blocat; un cont fără nicio adresă validă.
- **Pași:**
  1. Deschide `/@nu_exista_123`, `/@qa_merchant_ban`, `/@<cont fără adrese>`.
- **Rezultat așteptat:** Primele două: 404 (titlul „Payment Page Not Found”). Al treilea: „@<nume> cannot receive payments here right now. Ask them for another way to pay.”
- **Unde verific:** Browser.
- **Automatizat de:** Manual.

#### TC-LINK-10 — Limita de rată a paginii publice (P3)
- **Scop:** Pornirea plăților pe pagina publică este limitată la 30 pe minut per IP.
- **Precondiții:** Script.
- **Pași:**
  1. Trimite 31 de POST `/api/public/pay/<username>` într-un minut.
- **Rezultat așteptat:** A 31-a: 429 „Rate limit exceeded. Try again in a minute.”
- **Unde verific:** Răspuns.
- **Automatizat de:** `static.route-guards.public`.

#### TC-LINK-11 — Moneda blocată nu mai e disponibilă (P2)
- **Scop:** Un link blocat pe o monedă pusă ulterior pe pauză avertizează clientul.
- **Precondiții:** Link blocat pe „USDC on Solana”; adminul oprește USDC pe Solana.
- **Pași:**
  1. Deschide linkul.
- **Rezultat așteptat:** „Payments in USDC on Solana are not available for @<nume> right now. Ask them for a new link.” Readu moneda.
- **Unde verific:** Pagina publică.
- **Automatizat de:** Manual.

#### TC-LINK-12 — Butonul pe Wix, Squarespace, Webflow, WordPress și HTML (P2)
- **Scop:** Codul de buton funcționează lipit pe constructoarele de site-uri populare.
- **Precondiții:** Conturi de test pe platforme (sau un fișier HTML local); codul din TC-LINK-05.
- **Pași:**
  1. HTML: lipește codul într-un fișier `.html` și deschide-l.
  2. WordPress: bloc „Custom HTML”.
  3. Wix: element „Embed Code” / „Embed HTML”.
  4. Squarespace: bloc „Code”.
  5. Webflow: element „Embed”.
  6. Apasă butonul pe fiecare.
- **Rezultat așteptat:** Butonul verde „Pay $49.00 with crypto” apare cu stilul inline; clicul deschide pagina Payvify într-o filă nouă (payvify.io refuză încărcarea în cadre, de aceea `target="_blank"`). Pașii exacți pe platforme sunt în ghidurile `/integrations/wix`, `/integrations/squarespace`, `/integrations/webflow`, `/integrations/wordpress`, `/integrations/html-website` (meniurile platformelor terțe nu au fost verificate live).
- **Unde verific:** Site-urile de test.
- **Automatizat de:** Manual.

#### TC-LINK-13 — Coduri QR tipărite (P3)
- **Scop:** QR-urile (payment link și pagina publică) se scanează și de pe hârtie.
- **Precondiții:** PNG-urile descărcate.
- **Pași:**
  1. Tipărește QR-ul la 3 x 3 cm și scanează-l cu camera telefonului.
- **Rezultat așteptat:** Telefonul deschide linkul corect.
- **Unde verific:** Telefon.
- **Automatizat de:** Manual.

#### TC-LINK-14 — Pagina publică din dashboard (P3)
- **Scop:** Secțiunea „Your public payment page” oferă linkul și QR-ul profilului.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Dashboard > „Payment links” > „Your public payment page”: „Copy link”, „Download QR code”, „Open your page”.
- **Rezultat așteptat:** Linkul `https://payvify.io/@<username>`; fișierul `payvify-<username>.png`; trimiterea spre modul Freelancer pentru bio.
- **Unde verific:** Dashboard.
- **Automatizat de:** Manual.

#### TC-LINK-15 — Invoice link cu sumă fixă (P1)
- **Scop:** Un „Invoice link” este o factură unică ce expiră, iar pagina spune când.
- **Precondiții:** Magazin activ.
- **Pași:**
  1. Dashboard > „Payment links” > „One-off invoice links”: „Fixed Price”, 1 USD, rețea și monedă, „Create invoice link”.
  2. Citește nota de expirare înainte și după creare.
  3. Folosește butonul de copiere, „Download QR for PDF Invoice” și „Open checkout”.
- **Rezultat așteptat:** Nota: „This invoice link is for one payment and expires <30 minutes> after you create it. For a link that never expires, create a payment link.” (<30 minutes> este fereastra facturii din setări, implicit 30 de minute). După creare: „Invoice link ready”, suma, „Expires <dată> UTC”. Fișierul `payvify-qr-<invoice_id>.png`. Tabelul „Which link should I send?” compară corect cele două tipuri.
- **Unde verific:** Dashboard; `/pay/<id>`.
- **Automatizat de:** Manual.

#### TC-LINK-16 — Invoice link din modul Freelancer (P2)
- **Scop:** Generatorul de pe Home (modul Freelancer) creează același tip de factură.
- **Precondiții:** Mod „Freelancer (No-Code)”.
- **Pași:**
  1. Home > cardul „Invoice link and QR code”: creează un link fix și unul „Client Enters Amount”.
  2. Apasă „Payment links never expire” din descriere.
- **Rezultat așteptat:** Butonul se numește „Create invoice link”; rezultatul ca în TC-LINK-15; linkul duce la `/dashboard/links`. Factura apare și în „Net Income & Accounting Ledger”.
- **Unde verific:** Home.
- **Automatizat de:** Manual.

---

## 7. Webhooks

Pregătire: un receptor public pe HTTPS care rulează exemplul Node (Express) din `/docs` > „Verify a webhook”, cu variabila `PAYVIFY_WEBHOOK_SECRET` = secretul complet `whsec_...` al magazinului. Varianta PHP și Python din aceeași secțiune trebuie testate la fel (TC-WH-04).

#### TC-WH-01 — Setarea URL-ului de webhook (P1)
- **Scop:** URL-ul se salvează doar dacă este http(s) public.
- **Precondiții:** `qa_merchant_a`.
- **Pași:**
  1. Dashboard > „Developers” > cardul magazinului > „Webhook URL”.
  2. Încearcă `ftp://x.y`, `https://localhost/hook`, `https://10.0.0.5/hook`, `https://user:pass@shop.example/hook`, apoi URL-ul tău public; apasă „Save URL”.
  3. Golește câmpul și salvează.
- **Rezultat așteptat:** Fără `http(s)://`: „The webhook URL must start with https:// (or http://).” Adresele private sau cu utilizator/parolă sunt refuzate („The callback URL must be a public internet host name.”, „... points to a private or reserved address.”, „... must not contain a username or password.”). URL-ul valid: „Webhook URL saved.” Câmp gol: „Webhook URL removed: this store sends no webhooks now.” Schimbarea apare ca `MERCHANT_CALLBACK_URL_UPDATED` (fără query string) în „Account activity”.
- **Unde verific:** `/dashboard/developers`; `/dashboard/security`.
- **Automatizat de:** `tests/outbound-and-csv.test.ts` (regulile SSRF).

#### TC-WH-02 — „Send test webhook” (P1)
- **Scop:** Webhook-ul de test semnat ajunge la endpoint și rezultatul este afișat.
- **Precondiții:** URL salvat, receptorul pornit.
- **Pași:**
  1. Pe cardul magazinului apasă „Send test webhook”.
  2. Deschide „Signed body that was sent”.
  3. Repetă cu receptorul oprit, apoi cu receptorul care răspunde 500.
- **Rezultat așteptat:** Succes: „Delivered: your endpoint answered HTTP 200 in <n> ms.”, „Sent to”, „Test invoice and delivery” (`inv_test_<14 hex>`, `whlog_...`), „Response (first 1,000 bytes)” = „test received”. Corpul are `"test": true` ca ultima cheie. Receptor oprit: „No answer from your endpoint after <n> ms.” 500: „Not accepted: your endpoint answered HTTP 500 in <n> ms. Only a 2xx answer counts as delivered.” Testul NU apare în jurnalul de livrări. Fără URL salvat butonul e dezactivat („Save a webhook URL first; the test is sent to the saved URL.”).
- **Unde verific:** `/dashboard/developers`; logul receptorului.
- **Automatizat de:** `tests/webhook-test-send.test.ts`.

#### TC-WH-03 — Limita webhook-urilor de test (P3)
- **Scop:** Cel mult 10 teste la 10 minute.
- **Precondiții:** Ca mai sus.
- **Pași:**
  1. Apasă „Send test webhook” de 11 ori în 10 minute.
- **Rezultat așteptat:** „Too many test webhooks. You can send 10 every 10 minutes; wait a few minutes and try again.”
- **Unde verific:** Dashboard.
- **Automatizat de:** Manual.

#### TC-WH-04 — Verificarea semnăturii cu exemplele Node, PHP, Python (P1)
- **Scop:** Exemplele din `/docs` acceptă un webhook real și refuză unul falsificat.
- **Precondiții:** Trei receptori (Node Express, PHP, Python Flask) cu codul din `/docs`, fiecare cu secretul magazinului.
- **Pași:**
  1. Trimite „Send test webhook” spre fiecare.
  2. Trimite manual (curl) același corp cu antetul `X-Payvify-Signature` schimbat.
  3. Trimite un corp semnat corect, dar cu `timestamp` mai vechi de 15 minute.
  4. Trimite un corp re-serializat (de ex. cu spații schimbate) cu semnătura originală.
- **Rezultat așteptat:** 1: 200 „test received”. 2: 401 („bad signature”). 3: 400 („stale” / „stale or malformed”). 4: 401, pentru că semnătura se calculează pe corpul brut.
- **Unde verific:** Logurile receptorilor.
- **Automatizat de:** `tests/webhook-signature.test.ts` (vectori RFC 4231, implementare independentă, livrare HTTP reală).

#### TC-WH-05 — Antetele unui webhook real [cost] (P1)
- **Scop:** Fiecare livrare are antetele documentate.
- **Precondiții:** O plată de 1 USD reală (de ex. TC-RAIL-01).
- **Pași:**
  1. În logul receptorului citește antetele livrării `invoice.paid`.
- **Rezultat așteptat:** `Content-Type: application/json`, `User-Agent: Payvify-Webhook-Dispatcher/1.0`, `X-Payvify-Signature: sha256=<hex>`, `X-Payvify-Event: invoice.paid`, `X-Payvify-Delivery: whlog_<20 hex>` (diferit la fiecare încercare).
- **Unde verific:** Logul receptorului; Dashboard > „Webhooks”.
- **Automatizat de:** `db.webhook.delivery`.

#### TC-WH-06 — Corpul unui webhook real [cost] (P1)
- **Scop:** Corpul are cele 22 de chei, în ordinea documentată, cu valori corecte.
- **Precondiții:** Ca mai sus.
- **Pași:**
  1. Compară corpul primit cu tabelul „Body” din `/docs`.
- **Rezultat așteptat:** Ordinea: `event`, `invoice_id`, `order_id`, `merchant_id`, `status`, `base_amount`, `amount_currency`, `requested_amount`, `pay_amount`, `merchant_amount`, `fee_amount`, `fee_percent`, `currency`, `network`, `settlement_mode`, `merchant_wallet`, `payer_wallet`, `tx_hash`, `confirmations`, `metadata`, `paid_at`, `timestamp`. `status: "paid"`, `metadata` exact ce ai trimis (sau `{}`), `timestamp` în ultimele secunde.
- **Unde verific:** Logul receptorului.
- **Automatizat de:** `db.webhook.delivery`, `tests/webhook-delivery.test.ts`.

#### TC-WH-07 — Reîncercări automate după eșec [cost] (P1)
- **Scop:** Un endpoint căzut primește încercări noi la aproximativ 2, 10, 30 și 120 de minute, verificate la fiecare 15 minute, până la 5 în total.
- **Precondiții:** Receptorul răspunde 500 (sau e oprit); o plată reală.
- **Pași:**
  1. Plătește o factură de 1 USD.
  2. Urmărește Dashboard > „Webhooks” timp de 3 ore: coloanele „Attempt” și „Next automatic retry”.
  3. După a 3-a încercare pornește receptorul să răspundă 200.
- **Rezultat așteptat:** Încercarea 1 imediat (FAIL), apoi încercări la prima rulare a programului de 15 minute după fiecare pauză (2, 10, 30, 120 de minute). După un 2xx nu mai există reîncercări („None needed: delivered”). Dacă receptorul rămâne căzut: după a 5-a încercare „Gave up after 5 attempts” crește cu 1. Telegram anunță primul eșec și renunțarea (dacă „Webhook failures” e bifat).
- **Unde verific:** `/dashboard/webhooks`; Telegram; logul receptorului.
- **Automatizat de:** `db.webhook.retry`, `tests/webhook-delivery.test.ts`, `tests/cron-schedule.test.ts`.

#### TC-WH-08 — Redirecționări, timeout și coduri non-2xx (P2)
- **Scop:** Doar un 2xx în 8 secunde contează; redirecționările nu sunt urmate.
- **Precondiții:** Receptor configurabil.
- **Pași:**
  1. Receptorul răspunde 301 spre alt URL; apoi doarme 10 secunde; apoi răspunde 404.
  2. Trimite „Send test webhook” în fiecare caz.
- **Rezultat așteptat:** Toate trei sunt eșecuri („Not accepted ...” sau „No answer ...”).
- **Unde verific:** Dashboard.
- **Automatizat de:** `tests/webhook-test-send.test.ts` (redirect, timeout, 500).

#### TC-WH-09 — Retrimitere manuală (P1)
- **Scop:** „Resend” trimite statusul curent al facturii și intră în cele 5 încercări.
- **Precondiții:** O factură plătită și una expirată.
- **Pași:**
  1. Dashboard > „Payments” > factura plătită > „Resend webhook”.
  2. Dashboard > „Webhooks” > un rând > „Resend”.
  3. Retrimite factura expirată.
  4. 21 de retrimiteri în 10 minute.
- **Rezultat așteptat:** 1-2: livrare nouă `invoice.paid` cu `attempt` și `max_attempts: 5` în răspuns. 3: evenimentul `invoice.expired` (marcat „(resend)” în filtru). 4: „Too many webhook resends. Wait a few minutes.” O factură a altui comerciant: „Invoice not found or access denied.”
- **Unde verific:** Dashboard > Webhooks.
- **Automatizat de:** `db.webhook.retry`.

#### TC-WH-10 — Fereastra de 7 zile pentru reîncercări (P3)
- **Scop:** Un eșec mai vechi de 7 zile nu mai este reîncercat automat.
- **Precondiții:** O livrare eșuată veche de peste 7 zile (sau citire în tabel).
- **Pași:**
  1. Dashboard > „Webhooks”, filtrează „Result” = „Failed”.
- **Rezultat așteptat:** Coloana „Next automatic retry” arată „None: retries stop 7 days after a failure. Resend by hand.”
- **Unde verific:** Dashboard.
- **Automatizat de:** `tests/webhook-test-send.test.ts` (regulile de următoare încercare).

#### TC-WH-11 — Rotirea secretului și reîncercările (P2)
- **Scop:** După rotire, reîncercările se semnează cu secretul nou.
- **Precondiții:** O livrare care așteaptă reîncercare.
- **Pași:**
  1. Rotește secretul (TC-DASH-23) și actualizează receptorul.
  2. Așteaptă reîncercarea.
- **Rezultat așteptat:** Reîncercarea trece verificarea cu secretul nou; secretul vechi ar da 401.
- **Unde verific:** Logul receptorului.
- **Automatizat de:** Manual.

#### TC-WH-12 — `callback_url` pe factură (P2)
- **Scop:** O factură creată cu propriul `callback_url` trimite acolo, nu la URL-ul magazinului.
- **Precondiții:** Două receptoare.
- **Pași:**
  1. Creează prin API o factură cu `callback_url` = receptorul B (magazinul are A) și plătește-o.
  2. Schimbă URL-ul magazinului după crearea unei facturi și plătește-o.
- **Rezultat așteptat:** 1: livrarea merge la B. 2: factura păstrează URL-ul de la creare („Invoices that already have a webhook URL keep it”).
- **Unde verific:** Logurile; Dashboard > Webhooks.
- **Automatizat de:** Manual.

#### TC-WH-13 — Nicio notificare pentru expirare și plata soldului (P2)
- **Scop:** Expirarea și plata soldului de taxe nu trimit webhook-uri.
- **Precondiții:** O factură expirată; o plată de sold (TC-FEEBAL-04).
- **Pași:**
  1. Verifică logul receptorului după fiecare.
- **Rezultat așteptat:** Nicio livrare.
- **Unde verific:** Logul receptorului; Dashboard > Webhooks.
- **Automatizat de:** `db.webhook.fee-settlement`.

#### TC-WH-14 — Pagina „Webhooks”: statistici și filtre (P2)
- **Scop:** Pagina arată sănătatea livrărilor și filtrează corect.
- **Precondiții:** Câteva livrări reușite și eșuate.
- **Pași:**
  1. Deschide `/dashboard/webhooks`.
  2. Folosește „Search” („Order ID or invoice ID”), „Store”, „Result” („Delivered and failed”, „Delivered (2xx)”, „Failed”), „Event”, „Sent from (UTC)”, „Sent to (UTC)”, apoi „Apply filters” și „Clear filters”.
  3. Deschide „Full response and payload” pe un rând.
- **Rezultat așteptat:** Statisticile „Success rate, last 7 days”, „Success rate, last 30 days”, „Waiting for a retry”, „Gave up after 5 attempts”. Secțiunea „Webhook URLs” per magazin cu „Edit or test” / „Add a webhook URL”. Tabelul „Deliveries” cu „Sent (UTC)”, „Order”, „Event”, „Result”, „Attempt”, „Next automatic retry”, „Response”. Semnăturile nu sunt afișate. Fără rezultate: „No deliveries match these filters”.
- **Unde verific:** `/dashboard/webhooks`.
- **Automatizat de:** `tests/webhook-test-send.test.ts` (filtre, tabel).

#### TC-WH-15 — Recuperarea livrărilor pierdute (P2)
- **Scop:** O factură plătită în ultimele 24 de ore fără nicio livrare primește `invoice.paid` la sweep.
- **Precondiții:** Un magazin fără URL; o plată reală; apoi adaugi URL-ul.
- **Pași:**
  1. Plătește o factură când magazinul nu are URL.
  2. Adaugă URL-ul în următoarele 24 de ore și așteaptă următorul sweep (până la 15 minute).
- **Rezultat așteptat:** Receptorul primește `invoice.paid` pentru plata respectivă (după cel puțin 3 minute de la plată).
- **Unde verific:** Logul receptorului.
- **Automatizat de:** `tests/webhook-delivery.test.ts`.

#### TC-WH-16 — Webhook-urile pluginurilor (P2)
- **Scop:** Pluginurile își trimit propriul URL de webhook cu fiecare factură, iar livrările apar în dashboard chiar fără URL pe magazin.
- **Precondiții:** Un plugin instalat (secțiunea 9).
- **Pași:**
  1. Plătește o comandă din plugin; deschide Dashboard > „Webhooks”.
- **Rezultat așteptat:** Livrarea apare cu URL-ul pluginului (de ex. `...?wc-api=wc_payvify_gateway`).
- **Unde verific:** Dashboard > Webhooks.
- **Automatizat de:** Testele e2e ale pluginurilor (mock).

---

## 8. Dashboard comerciant

Toate datele din dashboard sunt în UTC. Paginile au `robots: noindex, nofollow` și trimit la `/login` când nu ești autentificat.

#### TC-DASH-01 — Navigarea pe secțiuni (P1)
- **Scop:** Cele 8 secțiuni sunt accesibile și marcate corect.
- **Precondiții:** Logat ca `qa_merchant_a`.
- **Pași:**
  1. Apasă pe rând „Home”, „Payments”, „Payment links”, „Reports”, „Integrations”, „Developers”, „Webhooks”, „Security”.
  2. Deschide detaliul unei plăți (`/dashboard/payments/inv_...`).
  3. Delogat, deschide direct `/dashboard/reports`.
- **Rezultat așteptat:** URL-urile `/dashboard`, `/dashboard/payments`, `/dashboard/links`, `/dashboard/reports`, `/dashboard/integrations`, `/dashboard/developers`, `/dashboard/webhooks`, `/dashboard/security`. Secțiunea curentă are `aria-current="page"`; „Payments” rămâne activ și pe pagina de detaliu; „Home” e activ doar pe `/dashboard`. Delogat: redirecționare la `/login`.
- **Unde verific:** Browser.
- **Automatizat de:** `static.route-guards.merchant` (API-urile din spate), `tests/tour.test.ts` (ținte).

#### TC-DASH-02 — Antetul Home (P2)
- **Scop:** Antetul arată identitatea, taxa și starea 2FA.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Deschide Home.
- **Rezultat așteptat:** „@<username>”, insigna „Verified” dacă adminul a verificat contul, „<taxa>% Atomic Router” cu taxa din setări, „Public Payment Handle: https://payvify.io/@<username>” (se deschide în filă nouă), „2FA Lock: ACTIVE” sau „OFF”.
- **Unde verific:** Home.
- **Automatizat de:** Manual.

#### TC-DASH-03 — Overview: perioada și indicatorii (P1)
- **Scop:** Indicatorii urmează perioada aleasă și se compară cu perioada anterioară de aceeași lungime.
- **Precondiții:** Câteva plăți în ultimele 90 de zile.
- **Pași:**
  1. În „Overview” apasă „7 days”, „30 days”, „90 days” (selectorul „Overview period”).
  2. Citește cele 7 carduri: „Gross volume”, „Net received”, „Payments”, „Average payment”, „Conversion”, „Open invoices”, „Fees”.
- **Rezultat așteptat:** URL-ul primește `?period=7d|30d|90d`. Subtitlul spune intervalul („..., <de la> to <până la> (UTC). Changes compare with the previous <n> days up to the same time of day.”). Fiecare card arată valoarea, schimbarea (săgeată, culoare) sau „Right now” și detaliul (de ex. „From <n> paid invoices”, „Gross volume minus every Payvify fee”). „Net received” = „Gross volume” minus toate taxele (on-chain, acumulări pe sold, suprataxe white-label). Plățile soldului de taxe nu sunt incluse.
- **Unde verific:** Home; compară cu Reports (TC-DASH-18).
- **Automatizat de:** `tests/merchant-analytics.test.ts`.

#### TC-DASH-04 — Comutatorul de magazin (P2)
- **Scop:** Cu mai multe magazine, metodele de plată, white-label și spațiile de lucru urmează magazinul ales.
- **Precondiții:** `qa_merchant_b` cu 2 magazine.
- **Pași:**
  1. În comutatorul „Store” alege al doilea magazin.
  2. Reîncarcă pagina.
- **Rezultat așteptat:** URL-ul primește `?store=<mrc_id>`. Textul spune că metodele de plată, white-label și portofelele de dedesubt sunt pentru acest magazin, iar totalurile de sus pentru toate magazinele. Alegerea rămâne după reîncărcare.
- **Unde verific:** Home.
- **Automatizat de:** Manual.

#### TC-DASH-05 — Graficul de venituri (P2)
- **Scop:** Graficul zilnic urmează perioada.
- **Precondiții:** Plăți în mai multe zile.
- **Pași:**
  1. Schimbă perioada și compară numărul de zile din grafic.
  2. Pe un cont nou, fără plăți, deschide Home.
- **Rezultat așteptat:** Graficul are 7, 30 sau 90 de zile. Cont gol: „Share a payment link or create an invoice, and the chart fills in as customers pay.”
- **Unde verific:** Home.
- **Automatizat de:** `tests/merchant-analytics.test.ts`.

#### TC-DASH-06 — „Recent activity” și scurtăturile (P2)
- **Scop:** Ultimele 8 facturi apar cu statusul lor și duc la detaliu.
- **Precondiții:** Facturi în diferite statusuri.
- **Pași:**
  1. Citește „Recent activity”; apasă un rând; apasă „All payments”.
  2. Apasă scurtăturile „All payments”, „Create a payment link”, „Plugins and integrations”, „Monthly statements”.
- **Rezultat așteptat:** Fiecare rând: pastila de status („Pending”, „Confirming”, „Paid”, „Expired”), comanda, moneda și rețeaua, suma în USD, evenimentul („Paid”, „Expired”, „Payment detected”, „Transaction submitted”, „Created”) cu ora UTC. Cont gol: „No invoices yet. Invoices you create, and payments as they arrive, show up here.” și „Create your first payment link”.
- **Unde verific:** Home.
- **Automatizat de:** `tests/merchant-analytics.test.ts`.

#### TC-DASH-07 — Modurile de lucru și banner-ul de început (P2)
- **Scop:** Comutarea între „Freelancer (No-Code)”, „Developer & Stores” și „Affiliates (20%)” funcționează și se ține minte.
- **Precondiții:** Cont nou (prima autentificare).
- **Pași:**
  1. Pe banner-ul „Select Your Primary Workspace Workflow” apasă „Start in Freelancer Mode (No-Code)”.
  2. Comută pe „Developer & Stores”, reîncarcă.
  3. Comută pe „Affiliates (20%)”.
  4. Pe alt cont nou, închide banner-ul cu „Dismiss”.
- **Rezultat așteptat:** „Freelancer (No-Code)” și „Developer & Stores” se salvează pe cont (rămân după reîncărcare). „Affiliates (20%)” este doar o vedere pe pagina curentă: afișează panoul de afiliere, fără soldul de taxe și fără Overview, iar la reîncărcare revine modul salvat. „Dismiss” ascunde banner-ul definitiv.
- **Unde verific:** Home.
- **Automatizat de:** Manual.

#### TC-DASH-08 — Lista de pornire (onboarding) (P2)
- **Scop:** Lista „Merchant Quick Start Checklist” arată progresul real și pasul 4 creează o factură reală de 1 USD.
- **Precondiții:** Cont nou.
- **Pași:**
  1. Citește cei 4 pași; deschide „View Steps” / „Collapse”.
  2. La pasul 4 („First payment received”) apasă „Test payment ($1, real)”.
  3. Apasă „Open your $1 test checkout”.
- **Rezultat așteptat:** Pasul 4 spune că nu există mod de test și că fiecare plată e reală. Se creează o factură de 1 USD cu descrierea „Test payment ($1, real)” și alegerea clientului; a doua apăsare refolosește factura deschisă. Fără magazin: „Create a store first: your payout wallet is set on the store.” După plată pasul devine „Done”.
- **Unde verific:** Home; `/pay/<id>`.
- **Automatizat de:** Manual.

#### TC-DASH-09 — Plăți: căutare și filtre (P1)
- **Scop:** Exploratorul găsește orice factură după comandă, ID, hash sau plătitor și filtrează corect.
- **Precondiții:** Facturi variate (statusuri, rețele, monede, magazine).
- **Pași:**
  1. Deschide `/dashboard/payments`.
  2. În „Search” scrie pe rând o parte din „Order ID”, „invoice ID”, un hash și o adresă de plătitor.
  3. Folosește „Status”, „Store”, „Network” (inclusiv „Not chosen yet”), „Coin”, „Created from (UTC)”, „Created to (UTC)”; „Apply filters”, apoi „Clear filters”.
- **Rezultat așteptat:** Rezultatele corespund filtrelor; filtrele rămân în URL. Fără potriviri: „No invoices match these filters”. Statisticile de sus: „Invoices” („Matching these filters”), „Total amount”, „Gross volume”, „Net received”.
- **Unde verific:** `/dashboard/payments`.
- **Automatizat de:** `tests/merchant-analytics.test.ts` (filtre și clauza WHERE).

#### TC-DASH-10 — Plăți: sortare și paginare (P3)
- **Scop:** Sortarea și paginile păstrează filtrele.
- **Precondiții:** Peste 25 de facturi.
- **Pași:**
  1. „Sort” = „Newest first”, „Oldest first”, „Largest amount”.
  2. Folosește „Next” / „Previous”.
- **Rezultat așteptat:** 25 de rânduri pe pagină; textul „Showing 26 to 50 of <n>”; filtrele rămân la schimbarea paginii.
- **Unde verific:** `/dashboard/payments`.
- **Automatizat de:** `tests/merchant-analytics.test.ts`.

#### TC-DASH-11 — Export CSV (P1)
- **Scop:** Exportul conține exact ce vezi, cu coloanele de taxe și net, și e protejat.
- **Precondiții:** Filtre aplicate.
- **Pași:**
  1. Apasă „Export CSV”.
  2. Deschide fișierul în Excel.
  3. Creează o factură cu `order_id` = `=HYPERLINK("http://x","y")` și exportă din nou.
  4. Exportă de 11 ori în 10 minute.
- **Rezultat așteptat:** „Download started.” Coloanele originale plus `store_name`, `amount_currency`, `requested_amount`, `fee_balance_accrual_usd`, `whitelabel_surcharge_usd`, `total_fees_usd`, `net_usd` (completate doar pentru facturile plătite). Celulele care încep cu `=`, `+`, `-`, `@` sunt neutralizate (nu devin formule). Peste 50.000 de rânduri: antetul `X-Payvify-Export-Truncated: true` și mesajul „Downloaded the first 50,000 invoices. Narrow the dates to export the rest.” A 11-a cerere: 429 cu `Retry-After`. Plățile pe Base Sepolia sunt excluse.
- **Unde verific:** Fișierul CSV.
- **Automatizat de:** `tests/merchant-analytics.test.ts` (Gross - Fees = Net, protecția la injecție), `tests/outbound-and-csv.test.ts`.

#### TC-DASH-12 — Detaliul plății: sumele (P1)
- **Scop:** Pagina „Payment details” arată sumele și taxele corecte.
- **Precondiții:** O plată prin router și una directă.
- **Pași:**
  1. Deschide fiecare din „Payments”.
  2. Citește cardul „Amount”.
- **Rezultat așteptat:** „Amount requested”, „Value in US dollars”, „Coin amount”, „Platform fee”, „White-label surcharge”, „Sent to your wallet”, „You keep after all fees”. Router: taxa on-chain în „Platform fee”. Directă: „Sent to your wallet” = totul, taxa apare ca acumulare pe sold. Pentru o factură neplătită: „Nothing yet”.
- **Unde verific:** `/dashboard/payments/<id>`.
- **Automatizat de:** `tests/merchant-analytics.test.ts`.

#### TC-DASH-13 — Detaliul plății: cronologie, tranzacție, link (P1)
- **Scop:** Cronologia, tranzacția și linkul de checkout sunt corecte și au linkuri de explorer.
- **Precondiții:** O plată BTC plătită și una în așteptare.
- **Pași:**
  1. Citește „Timeline”, „Transaction and wallets”, „Checkout link”, „Description and metadata”.
  2. Apasă „Open checkout”, „Copy checkout link”, „View address”.
- **Rezultat așteptat:** Pași de tipul „Invoice created”, „Coin chosen by the customer” (fără oră; „The time of the choice is not recorded.”), „Transaction detected”, „Confirmations”, „Verified on-chain”, „Paid”; pentru o factură deschisă „Waiting for the payment” și „Expires”. „Settlement”: „Split on-chain: the fee is taken inside the payment” sau „Straight to your wallet: any fee goes on your fee balance”. Linkurile de explorer duc la rețeaua corectă. Metadata apare formatată; „Return link after payment” când există `success_url`.
- **Unde verific:** `/dashboard/payments/<id>`.
- **Automatizat de:** `tests/merchant-analytics.test.ts` (timeline).

#### TC-DASH-14 — Detaliul plății: webhook-uri, sold de taxe, AML (P2)
- **Scop:** Secțiunile de livrări, intrări pe sold și screening sunt corecte.
- **Precondiții:** O plată directă cu webhook; o plată semnalată AML (TC-INV-32); o plată a soldului.
- **Pași:**
  1. Deschide fiecare plată și citește „Webhook deliveries”, „Fee balance entries”, caseta AML.
- **Rezultat așteptat:** Tabelul de livrări („Sent (UTC)”, „Event”, „Result”, „HTTP status”, „Attempt”, „Response”) și butonul „Resend webhook”. „Fee balance entries” listează acumularea; pentru router: „None: the fee of this payment was taken on-chain.” Plata AML: „Flagged by the address screening” cu „Category”, „Address”, „Screened”. Plata soldului: „This invoice paid your Payvify fee balance. It is not a customer payment, so it is not counted in your...”.
- **Unde verific:** `/dashboard/payments/<id>`.
- **Automatizat de:** `tests/merchant-analytics.test.ts`.

#### TC-DASH-15 — Plata altui comerciant sau inexistentă (P1)
- **Scop:** Nu poți vedea plata altui cont.
- **Precondiții:** ID-ul unei facturi a lui `qa_merchant_b`.
- **Pași:**
  1. Logat ca `qa_merchant_a`, deschide `/dashboard/payments/<id-ul lui b>` și `/dashboard/payments/inv_00000000000000000000`.
- **Rezultat așteptat:** HTTP 404 cu „Payment not found” și „There is no invoice with this ID in your stores...”.
- **Unde verific:** Browser, DevTools (status 404, nu 200).
- **Automatizat de:** Manual.

#### TC-DASH-16 — Rapoarte: extrasul lunar (P1)
- **Scop:** Extrasul lunar adună corect și se potrivește cu plățile.
- **Precondiții:** Plăți în luna curentă (router, directe, white-label).
- **Pași:**
  1. Deschide `/dashboard/reports`, alege „Month” și „Store” (sau „All stores”), apasă „Show statement”.
  2. Citește liniile „Gross volume”, „On-chain fees”, „Received in your wallets”, „Fee-balance accruals”, „White-label surcharges”, „Net after all fees”.
  3. Trimite `?store=<id-ul altui cont>` în URL.
- **Rezultat așteptat:** „Received in your wallets” = „Gross volume” - „On-chain fees”; „Net after all fees” = „Gross volume” - toate taxele. O plată contează în luna în care a fost plătită. Plățile soldului de taxe și Base Sepolia sunt excluse. Magazin străin: „That store is not one of yours, so all your stores are shown.”
- **Unde verific:** `/dashboard/reports`; compară cu Payments.
- **Automatizat de:** `tests/payment-links.test.ts` (aritmetica extrasului).

#### TC-DASH-17 — Rapoarte: pe monedă, pe zi, ultimele 12 luni (P2)
- **Scop:** Tabelele de detaliu și rezumatul anual sunt corecte.
- **Precondiții:** Ca mai sus.
- **Pași:**
  1. Citește „By coin and network” („Coin and network”, „Payments”, „Gross”, „Fees”, „Net”, „Share”), „By day (UTC)” și „Last 12 months”.
  2. Apasă linkul unei luni din „Last 12 months”.
- **Rezultat așteptat:** Sumele per monedă și per zi adună totalul (rotunjire la cent pe plată). Zilele fără plăți nu sunt listate („Days without payments are not listed.”). Linkul deschide extrasul lunii.
- **Unde verific:** `/dashboard/reports`.
- **Automatizat de:** Manual.

#### TC-DASH-18 — Rapoarte: CSV și tipărire (P2)
- **Scop:** Extrasul se descarcă în CSV și se tipărește singur.
- **Precondiții:** Ca mai sus.
- **Pași:**
  1. Apasă „Download CSV”.
  2. Apasă „Print or save as PDF”.
  3. Descarcă de 21 de ori în 10 minute.
- **Rezultat așteptat:** CSV fără formule active; numele fișierului e ASCII. Tipărirea conține doar extrasul (fără navigare). A 21-a cerere: refuz de limită (20 per 10 minute).
- **Unde verific:** Fișier; previzualizarea de tipărire.
- **Automatizat de:** `tests/payment-links.test.ts` (protecția CSV).

#### TC-DASH-19 — Centrul de integrări (P2)
- **Scop:** Pagina „Integrations” oferă pluginurile, cheile de lipit și ghidurile.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Deschide `/dashboard/integrations`.
  2. Citește secțiunile „Plugins”, „What to paste into a plugin”, „Guides”.
  3. Apasă „Copy SHA-256”, „Installation guide”, „Open Developers for the key and secret”.
- **Rezultat așteptat:** Cele 6 pluginuri cu versiune, mărime, „Requires”, „Tested with”, „SHA-256”. Pentru fiecare magazin: „API key” (doar începutul, „Starts like this. Reveal the full key under Developers.”), „Webhook secret”, „Callback URL (API)”, „Store ID”, „Created”. Instrucțiunea de verificare a hash-ului (`shasum -a 256 file.zip`, `Get-FileHash file.zip`).
- **Unde verific:** `/dashboard/integrations`.
- **Automatizat de:** `tests/integrations-pages.test.ts` (parțial).

#### TC-DASH-20 — Developers: afișarea cheii și a secretului (P1)
- **Scop:** Cheia și secretul se arată doar după confirmare (și cod, cu 2FA), 2 minute, și se înregistrează.
- **Precondiții:** `qa_merchant_a` (fără 2FA) și `qa_merchant_b` (cu 2FA).
- **Pași:**
  1. `/dashboard/developers` > „Reveal key”: în dialogul „Show the API key of <magazin>?” apasă „Show key”.
  2. Pe `qa_merchant_b`: „Reveal webhook secret”, „Send code”, introdu codul în „One-time code”, „Show secret”.
  3. Așteaptă 2 minute.
  4. Apasă „Copy ID” lângă „Store ID (merchant_id)”.
- **Rezultat așteptat:** Fără 2FA: dialogul spune „Two-factor authentication is off, so no code is needed. Turn it on ...” și pagina are avertismentul „Two-factor authentication is off, so anyone signed in to your account can show these keys without a code.” Cu 2FA: butonul de confirmare e activ doar cu 6 cifre. Valoarea apare cu „Shown for 2 minutes. Copy it into your server or plugin settings.” și dispare după 2 minute. Răspunsul API are `Cache-Control: no-store`. „Account activity” are `MERCHANT_API_SECRET_REVEALED` (fără valoare).
- **Unde verific:** `/dashboard/developers`; `/dashboard/security`.
- **Automatizat de:** `tests/merchant-account.test.ts` (parțial).

#### TC-DASH-21 — Developers: rotirea cheii și a secretului (P1)
- **Scop:** Rotirea creează o valoare nouă, iar cea veche nu mai funcționează imediat.
- **Precondiții:** Un plugin sau script care folosește cheia curentă.
- **Pași:**
  1. „Rotate key”: citește dialogul „Rotate the API key of <magazin>?” și apasă „Rotate key”.
  2. Creează o factură cu cheia veche, apoi cu cea nouă.
  3. „Rotate secret” și „Send test webhook” cu receptorul având secretul vechi, apoi cel nou.
- **Rezultat așteptat:** Dialogul avertizează că valoarea curentă „stops working immediately”. Mesajul „New API key created. The previous key no longer works: paste this one into your server or plugin now.” Cheia veche: 401; cea nouă: 201. Secretul: „New webhook secret created. Webhooks are signed with it from now on...”. Evenimentele `MERCHANT_API_KEY_ROTATED`, `MERCHANT_WEBHOOK_SECRET_ROTATED`. Limite: 10 afișări și 10 rotiri pe oră.
- **Unde verific:** `/dashboard/developers`; `/dashboard/security`.
- **Automatizat de:** Manual.

#### TC-DASH-22 — Developers: quickstart și referință (P3)
- **Scop:** Exemplele de cod sunt utilizabile și faptele afișate sunt corecte.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Secțiunea „API quickstart”: filele „curl”, „Node.js”, „PHP” (navigare cu săgețile).
  2. Citește „How the API and webhooks work”.
- **Rezultat așteptat:** Exemplele conțin locuri de înlocuit pentru cheie și secret (niciodată valori reale). Faptele: 120 de cereri pe minut la creare, 180 la citire, 2xx în 8 secunde, 5 încercări, reîncercări la 2, 10, 30 de minute și 2 ore, sweep la 15 minute, fără testnet.
- **Unde verific:** `/dashboard/developers`.
- **Automatizat de:** `tests/webhook-test-send.test.ts` (placeholder-ele quickstart).

#### TC-DASH-23 — Spațiul Developer de pe Home (P2)
- **Scop:** Filele „Stores & API Keys (<n>)”, „Webhook Delivery Logs (<n>)”, „Create invoice (live)”, „2FA & Wallet Locks” funcționează.
- **Precondiții:** Mod „Developer & Stores”.
- **Pași:**
  1. În „Webhook Delivery Logs” apasă „Inspect JSON” și „Resend Webhook” pe o livrare.
  2. În „Create invoice (live)” completează „Store”, „Order ID”, „Amount (USD)”, „Token / Chain”, opțional „Callback Override”, apasă „Create Invoice”; apoi „Details” pe rând.
  3. În „2FA & Wallet Locks” citește trimiterea spre Security.
- **Rezultat așteptat:** Nota „These invoices are real, exactly as your server would create them: anyone with the link can pay them...”. Factura apare în tabel („Invoice ID”, „Order ID”, „Pay Amount”, „Mode & Network”, „Status”, „Actions”). Inspectorul arată payload-ul formatat. Butoanele „REST API v1 Docs”, „Developers”, „Webhooks”, „Plugins and integrations” din bara de sus duc la `/docs`, `/dashboard/developers`, `/dashboard/webhooks`, `/dashboard/integrations`.
- **Unde verific:** Home.
- **Automatizat de:** Manual.

#### TC-DASH-24 — Spațiul Freelancer de pe Home (P2)
- **Scop:** Indicatorii, pagina publică, bio și registrul contabil funcționează.
- **Precondiții:** Mod „Freelancer (No-Code)”, câteva plăți.
- **Pași:**
  1. Citește cardurile „Net in Wallet (Settled)”, „Gross Payment”, „Platform Routing Fees (<taxa>%)”, „Receiving Wallet”.
  2. Cardul „Public Freelancer Payment Page”: copiază linkul, deschide pagina, editează „Public Bio & Services Tagline” și apasă „Save Public Bio”.
  3. „Net Income & Accounting Ledger”: citește coloanele și apasă „Export CSV”.
- **Rezultat așteptat:** Indicatorii au aceleași valori ca Reports pentru tot istoricul (net după toate taxele). Bio-ul salvat: „Saved public bio on /@<username>.” și apare pe pagina publică. Registrul: „Date & Memo”, „Gross Payment”, „Platform Fee”, „Net in Wallet”, „Explorer Receipt”, cu ore UTC.
- **Unde verific:** Home; `/@<username>`.
- **Automatizat de:** Manual.

#### TC-DASH-25 — Panoul de afiliat (P3)
- **Scop:** Comerciantul își vede linkurile de afiliere, statisticile și își setează portofelul de plată a comisioanelor.
- **Precondiții:** Mod „Affiliates (20%)”.
- **Pași:**
  1. Citește „Referral Links & Multi-Chain Revenue Share”: „Primary Homepage Referral Link”, „Direct Merchant Registration Link”, butonul „Copy”.
  2. Citește „Total Clicks”, „Referred Merchants”, „Active Share Rate”, „Unpaid Balance”, „Lifetime Earned” și bara „Progress Toward Minimum Payout Threshold”.
  3. În „Preferred Non-Custodial Affiliate Payout Wallet” alege „Payout Network”, „Stablecoin Asset”, completează „Destination Wallet Address” și apasă „Save Affiliate Payout Wallet”.
- **Rezultat așteptat:** „Affiliate payout destination verified and saved.” Linkurile conțin `?ref=<cod>`. Pragul de plată este cel din setări (implicit 10 USD). Listele „Recent Commission Ledger” și „Completed Payout Receipts” (sau mesajele goale).
- **Unde verific:** Home.
- **Automatizat de:** `e2e:guards` (plata comisioanelor de către admin).

#### TC-DASH-26 — Turul ghidat (P3)
- **Scop:** Ghidul platformei pornește, avansează pe pagini și poate fi oprit.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Apasă „Platform guide” din bara de secțiuni.
  2. „Start on this page”, apoi „Next” / „Back” (și săgețile tastaturii), „Close”.
  3. „Start from the beginning”; la finalul unei pagini „Continue to <pagina următoare>”; bifează „Don't show the guide automatically again”; „Close guide”.
  4. „Show the guide automatically again”.
- **Rezultat așteptat:** Fiecare pas evidențiază elementul descris pe pagina corectă. Escape închide. Alegerea „nu mai arăta” se păstrează pe cont și în browser. Pașii „Fee balance” și „White-label checkout” citează taxa, suprataxa și pragul din setări (implicit 0.5%, 0.5% și $20,000); nicăieri nu apare `{{`.
- **Unde verific:** Dashboard.
- **Automatizat de:** `tests/tour.test.ts` (toate țintele `data-tour` există; tokenurile sunt valide și înlocuite), `tests/dynamic-g56.test.ts`.

#### TC-DASH-27 — Dashboard pe telefon și tipărire (P2)
- **Scop:** Dashboard-ul este utilizabil la 360 px și se tipărește curat.
- **Precondiții:** Telefon sau DevTools 360 px.
- **Pași:**
  1. Deschide fiecare secțiune la 360 px.
  2. Tipărește Payments și Reports.
- **Rezultat așteptat:** Bara de secțiuni derulează lateral și ține secțiunea curentă vizibilă; țintele de atingere au cel puțin 40 px; tabelele devin carduri sau derulează în container; la tipărire navigarea este ascunsă.
- **Unde verific:** Telefon; previzualizarea de tipărire.
- **Automatizat de:** Manual.

---

## 9. Pluginuri

Pregătire comună: un magazin Payvify dedicat fiecărei platforme (de ex. „QA WooCommerce”), cu adrese pe toate rețelele, cheia `pvf_live_...` (48 de caractere hex după prefix) și secretul `whsec_...` copiate din Dashboard > „Developers” (TC-DASH-20). Un site de test al platformei pe HTTPS public (webhook-ul trebuie să ajungă la el). Plata reală se face întotdeauna în USDC pe Base sau Solana, 1 USD. Când ghidurile de integrare spun „Dashboard > Payment methods”, este vorba de panoul „Payment methods” de pe Home (nu de o secțiune separată din bara de navigare).

### 9.1 Cazuri comune tuturor pluginurilor

#### TC-PLG-01 — Integritatea descărcării (P1)
- **Scop:** Fiecare zip descărcat are exact SHA-256 afișat pe site.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Descarcă `https://payvify.io/downloads/payvify-woocommerce.zip`, `payvify-easy-digital-downloads.zip`, `payvify-prestashop.zip`, `payvify.ocmod.zip`, `payvify-magento2.zip`, `payvify-whmcs.zip`.
  2. Calculează SHA-256 (PowerShell `Get-FileHash <fișier> -Algorithm SHA256`) și compară cu pagina de integrare și cu Dashboard > „Integrations”.
- **Rezultat așteptat:** Hash-urile și mărimile coincid în toate cele trei locuri. Numele OpenCart este exact `payvify.ocmod.zip` (alt nume strică instalarea).
- **Unde verific:** Terminal; paginile de integrare.
- **Automatizat de:** `http.plugin-downloads`, `static.coverage.plugin-manifest`.

#### TC-PLG-02 — Alegerea monedelor în plugin (P1)
- **Scop:** „Coins offered” permite alegerea clientului (implicit) sau una din cele 22 de perechi.
- **Precondiții:** Un plugin instalat.
- **Pași:**
  1. Lasă „Coins offered” pe opțiunea „Customer chooses on the Payvify payment page” și plasează o comandă.
  2. Alege „USDC on Base” și plasează altă comandă.
- **Rezultat așteptat:** 1: factura se creează fără `network`/`currency`; pagina Payvify cere alegerea. 2: factura se creează cu `network: "base"`, `currency: "USDC"`; pagina arată direct instrucțiunile. Lista conține toate cele 22 de perechi.
- **Unde verific:** Pagina Payvify; Dashboard > Payments (coloana „Coin and network”).
- **Automatizat de:** `static.coverage.plugin-rails`, testele unitare ale fiecărui plugin.

#### TC-PLG-03 — Webhook blocat, comanda se actualizează totuși [cost] (P1)
- **Scop:** Cu webhook-ul blocat de firewall, verificarea la întoarcere și cron-ul pluginului marchează comanda plătită.
- **Precondiții:** O regulă de firewall/WAF care blochează POST spre URL-ul de webhook al pluginului (sau secret greșit în plugin).
- **Pași:**
  1. Plătește o comandă de 1 USD; NU te întoarce în magazin.
  2. Așteaptă rularea cron-ului pluginului (WooCommerce/EDD 10 minute, Magento 5 minute, OpenCart oră / Check URL, PrestaShop URL de cron, WHMCS după cron-ul WHMCS).
  3. Pe altă comandă, întoarce-te în magazin cu „Return to Merchant Store”.
- **Rezultat așteptat:** Ambele comenzi devin plătite fără webhook. Dashboard > „Webhooks” arată livrările eșuate (de ex. 403 de la firewall).
- **Unde verific:** Comenzile din platformă; Dashboard > Webhooks.
- **Automatizat de:** Testele e2e de plugin („polling with the webhook withheld”).

#### TC-PLG-04 — Webhook falsificat sau vechi este refuzat (P1)
- **Scop:** Pluginul verifică semnătura, timestamp-ul, legătura factură-comandă și suma înainte de orice schimbare.
- **Precondiții:** URL-ul de webhook al pluginului; un corp de webhook real salvat din logul tău.
- **Pași:**
  1. Trimite cu curl corpul cu semnătura greșită.
  2. Trimite un corp semnat corect, dar cu `timestamp` de acum o oră.
  3. Trimite un corp semnat corect cu `invoice_id` al altei comenzi.
  4. Trimite un corp semnat corect cu `requested_amount` diferit de totalul comenzii.
  5. Trimite un GET pe URL-ul de webhook.
- **Rezultat așteptat:** 1: 401. 2: 400. 3: 400. 4: 200 dar comanda NU se schimbă; se adaugă o notă de revizuire (o singură dată). 5: 405. Niciun răspuns nu redirecționează.
- **Unde verific:** Comanda; logul pluginului.
- **Automatizat de:** Testele unitare și e2e ale fiecărui plugin.

#### TC-PLG-05 — Plătit o singură dată (P1)
- **Scop:** Un al doilea webhook pentru aceeași plată nu schimbă nimic; o a doua plată pe aceeași comandă primește doar o notă.
- **Precondiții:** O comandă deja plătită.
- **Pași:**
  1. Din Dashboard > Payments apasă „Resend webhook” pe factura comenzii.
- **Rezultat așteptat:** Răspuns 2xx, comanda neschimbată, fără notă nouă de plată.
- **Unde verific:** Comanda.
- **Automatizat de:** Testele e2e de plugin („the same webhook again changes nothing”).

#### TC-PLG-06 — Secretele nu apar niciodată (P1)
- **Scop:** Pagina de setări și logurile pluginului nu conțin cheia sau secretul.
- **Precondiții:** Setări salvate; log de depanare pornit.
- **Pași:**
  1. View Source pe pagina de setări; caută `pvf_live_` și `whsec_` (valoarea ta).
  2. Caută aceleași valori în logurile pluginului.
- **Rezultat așteptat:** Câmpurile parolă sunt goale (sau „Saved”), fără valoare în HTML. Logurile nu conțin cheia sau secretul.
- **Unde verific:** Browser; fișierele de log.
- **Automatizat de:** Testele unitare și e2e ale fiecărui plugin.

### 9.2 WooCommerce (`payvify-woocommerce.zip`, 2.0.0)

#### TC-WOO-01 — Instalare din zip (P1)
- **Scop:** Pluginul se instalează și se activează din panoul WordPress.
- **Precondiții:** WordPress 6.0+, WooCommerce 7.0+, PHP 7.4+, monedă USD sau EUR.
- **Pași:**
  1. Plugins > Add New Plugin > Upload Plugin, alege zip-ul, Install Now, Activate Plugin.
- **Rezultat așteptat:** „Payvify for WooCommerce” activ în Plugins > Installed Plugins, cu linkul „Settings”. Fără WooCommerce activ apare notificarea „Payvify for WooCommerce needs the WooCommerce plugin...”.
- **Unde verific:** WordPress admin.
- **Automatizat de:** `scripts/plugin-tests/wordpress/e2e.mjs`.

#### TC-WOO-02 — Setări și validare (P1)
- **Scop:** Setările se salvează, valorile greșite sunt refuzate și secretele nu se afișează.
- **Precondiții:** TC-WOO-01.
- **Pași:**
  1. WooCommerce > Settings > Payments > „Payvify (crypto)”. Completează „Enabled” („Offer Payvify crypto payments at checkout”), „Title shown at checkout”, „Description”, „API key”, „Webhook secret”, „Coins offered”, „Payvify URL” (`https://payvify.io`), opțional „Debug log”. Salvează.
  2. Salvează o cheie greșită (de ex. `pvf_live_123`).
  3. Salvează cu câmpurile cheie/secret goale.
- **Rezultat așteptat:** 1: „Your settings have been saved.”, câmpurile cheie/secret arată „Saved. Leave empty to keep it, or paste a new one.”; „Webhook URL” afișat doar pentru citire. 2: „The API key was not saved: it must be pvf_live_ followed by 48 characters (0-9 and a-f)...”; cheia veche rămâne. 3: valorile salvate rămân.
- **Unde verific:** Pagina de setări.
- **Automatizat de:** `scripts/plugin-tests/wordpress/run-unit.mjs`, `e2e.mjs`.

#### TC-WOO-03 — Test connection (P1)
- **Scop:** Butonul verifică cheia fără să creeze facturi.
- **Precondiții:** TC-WOO-02.
- **Pași:**
  1. Apasă „Test connection” cu cheia corectă, cu o cheie rotită (TC-DASH-21), cu URL-ul schimbat pe o adresă inexistentă.
- **Rezultat așteptat:** „Connected. Payvify accepted the API key.”; „Payvify refused the API key. Copy it again from Dashboard > Developers.”; „Payvify could not be reached. Check the Payvify URL and that this server can make outgoing HTTPS requests.” Un cont suspendat: „The Payvify account is suspended. Contact Payvify support.” Peste limită: „Too many tests in a minute. Wait a minute and try again.”
- **Unde verific:** Pagina de setări.
- **Automatizat de:** `e2e.mjs` (Test connection prin admin-ajax, nonce falsificat refuzat).

#### TC-WOO-04 — Checkout clasic și blocks (P1)
- **Scop:** „Pay with crypto” apare în ambele tipuri de checkout și trimite clientul pe pagina Payvify.
- **Precondiții:** O pagină de checkout clasic și una cu blocul Checkout.
- **Pași:**
  1. Adaugă un produs în coș, alege „Pay with crypto”, apasă „Continue to payment” (checkout clasic).
  2. Repetă cu blocul Checkout.
- **Rezultat așteptat:** Redirecționare la `https://payvify.io/pay/inv_...` cu suma comenzii. Nota comenzii: „Payvify invoice <id> created for <sumă> <monedă> (...). Waiting for the customer to pay on the Payvify payment page.” Coșul nu se golește la redirecționare. Factura are `order_id` = ID-ul comenzii, `callback_url` cu `wc-api=wc_payvify_gateway`, `success_url` = pagina „order received”.
- **Unde verific:** Magazinul; Dashboard > Payments.
- **Automatizat de:** `e2e.mjs` (Store API checkout, scriptul `payvify-blocks`).

#### TC-WOO-05 — Plată reală de 1 USD [cost] (P1)
- **Scop:** O comandă reală devine plătită.
- **Precondiții:** Produs de 1 USD.
- **Pași:**
  1. Cumpără produsul, plătește 1 USDC pe Base sau Solana.
  2. Deschide WooCommerce > Orders > comanda.
- **Rezultat așteptat:** Comanda „Processing” (sau „Completed” pentru produse virtuale), ID-ul tranzacției = hash-ul, nota „Payvify payment confirmed: <sumă> <monedă> on <rețea>. Transaction: <hash>”. Panoul comenzii arată „Payvify invoice:” și „Transaction:”.
- **Unde verific:** WooCommerce > Orders.
- **Automatizat de:** `e2e.mjs` (cu mock).

#### TC-WOO-06 — Reutilizare și expirare (P2)
- **Scop:** O factură deschisă este refolosită; după expirare se creează una nouă, iar plata veche întârziată este încă recunoscută.
- **Precondiții:** O comandă neplătită.
- **Pași:**
  1. Revino la plată pentru aceeași comandă cât timp factura e deschisă (fereastra facturii, implicit 30 de minute).
  2. După expirare, încearcă din nou.
- **Rezultat așteptat:** 1: aceeași factură („...was already open for this order and is used again...”). 2: notă „Payvify invoice expired without payment” (o dată), apoi factură nouă.
- **Unde verific:** Notele comenzii.
- **Automatizat de:** `e2e.mjs`.

#### TC-WOO-07 — Sumă greșită (revizuire manuală) (P2)
- **Scop:** O plată cu altă sumă decât totalul nu marchează comanda plătită.
- **Precondiții:** O comandă editată (total schimbat) după ce clientul a început plata.
- **Pași:**
  1. Plătește factura veche.
- **Rezultat așteptat:** Nota „Payvify payment needs manual review” cu sumele; statusul rămâne neschimbat.
- **Unde verific:** Comanda.
- **Automatizat de:** `run-unit.mjs`, `e2e.mjs`.

#### TC-WOO-08 — Monedele magazinului (P2)
- **Scop:** EUR funcționează; alte monede ascund metoda.
- **Precondiții:** Posibilitatea de a schimba moneda magazinului.
- **Pași:**
  1. Setează EUR, plasează o comandă.
  2. Setează GBP.
- **Rezultat așteptat:** EUR: factura are `amount_currency: "EUR"`. GBP: Payvify nu apare la checkout; notificarea de admin „Payvify is hidden at checkout because your store currency is GBP...”.
- **Unde verific:** Checkout; admin.
- **Automatizat de:** `e2e.mjs` (EUR, GBP ascuns).

#### TC-WOO-09 — Actualizare de la 1.x și dezinstalare (P2)
- **Scop:** Actualizarea păstrează setările și adresa webhook-ului; dezactivarea oprește cron-ul.
- **Precondiții:** Un site cu versiunea 1.x configurată.
- **Pași:**
  1. Încarcă zip-ul 2.0.0 și alege „Replace current with uploaded”.
  2. Dezactivează pluginul; verifică evenimentele cron (de ex. cu WP Crontrol) după `payvify_wc_poll_invoices`.
- **Rezultat așteptat:** Setările, ID-ul gateway-ului `payvify_crypto` și webhook-ul `?wc-api=wc_payvify_gateway` rămân. Dezactivarea șterge evenimentul cron; reactivarea îl recreează.
- **Unde verific:** WordPress admin.
- **Automatizat de:** `run-unit.mjs` (upgrade 1.x).

#### TC-WOO-10 — Logul de depanare (P3)
- **Scop:** Logul are intrări utile și nicio valoare secretă.
- **Precondiții:** „Debug log” pornit.
- **Pași:**
  1. WooCommerce > Status > Logs, sursa „payvify”.
- **Rezultat așteptat:** Intrări pentru creare, webhook, polling; fără cheie sau secret.
- **Unde verific:** WooCommerce > Status > Logs.
- **Automatizat de:** `e2e.mjs`.

### 9.3 Easy Digital Downloads (`payvify-easy-digital-downloads.zip`, 1.0.0)

#### TC-EDD-01 — Instalare și setări (P1)
- **Scop:** Pluginul se instalează și setările se salvează fără să afișeze secretele.
- **Precondiții:** WordPress 6.0+, EDD 3.0+, PHP 7.4+.
- **Pași:**
  1. Plugins > Add New Plugin > Upload Plugin, zip-ul, Install Now, Activate Plugin.
  2. Downloads > Settings > Payments > secțiunea Payvify: „API key”, „Webhook secret”, „Payvify URL”, „Title shown at checkout”, „Coins offered”, „Save Changes”.
- **Rezultat așteptat:** „Payvify for Easy Digital Downloads” activ cu „Settings”. „Settings updated.” și câmpurile cheie/secret „Saved”.
- **Unde verific:** WordPress admin.
- **Automatizat de:** `e2e.mjs`, `run-unit.mjs`.

#### TC-EDD-02 — Test connection și activare gateway (P1)
- **Scop:** Conexiunea se verifică și gateway-ul se pornește din „Active Gateways”.
- **Precondiții:** TC-EDD-01.
- **Pași:**
  1. Apasă „Test connection”.
  2. Downloads > Settings > Payments > General: bifează „Payvify (crypto)” în „Active Gateways”, opțional „Default Gateway”, „Save Changes”.
- **Rezultat așteptat:** „Connected. Payvify accepted the API key.”; linia de stare din secțiunea Payvify: „Payvify is turned on in Active Gateways.”
- **Unde verific:** Setări.
- **Automatizat de:** `e2e.mjs`.

#### TC-EDD-03 — Cumpărare reală de 1 USD [cost] (P1)
- **Scop:** O comandă EDD reală devine „Completed” și clientul primește fișierele.
- **Precondiții:** Un download de 1 USD.
- **Pași:**
  1. Adaugă în coș, alege „Pay with crypto”, apasă „Purchase”, plătește 1 USDC pe Base sau Solana.
  2. Downloads > Orders > comanda.
- **Rezultat așteptat:** Comanda „Completed”, ID-ul tranzacției = hash, nota „Payvify payment confirmed: ...”; clientul primește chitanța și linkurile de descărcare.
- **Unde verific:** Downloads > Orders; emailul clientului.
- **Automatizat de:** `e2e.mjs` (mock).

#### TC-EDD-04 — Webhook blocat și pagina de confirmare (P2)
- **Scop:** Pagina de confirmare verifică statusul și se reîncarcă până la plată; WP-Cron verifică la 10 minute.
- **Precondiții:** Webhook blocat.
- **Pași:**
  1. Plătește și revino la pagina de confirmare.
- **Rezultat așteptat:** Pagina arată un mesaj de așteptare și se reîncarcă la 20 de secunde; comanda devine „Completed” după confirmare. Fără întoarcere, WP-Cron o actualizează în 10 minute (dacă WP-Cron rulează).
- **Unde verific:** Comanda.
- **Automatizat de:** `e2e.mjs`.

#### TC-EDD-05 — Monede și loguri (P3)
- **Scop:** USD/EUR funcționează; erorile sunt înregistrate fără secrete.
- **Precondiții:** Ca mai sus.
- **Pași:**
  1. Setează EUR și cumpără; setează GBP.
  2. Downloads > Tools > Logs > Payment Errors.
- **Rezultat așteptat:** EUR: factura în EUR. GBP: gateway-ul ascuns. Logurile nu conțin cheia sau secretul.
- **Unde verific:** Checkout; loguri.
- **Automatizat de:** `run-unit.mjs`.

### 9.4 PrestaShop (`payvify-prestashop.zip`, 1.0.0)

#### TC-PS-01 — Instalarea modulului (P1)
- **Scop:** Modulul se instalează și creează statusul de comandă propriu.
- **Precondiții:** PrestaShop 1.7.8+ (testat pe 8.2), PHP 7.2+ cu cURL.
- **Pași:**
  1. Modules > Module Manager > „Upload a module”, trage zip-ul.
- **Rezultat așteptat:** „Payvify crypto payments” în Module Manager cu butonul „Configure”; statusul de comandă „Awaiting Payvify payment” creat.
- **Unde verific:** Back office.
- **Automatizat de:** `scripts/plugin-tests/prestashop/e2e/run-e2e.mjs`.

#### TC-PS-02 — Setări (P1)
- **Scop:** Setările se salvează, iar pagina explică ce lipsește.
- **Precondiții:** TC-PS-01.
- **Pași:**
  1. „Configure”: „Enabled” = Yes, „Title shown at checkout”, „Description”, „API key”, „Webhook secret”, „Payvify URL”, „Coins offered”, opțional „Debug log”; Save.
  2. Salvează un URL cu cale (`https://payvify.io/x`).
- **Rezultat așteptat:** „Settings saved.” și caseta verde că Payvify e gata. Înainte de completare, caseta „Payvify is not shown at checkout yet:” listează problemele („No API key is saved...” etc.). URL greșit: „The Payvify URL must be an https address without a path, for example https://payvify.io.” Câmpurile goale păstrează valorile („A key is saved. Leave this empty to keep it.”). Sunt afișate „Webhook address” și „Status check address (cron)”.
- **Unde verific:** Pagina modulului.
- **Automatizat de:** `run-e2e.mjs`, `unit/run-unit.mjs`.

#### TC-PS-03 — Test connection (P1)
- **Scop:** Conexiunea se testează cu mesaje clare.
- **Precondiții:** TC-PS-02.
- **Pași:**
  1. Apasă „Test connection” cu cheia corectă și cu una greșită.
- **Rezultat așteptat:** „Connection works: Payvify accepted the API key.”; „Payvify refused the API key. Copy it again from Dashboard > Developers and save.”
- **Unde verific:** Pagina modulului.
- **Automatizat de:** `run-e2e.mjs`.

#### TC-PS-04 — Checkout și plată reală [cost] (P1)
- **Scop:** Comanda trece prin „Awaiting Payvify payment” și devine „Payment accepted”.
- **Precondiții:** Produs ieftin.
- **Pași:**
  1. Checkout, „Pay with crypto”, plătește 1 USD în USDC pe Base sau Solana.
  2. Orders > Orders > comanda.
- **Rezultat așteptat:** Comanda „Payment accepted”, ID-ul tranzacției = hash, nota „Payvify payment confirmed: <sumă> <monedă> on <rețea>. Transaction: <hash>”; panoul Payvify din pagina comenzii cu factura „Paid” și linkul de explorer.
- **Unde verific:** Back office.
- **Automatizat de:** `run-e2e.mjs` (mock).

#### TC-PS-05 — Adresa de verificare (cron) (P2)
- **Scop:** URL-ul de cron găsește plățile fără webhook și e protejat cu token.
- **Precondiții:** Webhook blocat.
- **Pași:**
  1. Copiază „Status check address (cron)” și apelează-l; apoi cu un token greșit.
  2. Apasă „Create a new status check address” și confirmă.
- **Rezultat așteptat:** Apelul corect verifică până la 20 de facturi din ultimele 48 de ore; „Last run:” se actualizează. Token greșit: 403. După regenerare: „A new cron link was created. Update your cron job with it; the old link no longer works.”
- **Unde verific:** Pagina modulului.
- **Automatizat de:** `run-e2e.mjs`.

#### TC-PS-06 — Factura nu poate fi creată (P2)
- **Scop:** Clientul primește opțiuni clare când Payvify refuză factura.
- **Precondiții:** Cheie rotită (refuz 401) sau monedă pe pauză.
- **Pași:**
  1. Plasează o comandă cu „Pay with crypto”.
- **Rezultat așteptat:** Pagina de eroare cu „Try again” și „Choose another payment method”; a doua opțiune anulează comanda fără email și reface coșul (nu apare dacă s-a folosit un voucher). Eroarea apare în logul modulului.
- **Unde verific:** Storefront; logul.
- **Automatizat de:** `run-e2e.mjs`.

#### TC-PS-07 — Monede și conversie (P2)
- **Scop:** USD/EUR se trimit direct; alte monede se convertesc cu cursurile magazinului.
- **Precondiții:** Monedele USD, EUR, GBP configurate.
- **Pași:**
  1. Comandă în EUR; comandă în GBP.
- **Rezultat așteptat:** EUR: `amount_currency: "EUR"`. GBP: convertit în USD cu cursul magazinului, cursul salvat. Monedele fără curs USD sunt listate pe pagina de setări.
- **Unde verific:** Factura; pagina modulului.
- **Automatizat de:** `run-e2e.mjs`.

#### TC-PS-08 — Dezinstalare și reinstalare (P3)
- **Scop:** Dezinstalarea șterge setările, dar păstrează tabelele și statusul.
- **Precondiții:** Modul configurat.
- **Pași:**
  1. Dezinstalează și reinstalează modulul.
- **Rezultat așteptat:** Cheia și secretul șterse; tabelele `ps_payvify_order`, `ps_payvify_note` și statusul de comandă păstrate și refolosite.
- **Unde verific:** Back office; baza magazinului.
- **Automatizat de:** `run-e2e.mjs --reinstall`.

### 9.5 OpenCart (`payvify.ocmod.zip`, 1.0.0)

#### TC-OC-01 — Încărcare și instalare (P1)
- **Scop:** Extensia se instalează prin Extension Installer.
- **Precondiții:** OpenCart 4.0.2.0+ (testat 4.0.2.3 și 4.1.0.4), PHP 8.0+ cu cURL.
- **Pași:**
  1. Extensions > Installer > Upload, alege `payvify.ocmod.zip`; pe rândul „Payvify Crypto Payments” apasă Install.
  2. Extensions > Extensions > Payments: Install, apoi Edit.
- **Rezultat așteptat:** Rândul „Payvify Crypto Payments” cu Uninstall. Pagina de setări are secțiunile „Connection”, „Checkout”, „Order statuses” și „Payment notifications and checks”. Instalarea adaugă o verificare orară în Extensions > Cron Jobs.
- **Unde verific:** Admin OpenCart.
- **Automatizat de:** `scripts/plugin-tests/opencart/e2e/run.mjs`.

#### TC-OC-02 — Setări și Test connection (P1)
- **Scop:** Setările se salvează și conexiunea se testează.
- **Precondiții:** TC-OC-01.
- **Pași:**
  1. Completează „API key”, „Webhook secret”, „Payvify URL”, „Status” = on, „Coins offered”, „Order status while waiting for payment” = Pending, „Order status after payment” = Processing; Save.
  2. Reîncarcă pagina; apasă Test connection (cheie corectă, apoi greșită).
- **Rezultat așteptat:** „Payvify settings saved.”; sub „API key” apare „Saved (ends in ...)” (doar ultimele 4 caractere). „Connected. Payvify accepted the API key.” Setările invalide sunt refuzate.
- **Unde verific:** Setări.
- **Automatizat de:** `run.mjs`, `run-unit.mjs`.

#### TC-OC-03 — Checkout și plată reală [cost] (P1)
- **Scop:** Comanda devine „Processing” după plată.
- **Precondiții:** Produs ieftin.
- **Pași:**
  1. Checkout, „Pay with crypto”, „Confirm Order”, plătește 1 USD.
  2. Sales > Orders > comanda, fila Payvify.
- **Rezultat așteptat:** Comanda „Processing”, ID-ul tranzacției = hash, nota „Payvify payment confirmed: ...” în istoric; fila Payvify cu factura „Paid” și linkul de explorer.
- **Unde verific:** Admin OpenCart.
- **Automatizat de:** `run.mjs` (mock).

#### TC-OC-04 — Verificările fără webhook (P2)
- **Scop:** Check URL-ul și cron-ul OpenCart găsesc plățile; butonul din comandă verifică manual.
- **Precondiții:** Webhook blocat.
- **Pași:**
  1. Apelează „Check URL” din setări (`index.php?route=extension/payvify/payment/payvify.cron&token=<token>`); apoi cu token greșit.
  2. Rulează cron-ul OpenCart (`index.php?route=cron/cron`).
  3. În fila Payvify a unei comenzi apasă „Check payment status now”.
- **Rezultat așteptat:** Răspuns JSON de tipul `{"checked":<n>,...}`; token greșit refuzat. „Last hourly check” arată o oră recentă. Comanda devine plătită.
- **Unde verific:** Setări; comanda.
- **Automatizat de:** `run.mjs`.

#### TC-OC-05 — Expirare, plată nouă, coș schimbat (P2)
- **Scop:** O factură expirată primește o notă; coșul schimbat nu este taxat pe comanda veche.
- **Precondiții:** O comandă cu factură expirată.
- **Pași:**
  1. Revino la plată după expirare; schimbă coșul înainte să plătești din nou.
- **Rezultat așteptat:** Notă de expirare (o dată); factură nouă; comanda veche nu este taxată pentru coșul nou.
- **Unde verific:** Comanda.
- **Automatizat de:** `run.mjs`.

#### TC-OC-06 — Monede, dezinstalare, loguri (P3)
- **Scop:** EUR direct, GBP convertit; dezinstalarea păstrează evidența; logurile sunt curate.
- **Precondiții:** Ca mai sus.
- **Pași:**
  1. Comenzi în EUR și GBP.
  2. Dezinstalează extensia.
  3. Citește `system/storage/logs/payvify.log`.
- **Rezultat așteptat:** EUR trimis ca EUR; GBP convertit în USD cu cursul OpenCart, cursul în istoric. Tabelul `payvify_order` rămâne după dezinstalare. Logul nu conține cheia sau secretul.
- **Unde verific:** Comenzi; server.
- **Automatizat de:** `run.mjs`.

### 9.6 Magento 2 (`payvify-magento2.zip`, 1.0.0)

Atenție: modulul a fost testat doar cu substituenți Magento și API simulat. Cazurile de mai jos pe un Magento 2.4 real sunt obligatorii înainte de a-l anunța.

#### TC-MG-01 — Copiere și activare (P1)
- **Scop:** Modulul se instalează cu `bin/magento`.
- **Precondiții:** Magento Open Source / Adobe Commerce 2.4.6+, PHP 8.1+ cu cURL, acces SSH.
- **Pași:**
  1. Verifică SHA-256 al zip-ului (TC-PLG-01); dezarhivează în rădăcina Magento (`unzip payvify-magento2.zip`).
  2. `bin/magento module:enable Payvify_Payment`, `bin/magento setup:upgrade`, `bin/magento setup:di:compile`, `bin/magento setup:static-content:deploy -f`, `bin/magento cache:flush`.
  3. `bin/magento module:status Payvify_Payment`.
- **Rezultat așteptat:** Fișierul `app/code/Payvify/Payment/registration.php` există; „Module is enabled”; compilarea trece fără erori.
- **Unde verific:** Terminalul serverului.
- **Automatizat de:** `scripts/plugin-tests/magento/run.mjs` (doar verificări de fișiere și clase).

#### TC-MG-02 — Setări și Test connection (P1)
- **Scop:** Setările criptate se salvează și conexiunea se testează.
- **Precondiții:** TC-MG-01.
- **Pași:**
  1. Stores > Configuration > Sales > Payment Methods > „Payvify crypto payments”: „Enabled” = Yes, „API key”, „Webhook secret”, „Payvify URL”, „Coins offered”; Save Config.
  2. Apasă Test connection.
- **Rezultat așteptat:** Adresa webhook-ului afișată pe pagină; „Connected. Payvify accepted the API key.” sub buton.
- **Unde verific:** Admin Magento.
- **Automatizat de:** `run.mjs` (unit).

#### TC-MG-03 — Cron Magento (P2)
- **Scop:** Verificarea la 5 minute rulează.
- **Precondiții:** Acces SSH.
- **Pași:**
  1. `crontab -l` ca utilizatorul care deține fișierele; dacă lipsește, `bin/magento cron:install`.
- **Rezultat așteptat:** Liniile dintre „#~ MAGENTO START” și „#~ MAGENTO END”.
- **Unde verific:** Terminal.
- **Automatizat de:** Manual.

#### TC-MG-04 — Checkout și plată reală [cost] (P1)
- **Scop:** Comanda trece din Pending Payment în Processing cu factură Magento.
- **Precondiții:** Temă Luma/Blank (Hyvä nu este suportat).
- **Pași:**
  1. Checkout, „Pay with crypto”, Place Order (redirecționare prin `/payvify/redirect`), plătește 1 USD.
  2. Sales > Orders > comanda.
- **Rezultat așteptat:** Comanda „Processing” cu factură, comentariul „Payvify payment confirmed” cu tranzacția, factura și moneda Payvify în blocul de plată.
- **Unde verific:** Admin Magento.
- **Automatizat de:** `run.mjs --e2e` (mock).

#### TC-MG-05 — Webhook blocat, sumă greșită, monede (P2)
- **Scop:** Cron-ul găsește plățile; sumele greșite primesc notă; EUR și alte monede sunt tratate.
- **Precondiții:** Webhook blocat; magazin cu EUR și altă monedă.
- **Pași:**
  1. Plătește o comandă cu webhook blocat; așteaptă cron-ul (5 minute, până la 20 de comenzi pe rulare).
  2. Comenzi în EUR și GBP.
- **Rezultat așteptat:** Comanda devine plătită fără webhook. EUR trimis ca EUR; GBP prin moneda de bază sau cursul Magento (cursul salvat). O sumă greșită primește o notă o singură dată.
- **Unde verific:** Comenzi; `var/log/payvify.log` (fără secrete).
- **Automatizat de:** `run.mjs --e2e`.

#### TC-MG-06 — Actualizare și dezactivare (P3)
- **Scop:** O versiune nouă se instalează peste cea veche fără pierderea setărilor; dezactivarea scoate metoda din checkout fără să atingă comenzile.
- **Precondiții:** Modulul configurat; o comandă plătită cu Payvify.
- **Pași:**
  1. Copiază fișierele noi peste `app/code/Payvify/Payment`, apoi `bin/magento setup:upgrade`, `bin/magento setup:di:compile`, `bin/magento cache:flush`.
  2. `bin/magento module:disable Payvify_Payment`, `bin/magento setup:upgrade`; verifică checkout-ul și comanda veche; reactivează.
- **Rezultat așteptat:** După actualizare setările (cheie, secret, monede) rămân și Test connection merge. Dezactivat: „Pay with crypto” nu mai apare; comanda veche își păstrează factura, tranzacția și comentariile.
- **Unde verific:** Admin Magento; storefront.
- **Automatizat de:** Manual.

### 9.7 WHMCS (`payvify-whmcs.zip`, 1.0.0)

Atenție: modulul a fost testat fără o licență WHMCS reală (substituenți). Cazurile manuale de mai jos sunt obligatorii.

#### TC-WHMCS-01 — Încărcare și activare (P1)
- **Scop:** Modulul se adaugă în rădăcina WHMCS și se activează.
- **Precondiții:** WHMCS 8.0+, PHP 7.4+ cu cURL, cron WHMCS la 5 minute.
- **Pași:**
  1. Dezarhivează și încarcă în rădăcina WHMCS (folderul cu `configuration.php`).
  2. Configuration > System Settings > Payment Gateways > fila All Payment Gateways > „Payvify Crypto Payments”.
- **Rezultat așteptat:** Fișierele `modules/gateways/payvify.php`, `modules/gateways/callback/payvify.php`, `modules/gateways/payvify/`, `includes/hooks/payvify_poll.php`, `includes/hooks/payvify_pages.php`. Payvify apare la Manage Existing Gateways; „Display Name” pornește ca „Pay with crypto”; „Show on Order Form” bifat.
- **Unde verific:** Admin WHMCS; server.
- **Automatizat de:** `scripts/plugin-tests/whmcs/e2e/run-e2e.mjs` (root WHMCS fals).

#### TC-WHMCS-02 — Setări, note și Test connection (P1)
- **Scop:** Setările se salvează, notele arată ce lipsește, conexiunea se testează.
- **Precondiții:** TC-WHMCS-01.
- **Pași:**
  1. Lipește cheia și secretul, lasă „Payvify URL” `https://payvify.io`, alege „Coins offered”, Save Changes.
  2. În notele din capul setărilor apasă linkul Test connection.
- **Rezultat așteptat:** Lista „To fix” goală; adresa webhook-ului afișată. „Connected. Payvify accepted the API key.” (401 = cheie invalidă, 403 = cont suspendat, altceva = inaccesibil).
- **Unde verific:** Setările gateway-ului.
- **Automatizat de:** `run-unit.mjs`, `run-e2e.mjs`.

#### TC-WHMCS-03 — Plată reală pe o factură WHMCS [cost] (P1)
- **Scop:** O factură WHMCS de 1 USD devine plătită.
- **Precondiții:** Factură de 1 USD pentru propriul client.
- **Pași:**
  1. În zona clientului deschide factura, apasă „Pay Now”, plătește 1 USDC pe Base sau Solana.
  2. Admin: factura, Transactions, Utilities > Logs > Activity Log, Gateway Log.
- **Rezultat așteptat:** Factura „Paid”, tranzacția cu hash-ul ca ID; Activity Log „Payvify payment confirmed: ...”; panoul „Payvify crypto payments” pe pagina de factură din admin. Factura Payvify se creează doar la POST-ul formularului (nu la simpla vizualizare) și se refolosește pentru același sold.
- **Unde verific:** Admin WHMCS.
- **Automatizat de:** `run-e2e.mjs` (mock).

#### TC-WHMCS-04 — Webhook blocat, sold schimbat, monede (P2)
- **Scop:** Cron-ul WHMCS și pagina de întoarcere găsesc plata; un sold schimbat creează altă factură; monedele sunt convertite.
- **Precondiții:** Webhook blocat; o factură cu sold modificat; o monedă fără curs.
- **Pași:**
  1. Plătește cu webhook blocat; așteaptă cron-ul WHMCS.
  2. Schimbă soldul facturii și apasă din nou „Pay Now”.
  3. Folosește o monedă fără curs USD/EUR.
- **Rezultat așteptat:** 1: plata înregistrată o singură dată. 2: factură Payvify nouă; cea veche este încă acceptată dacă e plătită. 3: Payvify ascuns la checkout, notele numesc moneda. Cu „Debug log” pornit, Module Log nu conține cheia sau secretul.
- **Unde verific:** Admin WHMCS.
- **Automatizat de:** `run-unit.mjs`.

#### TC-WHMCS-05 — Actualizare și dezactivare (P3)
- **Scop:** O versiune nouă se încarcă peste cea veche fără pierderea setărilor; dezactivarea scoate Payvify din checkout fără să atingă facturile plătite.
- **Precondiții:** Modulul configurat; o factură plătită cu Payvify.
- **Pași:**
  1. Încarcă fișierele noi peste cele vechi în rădăcina WHMCS; deschide setările gateway-ului și apasă Test connection.
  2. Dezactivează gateway-ul din Payment Gateways; verifică o factură nouă și factura plătită; reactivează-l și reintrodu setările dacă WHMCS le-a șters.
- **Rezultat așteptat:** După actualizare setările rămân și conexiunea merge. Dezactivat: Payvify nu mai apare la plată; factura plătită își păstrează tranzacția cu hash-ul.
- **Unde verific:** Admin WHMCS; zona clientului.
- **Automatizat de:** Manual.

---

## 10. Super admin

Regulă generală: orice acțiune sensibilă cere „step-up” (PIN-ul master sau un cod 2FA curent) și lasă o urmă în Audit Trail. Fereastra de confirmare comună se numește „Confirm admin action”, cu câmpurile „Master PIN” și „2FA or recovery code” („One of the two is enough for most changes; replacing a 2FA factor needs both.”). Prin API, step-up-ul se trimite în antetele `x-payvify-step-up-pin` / `x-payvify-step-up-code`; fără el răspunsul are `code: "STEP_UP_REQUIRED"` și Audit Trail primește `<ACȚIUNE>_STEP_UP_REJECTED`.

#### TC-ADM-01 — Acces refuzat pentru comercianți (P1)
- **Scop:** Doar rolul `super_admin` vede consola.
- **Precondiții:** Logat ca `qa_merchant_a`.
- **Pași:**
  1. Deschide `/admin`, `/admin/merchants`, `/admin/analytics`.
  2. Delogat, deschide `/admin`.
- **Rezultat așteptat:** Comerciant: „403 Forbidden”, „Super Admin Role Required”, „This area is reserved for the platform operator. Your account (qa_merchant_a) does not have access.” cu link spre dashboard. Delogat: redirecționare la `/login`. API-urile `/api/admin/*` răspund 401/403.
- **Unde verific:** Browser.
- **Automatizat de:** `static.route-guards.admin`, `http.api.unauthenticated`, `tests/admin-access.test.ts`.

#### TC-ADM-02 — Deblocarea consolei (PIN + 2FA) (P1)
- **Scop:** Super adminul deblochează consola cu PIN-ul și 2FA.
- **Precondiții:** Cont super admin cu 2FA înrolat.
- **Pași:**
  1. Autentifică-te; deschide `/admin`.
  2. În „Super Admin Security Gate” apasă „Send Telegram OTP” (sau folosește codul din aplicația Authenticator sau un cod de recuperare `XXXX-XXXX-XXXX`).
  3. Completează „6-Digit 2FA Code or Recovery Code *” și „Secondary ADMIN_MASTER_PIN *”, apasă „Unlock Super Admin Control Center”.
- **Rezultat așteptat:** Consola se deschide („Payvify Master Control Center”); deblocarea ține 8 ore. Audit Trail: `ADMIN_CONSOLE_UNLOCKED`. Telegram: alerta de deblocare (dacă „Admin Login & Unlock Alerts” e pornit). Un cod de recuperare folosit nu mai merge a doua oară.
- **Unde verific:** `/admin`; Audit Trail; Telegram.
- **Automatizat de:** `static.route-guards.admin-unlock`, `e2e:guards`.

#### TC-ADM-03 — PIN greșit și limita de deblocare (P1)
- **Scop:** PIN-ul greșit este refuzat, înregistrat și limitat.
- **Precondiții:** Ca mai sus.
- **Pași:**
  1. Introdu un PIN greșit.
  2. Încearcă de 11 ori în 15 minute.
- **Rezultat așteptat:** „Invalid ADMIN_MASTER_PIN.”; Audit Trail `ADMIN_PIN_FAILED`, jurnalul de securitate `ADMIN_MASTER_PIN_FAILED`. Cod 2FA greșit: `ADMIN_UNLOCK_2FA_FAILED`. A 11-a încercare: „Admin PIN rate limit exceeded. Wait 15 minutes.”
- **Unde verific:** Poarta; Audit Trail.
- **Automatizat de:** `static.route-guards.admin-unlock` (comparație în timp constant, limită).

#### TC-ADM-04 — Super admin fără 2FA înrolat (P2)
- **Scop:** Un super admin fără canal 2FA este trimis să se înroleze.
- **Precondiții:** Un super admin de test fără TOTP și fără Telegram.
- **Pași:**
  1. Autentifică-te.
- **Rezultat așteptat:** Redirecționare la `/admin?tab=security`; evenimentul `LOGIN_ADMIN_2FA_ENROLLMENT_REQUIRED`; PIN-ul este cerut în continuare.
- **Unde verific:** Browser; Security Event Stream.
- **Automatizat de:** Manual.

#### TC-ADM-05 — Filele și adresele lor (P2)
- **Scop:** Toate filele se deschid și se pot adresa direct.
- **Precondiții:** Consola deblocată.
- **Pași:**
  1. Apasă pe rând „Overview”, „Networks & Coins”, „Multi-RPC Pool”, „API Vault”, „Wallets & Contracts”, „Security & 2FA”, „Kill-Switches & Fees”, „AML Screening”, „Affiliates”, „Inbox”, „Ad Slots”, „Blog & Guides CMS”, „Audit Trail”, „System check”.
  2. Deschide `/admin?tab=networks`, `?tab=coins`, `?tab=system`, `?tab=system-check`, `?tab=health`, `?tab=settings`, `?tab=merchants`, `?tab=messages`.
- **Rezultat așteptat:** Fiecare filă se încarcă fără eroare. Aliasurile: `coins` -> Networks & Coins, `system-check`/`health` -> System check, `settings` -> Kill-Switches & Fees, `merchants` -> Overview, `messages` -> Inbox. Navigarea de sus are „Master Control Center”, „Merchants”, „Visitor Analytics”, „Standalone Blog CMS”, „Public Network Status”.
- **Unde verific:** `/admin`.
- **Automatizat de:** `tests/admin-networks.test.ts` (randarea filelor), `tests/tour.test.ts`.

#### TC-ADM-06 — Master Control Center (P2)
- **Scop:** Butonul din antet arată starea live a platformei.
- **Precondiții:** Consola deblocată.
- **Pași:**
  1. Apasă butonul „Master Control Center” din antetul consolei.
- **Rezultat așteptat:** Fereastra „Live system status” cu „Checkout” (Live/Paused), „Networks on”, „Platform fee”, „Telegram alerts” (Connected/Not set up), „Email (Resend)” (Configured/Not set up), „Open invoices”, „Paid today”, „Fee balances at limit”. Se închide cu Escape sau „Close”.
- **Unde verific:** `/admin`.
- **Automatizat de:** Manual.

#### TC-ADM-07 — Overview: indicatori și mentenanța globală (P1)
- **Scop:** Indicatorii sunt corecți și mentenanța + versiunile politicilor se salvează și se auditează.
- **Precondiții:** Consola deblocată.
- **Pași:**
  1. Citește „Gross Merchandise Volume (GMV)”, „Total Protocol Fees Earned”, „Active Stores & Accounts”, „Total Ad Slot Impressions”.
  2. În „Global Maintenance Mode & Legal Policy Versioning” comută pe „Maintenance ACTIVE”, completează „Public Maintenance Banner / API Response Message”, schimbă „Terms Version (/terms)”, „Privacy Version (/privacy)”, „Cookie Version (Re-prompts Consent)”, apasă „Save System Controls”.
  3. Verifică o factură nouă (TC-INV-17) și `/status`; apoi oprește mentenanța.
- **Rezultat așteptat:** „System maintenance state and legal policy versions saved and logged to audit trail.” Plățile soldului de taxe nu intră în GMV. În mentenanță facturile noi primesc 503; `/status` arată „Scheduled Maintenance Mode Active”. Schimbarea versiunii cookie-urilor cere din nou consimțământul. Audit Trail: `UPDATE_SYSTEM_SETTINGS` sau `TOGGLE_KILL_SWITCH` cu valorile vechi și noi.
- **Unde verific:** `/admin`; Audit Trail.
- **Automatizat de:** Manual.

#### TC-ADM-08 — Overview: conturile comercianților (P2)
- **Scop:** Tabelul de conturi permite verificarea și blocarea cu confirmare și step-up.
- **Precondiții:** Contul `qa_merchant_ban`.
- **Pași:**
  1. În tabelul cu „Username”, „Role”, „Stores”, „2FA”, „Status”, „Joined”, „Default wallet”, „Controls” apasă „Verify” pe un cont `qa_`, confirmă cu „Mark as verified” și step-up.
  2. Apasă „Open merchant directory”.
- **Rezultat așteptat:** Dialogul explică efectul („Shows the verified badge on the account's dashboard and public profile. It does not change fees or limits.”); după step-up, insigna apare. Audit Trail `MODERATE_MERCHANT`. Numele de utilizator duce la `/admin/merchants/<id>`.
- **Unde verific:** `/admin`; Audit Trail.
- **Automatizat de:** `tests/admin-access.test.ts`.

#### TC-ADM-09 — Overview: facturi și evenimente de securitate (P3)
- **Scop:** Exploratorul global de facturi și fluxul de securitate sunt utilizabile.
- **Precondiții:** Facturi recente.
- **Pași:**
  1. Citește „Global Invoice Explorer” („Invoice ID”, „Merchant”, „Amount”, „Fee Earned”, „Network / Mode”, „Status”, „Link”) și „Security Event Stream” („Event Type”, „Account”, „Severity”, „IP Address”, „Details”, „Timestamp”).
  2. Apasă numele unui magazin.
- **Rezultat așteptat:** Ultimele 100 de facturi și 100 de evenimente; magazinul deschide căutarea în directorul de comercianți; rândurile de securitate duc la contul lor.
- **Unde verific:** `/admin`.
- **Automatizat de:** Manual.

#### TC-ADM-10 — Copia de siguranță (backup) (P1)
- **Scop:** Exportul JSON conține datele necesare recuperării și nicio valoare secretă.
- **Precondiții:** Consola deblocată.
- **Pași:**
  1. Overview > „Disaster Recovery Snapshot” > „Download Sanitized DB Backup (JSON)”.
  2. Caută în fișier `pvf_live_`, `whsec_`, `password_hash`, `personal_key`, `totp`, `signature`, URL-uri RPC complete.
- **Rezultat așteptat:** Fișierul conține conturi, magazine cu toate adresele (inclusiv LTC, DOGE, TRON) și white-label, facturi, fee ledger, livrări webhook (fără semnături), afiliați, jurnale, mesaje de contact (fără hash-ul IP), listele AML, conținut, setări, pool-uri RPC mascate; lista tabelelor care au atins plafonul. Nicio valoare secretă. Audit Trail: `EXPORT_BACKUP`.
- **Unde verific:** Fișierul; Audit Trail.
- **Automatizat de:** `tests/admin-merchant-detail.test.ts` (nicio instrucțiune nu selectează un secret).

#### TC-ADM-11 — Networks & Coins: rezumat și matrice (P1)
- **Scop:** Fila arată toate cele 22 de perechi, cum se ia taxa, portofelele de taxe și prețurile.
- **Precondiții:** Consola deblocată.
- **Pași:**
  1. Deschide „Networks & Coins”; așteaptă citirea live; apasă „Refresh live data”.
- **Rezultat așteptat:** Rezumatul „Coins offered”, „Networks on”, „Platform fee”, „Global invoice range”. Tabelul de acoperire are 22 de rânduri („Coin”, „Network”, „Coin switch”, „Limits (USD)”, „Fee”, „Fee wallet”, „Contract or mint”, „Price”), fără Base Sepolia („Base Sepolia (testnet) is not listed: payvify.io refuses testnet invoices whatever its switch says...”). Un portofel de taxe lipsă apare „Missing”. Taxa routerului citită din contract apare pe cardurile EVM.
- **Unde verific:** Fila Networks & Coins.
- **Automatizat de:** `tests/admin-networks.test.ts`.

#### TC-ADM-12 — Networks & Coins: oprirea și pornirea unei rețele (P1)
- **Scop:** Comutatorul de rețea oprește facturile noi pe acea rețea și se auditează.
- **Precondiții:** Fereastră liniștită; notează starea inițială.
- **Pași:**
  1. Pe cardul Dogecoin comută „Network on” -> „Network paused”; apare „Unsaved changes”; apasă „Save Dogecoin”.
  2. Creează o factură DOGE (TC-INV-16).
  3. Pornește rețeaua la loc; folosește și „Discard” pe o modificare nesalvată.
- **Rezultat așteptat:** Salvarea fără step-up; mesaj de succes; factura DOGE refuzată cu 503 `CHAIN_PAUSED`. „Discard” anulează. O salvare fără nicio schimbare: „Nothing had changed, so nothing was saved.” Audit Trail: `UPDATE_NETWORK_CONTROLS` cu valorile vechi și noi.
- **Unde verific:** Fila; Audit Trail.
- **Automatizat de:** `tests/admin-networks.test.ts`, `db.rails.coin-paused`.

#### TC-ADM-13 — Networks & Coins: oprirea unei singure monede (P1)
- **Scop:** Comutatorul „On” al unei monede oprește doar acea pereche.
- **Precondiții:** Ca mai sus.
- **Pași:**
  1. Pe cardul TRON debifează „On” la TRX; „Save TRON”.
  2. Verifică TC-INV-15; pornește la loc.
- **Rezultat așteptat:** TRX refuzat cu `COIN_PAUSED`, USDT pe TRON merge; panoul comerciantului arată „Coin paused by the platform”.
- **Unde verific:** Fila; Home comerciant.
- **Automatizat de:** `db.rails.coin-paused`.

#### TC-ADM-14 — Networks & Coins: limite per monedă (P1)
- **Scop:** „Min USD” și „Max USD” se validează și se aplică.
- **Precondiții:** Ca mai sus.
- **Pași:**
  1. La BTC pune „Min USD” 10; la USDC pe Base „Max USD” 100; salvează.
  2. Încearcă „Min USD” 200 și „Max USD” 100 pe aceeași monedă; apoi „10.123”; apoi „0”.
- **Rezultat așteptat:** Valorile valide se salvează și se aplică (TC-INV-13). Erori: „The minimum is above the maximum.”, „Use a dollar amount with at most 2 decimals.”, „Use an amount above 0, or leave it empty for the global limit.”; „Fix the highlighted fields first.”. Golește câmpurile la final (placeholder „Global”).
- **Unde verific:** Fila.
- **Automatizat de:** `tests/admin-networks.test.ts`, `db.rails.limits`.

#### TC-ADM-15 — Networks & Coins: confirmări cu step-up (P1)
- **Scop:** Schimbarea numărului de confirmări cere step-up; TRON și Solana sunt fixe.
- **Precondiții:** Ca mai sus.
- **Pași:**
  1. Schimbă „Confirmations” pe Polygon din 3 în 4; salvează; anulează fereastra de step-up; apoi confirmă cu PIN.
  2. Încearcă să schimbi confirmările TRON sau Solana.
- **Rezultat așteptat:** Nota „Unsaved changes: saving asks for your master PIN or a 2FA code.” Anulare: nimic salvat. Cu PIN: salvat, Audit Trail `UPDATE_NETWORK_CONTROLS`; refuz: `NETWORK_CONFIRMATIONS_STEP_UP_REJECTED`. TRON și Solana nu au câmp editabil. Readu valoarea 3.
- **Unde verific:** Fila; Audit Trail.
- **Automatizat de:** `tests/admin-networks.test.ts`.

#### TC-ADM-16 — System check (P1)
- **Scop:** Verificarea sistemului rulează doar citiri și arată problemele cu soluția lor.
- **Precondiții:** Consola deblocată.
- **Pași:**
  1. Deschide „System check” (pornește singur), apoi „Run again”.
  2. Comută între „All checks” și „Needs attention”; „Expand all” / „Collapse all”.
  3. Apasă „Copy report” și lipește în editor.
  4. Apasă „Run again” de 7 ori într-un minut.
- **Rezultat așteptat:** Rezumatul: „Everything checked is working” / „Some checks need attention” / „Some checks failed”, numărul de „Failed”, „Warnings”, „OK”, „For information”, ora ultimei rulări și durata (până la 25 de secunde). Grupurile: „Database”, „Platform”, cele 9 rețele, „Prices”, „Gas wallets”, „Background jobs”, „Webhooks”, „Invoices”, „Fee balances”, „Notifications”, „Security”, „Content”, „Plugins”. Fiecare problemă are un rând „Fix:”. Raportul copiat e text simplu, fără URL-uri cu chei. A 7-a rulare: 429 (6 pe minut). Audit Trail: `RUN_SYSTEM_CHECK` cu numerele.
- **Unde verific:** Fila; Audit Trail.
- **Automatizat de:** `tests/system-check.test.ts`.

#### TC-ADM-17 — Multi-RPC Pool (P2)
- **Scop:** Endpoint-urile RPC se adaugă, testează, prioritizează și șterg în siguranță, pe toate cele 9 rețele.
- **Precondiții:** Un endpoint RPC public de test (de ex. pentru Litecoin).
- **Pași:**
  1. Apasă „Test All RPCs”.
  2. În grupul unei rețele adaugă un endpoint: „Provider Label”, „Endpoint URL (encrypted with AES-256-GCM)”, prioritatea („P1 (Primary)”, „P2 (Failover 1)”, „P3 (Failover 2)”), „Add RPC” (step-up).
  3. „Test” pe endpoint; editează-l („Replace HTTPS URL (Leave blank to keep existing encrypted URL)”, „Save”); „Clear Cooldown”; șterge-l (confirmare).
- **Rezultat așteptat:** Grupuri pentru Base, Polygon, Arbitrum, BNB Smart Chain, Solana, Bitcoin, Litecoin, Dogecoin, TRON. Stările „PASS / Healthy” sau „FAIL / Cooldown”. URL-urile apar mascate. Audit Trail: `RPC_ENDPOINT_CREATE`/`ADD_RPC`, `TEST_RPC`, `RPC_ENDPOINT_UPDATE`, `RPC_ENDPOINT_DELETE`/`DELETE_RPC`.
- **Unde verific:** Fila; Audit Trail.
- **Automatizat de:** `tests/admin-networks.test.ts` (randarea filei RPC).

#### TC-ADM-18 — API Vault: chei și teste (P1)
- **Scop:** Cheile externe se salvează criptat cu step-up și se pot testa.
- **Precondiții:** Cheile Resend, Telegram, CoinGecko, Etherscan, AML, TronGrid (după caz).
- **Pași:**
  1. Fila „API Vault” („Encrypted API Keys & External Services Vault”): completează o cheie, apasă „Save Encrypted Integrations Vault” cu step-up.
  2. „Send Test Email”, „Preview Welcome Email”, „Send Test Telegram Message”, „Test Price Feed”, „Test Etherscan V2”.
  3. Bifează „Clear stored DB key on save” la o cheie de test și salvează.
  4. Salvează „TronGrid API Key”.
- **Rezultat așteptat:** Cheile salvate nu se mai afișează în clar. Testele raportează succes. Fără step-up: refuz și `VAULT_STEP_UP_REJECTED`. Succes: `UPDATE_INTEGRATION_VAULT`, `TEST_INTEGRATION_EMAIL`, `TEST_WELCOME_EMAIL`. Cheia TronGrid se salvează fără eroare. Secretele de bootstrap (`DATABASE_URL`, `MASTER_ENCRYPTION_KEY`, `JWT_SECRET`, `DEPLOYER_PRIVATE_KEY`) nu se pot seta de aici.
- **Unde verific:** Fila; Audit Trail.
- **Automatizat de:** `tests/admin-networks.test.ts` (randarea vault-ului).

#### TC-ADM-19 — Telegram: webhook-ul botului și alertele (P2)
- **Scop:** Botul primește mesaje și adminul primește alertele alese.
- **Precondiții:** Tokenul botului salvat.
- **Pași:**
  1. În secțiunea Telegram a API Vault: „Register webhook” (sau „Verify / Re-register webhook”), „Refresh status”.
  2. „Connect my Telegram as the admin chat” sau „Use this chat”.
  3. Bifează alertele: „Admin Login & Unlock Alerts”, „New Merchant Signup Alerts”, „Large Invoice Paid (≥ USD)”, „RPC Cooldown / Failover Alerts”, „Contact Form Messages”, „Every Confirmed Payment (all stores)”, „Low Gas Wallet Balance”, „Security: Wallet Changes & New-Address Sign-Ins”; salvează.
  4. Trimite un POST la `/api/telegram/webhook` fără antetul secret.
- **Rezultat așteptat:** „Webhook URL” arată adresa înregistrată; chat-ul admin apare legat. Alertele sosesc pentru evenimentele alese. POST-ul fără `X-Telegram-Bot-Api-Secret-Token` primește 401. System check: „Admin Telegram chat” fără avertisment.
- **Unde verific:** Fila; Telegram.
- **Automatizat de:** `tests/telegram-hub.test.ts`.

#### TC-ADM-20 — Wallets & Contracts: trezorerii EVM și routere (P1)
- **Scop:** Adresele de trezorerie și routerele se schimbă doar cu step-up și sunt auditate.
- **Precondiții:** Adresele reale de trezorerie și router (nu le schimba în producție fără motiv; poți testa cu salvarea fără schimbare și cu refuzul step-up).
- **Pași:**
  1. „EVM Treasury Wallets & PayvifyRouter Contracts”: verifică eticheta „EIP-55 Verified” sau butonul „Apply EIP-55 Checksum”.
  2. Introdu o adresă invalidă: „Invalid 0x Address”.
  3. Apasă „Confirm & Save Wallets & Contracts” fără PIN/cod în bara „Step-Up Verification Required Before Modifying Treasury Wallets or Routers”.
- **Rezultat așteptat:** Fără step-up: 403 cu `requires_step_up: true` și mesajul verificării (implicit „Step-up verification required: provide ADMIN_MASTER_PIN or active 2FA code.”), Audit Trail `WALLET_STEP_UP_REJECTED`, jurnal `ADMIN_SETTINGS_STEP_UP_FAILED`. Cu step-up și o schimbare reală: `UPDATE_WALLET_OR_ROUTER` cu `treasury_changes` / `router_changes` (vechi și nou). Un router gol pe o rețea înseamnă transfer direct cu taxa pe sold.
- **Unde verific:** Fila; Audit Trail.
- **Automatizat de:** `tests/admin-networks.test.ts`.

#### TC-ADM-21 — Wallets & Contracts: portofelele de taxe non-EVM (P1)
- **Scop:** Portofelele de taxe Solana, Bitcoin, Litecoin, Dogecoin și TRON se validează cu regulile fiecărei rețele.
- **Precondiții:** Ca mai sus.
- **Pași:**
  1. În „Solana, Bitcoin, Litecoin, Dogecoin & TRON Fee Wallets” introdu în fiecare câmp o adresă invalidă din Anexa A, apoi una validă.
  2. Citește nota „in use” de sub fiecare câmp.
- **Rezultat așteptat:** Invalid: „Not a valid address”. Gol: eticheta de câmp gol (fără portofel de taxe pe acea rețea). Nota arată adresa salvată și pe cea folosită efectiv. Salvarea cere step-up. Banner-ul „Action Needed: Treasury Wallet Placeholder / Unconfigured Chains Detected” apare când o trezorerie e încă adresa de seed.
- **Unde verific:** Fila.
- **Automatizat de:** `tests/admin-networks.test.ts`.

#### TC-ADM-22 — Wallets & Contracts: inspectorul live și gazul (P2)
- **Scop:** Soldurile trezoreriilor, routerele și portofelele de gaz se citesc live.
- **Precondiții:** Ca mai sus.
- **Pași:**
  1. „Inspect All Wallets & Routers Live”.
  2. „Refresh Gas Balances” în „Gas / Deployer Wallet (Public Address Only)” și „Solana Gas Wallet (Public Address Only)”.
- **Rezultat așteptat:** Tabelul cu „Network”, „Treasury Wallet”, „Live Native Balance”, „Router / Settlement Status” pentru toate rețelele, inclusiv Litecoin, Dogecoin, TRON (TRX și USDT). Erorile apar ca „Could not read: ...” fără URL-uri. Gazul: „Live Gas Balance”, „Thresholds (Normal / Low)”, „Operational Status”. Audit Trail: `INSPECT_WALLETS_ONCHAIN`. Nicio cheie privată nu se introduce aici.
- **Unde verific:** Fila; Audit Trail.
- **Automatizat de:** Manual.

#### TC-ADM-23 — Modul de verificare a taxei Bitcoin (P2)
- **Scop:** Schimbarea „Bitcoin Fee Verification Mode” cere step-up și este auditată.
- **Precondiții:** Ca mai sus.
- **Pași:**
  1. Citește opțiunile „Direct Merchant Verified (Single UTXO BIP-21)” și „Atomic Multi-Output (≥ 546 sats Dust Guard)” și nota de sub ele.
  2. Salvează fără schimbare, apoi încearcă o schimbare fără step-up.
- **Rezultat așteptat:** Schimbarea fără step-up este refuzată; cu step-up apare în `policy_changes.btc_fee_mode`. Indiferent de mod, Bitcoin se pune pe pauză când soldul atinge limita contului, ca Litecoin, Dogecoin și TRON (TC-FEEBAL-03).
- **Unde verific:** Fila; Audit Trail.
- **Automatizat de:** `tests/fee-ledger.test.ts`.

#### TC-ADM-24 — Security & 2FA: TOTP, Telegram, coduri de recuperare (P1)
- **Scop:** Adminul își gestionează 2FA în siguranță.
- **Precondiții:** Consola deblocată.
- **Pași:**
  1. „1. Authenticator App (RFC 6238 TOTP)”: scanează QR-ul sau „Copy Manual Secret”, confirmă cu codul.
  2. „2. Telegram Bot 2FA (6-Digit OTP)”: „Send Verification Code to Telegram”, confirmă.
  3. „Save Your 10 Single-Use Recovery Codes Immediately”: „Copy All”, „Download .txt”.
  4. „Regenerate 10 Single-Use Recovery Codes” (step-up).
  5. „Active 2FA Enforcement Mode”: schimbă modul.
  6. Încearcă „Disable TOTP Authenticator Only” cu un singur factor.
- **Rezultat așteptat:** Audit Trail: `2FA_TOTP_ENROLL_STARTED`, `2FA_TOTP_ENABLED`, `2FA_TELEGRAM_CHALLENGE_SENT`, `2FA_TELEGRAM_ENABLED`, `2FA_RECOVERY_CODES_REGENERATED`, `2FA_MODE_UPDATED`. Codurile vechi de recuperare nu mai merg după regenerare; regenerarea cere un cod 2FA curent valid („Valid current 2FA code is required to regenerate recovery codes.”). Adăugarea sau înlocuirea unui factor cât timp altul e activ cere step-up (`ADMIN_2FA_TOTP_ENROLL` / `ADMIN_2FA_TELEGRAM_ENROLL`); oprirea cere ambele, PIN-ul și codul. Modul „both” cere ambii factori înrolați („Enroll both TOTP Authenticator and Telegram 2FA to enable Both mode.”). Codurile greșite: `2FA_TOTP_VERIFY_FAILED` / `2FA_TELEGRAM_VERIFY_FAILED`.
- **Unde verific:** Fila; Audit Trail.
- **Automatizat de:** `tests/two-factor.test.ts`.

#### TC-ADM-25 — Kill-Switches & Fees: pauza globală (P1)
- **Scop:** Pauza globală oprește facturile noi cu 503 și mesajul ales.
- **Precondiții:** Fereastră liniștită.
- **Pași:**
  1. Bifează „Global Checkout Operational” -> „GLOBAL CHECKOUT PAUSED (HTTP 503)”, completează „HTTP 503 Maintenance / Pause Message Returned to API & Checkout Callers” (minim 5 caractere), apasă „Apply Kill-Switch Configuration”.
  2. Rulează TC-INV-17; apoi oprește pauza.
- **Rezultat așteptat:** Mesaj sub 5 caractere: „The pause message must be at least 5 characters.” Salvare: „Unsaved changes” dispare. Facturile noi: 503 `CHECKOUT_PAUSED` cu mesajul. `/admin`, `/guides`, `/blog` rămân online; facturile existente se verifică. Audit Trail `TOGGLE_KILL_SWITCH`.
- **Unde verific:** Fila; Audit Trail.
- **Automatizat de:** `tests/admin-networks.test.ts` (planul de salvare).

#### TC-ADM-26 — Kill-Switches & Fees: comutatoarele per rețea (P1)
- **Scop:** „Per-Chain Invoice Creation Toggles” opresc o rețea; doar comutatoarele schimbate se salvează.
- **Precondiții:** Ca mai sus.
- **Pași:**
  1. Debifează „Litecoin Mainnet”; observă „Not saved yet”; „Apply Kill-Switch Configuration”.
  2. Citește comutatorul „Base Sepolia Testnet (testnet)”.
- **Rezultat așteptat:** Litecoin refuzat cu `CHAIN_PAUSED`. Lângă testnet: „payvify.io refuses testnet invoices whatever this switch says.” Nota: „Single coins (for example TRX on TRON) and per-coin limits are switched in Networks & Coins.” Readu Litecoin.
- **Unde verific:** Fila; răspuns API.
- **Automatizat de:** `tests/admin-networks.test.ts`.

#### TC-ADM-27 — Kill-Switches & Fees: taxa platformei (P1)
- **Scop:** Taxa se schimbă doar cu step-up, cu plafon de 5%, iar facturile prin router folosesc rata din contract.
- **Precondiții:** Notează taxa curentă (50 bps implicit).
- **Pași:**
  1. „Protocol Fee (BPS) & Invoice Window”: mută „Platform Routing Fee (platform_fee_bps)”; încearcă să salvezi fără PIN/cod.
  2. Bifează „Activate 0% Promo Fee Override”; salvează cu step-up; creează o factură directă; readu valorile.
- **Rezultat așteptat:** Fără step-up: „Changing the fee, the promotion or the white-label values needs your master PIN or a current 2FA code below.” Plafonul cursorului: 500 bps (5.00%). Promo: „0 bps (0.00% PROMO)”; facturile directe nu mai acumulează taxă. Audit Trail `UPDATE_FEE_POLICY`. Nota explică faptul că rata routerului se schimbă doar prin `setFeeBps` de către proprietarul contractului.
- **Unde verific:** Fila; Audit Trail.
- **Automatizat de:** Manual.

#### TC-ADM-28 — Kill-Switches & Fees: fereastra și limitele facturilor (P2)
- **Scop:** Expirarea și limitele se salvează fără step-up și se validează.
- **Precondiții:** Notează valorile.
- **Pași:**
  1. „Invoice Expiry Window (Minutes)” = 5; „Minimum Invoice Amount (USD)” = 1; „Maximum Invoice Amount (USD)” = 1000; „Save Fee & Invoice Policy”.
  2. Pune minimul peste maxim.
  3. Readu 30 / 0.50 / 1000000.
- **Rezultat așteptat:** „Saved the fee and invoice policy. New invoices use it at once, and the public pages, docs and guides show the new values within 15 seconds.” Minim peste maxim: „The minimum invoice amount cannot be above the maximum.” Audit Trail `UPDATE_INVOICE_POLICY`. Valorile permise: expirare 5-1440 minute.
- **Unde verific:** Fila; facturi noi.
- **Automatizat de:** Manual.

#### TC-ADM-29 — Kill-Switches & Fees: valorile white-label (P3)
- **Scop:** Suprataxa și pragul white-label cer step-up.
- **Precondiții:** Ca mai sus.
- **Pași:**
  1. Schimbă „White-label surcharge (basis points)” și „White-label is free after this settled volume (USD)”; salvează cu și fără step-up.
- **Rezultat așteptat:** Fără step-up: refuz; cu step-up: salvat, `UPDATE_FEE_POLICY`. Cardul comerciantului afișează noile valori. Readu 50 bps / 20000 USD.
- **Unde verific:** Fila; Home comerciant.
- **Automatizat de:** Manual.

#### TC-ADM-30 — Soldurile de taxe ale comercianților (P1)
- **Scop:** Panoul arată cine datorează și permite iertarea cu motiv.
- **Precondiții:** Un cont cu sold.
- **Pași:**
  1. Panoul „Fees not taken on-chain”: citește „Account”, „Stores”, „Accrued”, „Status” („Direct rails paused” sau „Active”).
  2. Deschide „Forgive part of a fee balance”, completează „Amount to forgive (USD)” și „Reason (kept in the ledger)”, confirmă cu step-up.
  3. Citește „Direct EVM transfers per store”.
- **Rezultat așteptat:** Soldul scade cu suma iertată; comerciantul vede în istoric „Adjustment by Payvify”. Audit Trail `ADJUST_FEE_BALANCE`. Numele contului duce la `/admin/merchants/<id>`.
- **Unde verific:** Panoul; Home comerciant.
- **Automatizat de:** `tests/fee-ledger.test.ts`.

#### TC-ADM-31 — AML Screening (P1)
- **Scop:** Modul AML și lista de adrese se gestionează cu audit.
- **Precondiții:** Consola deblocată.
- **Pași:**
  1. „AML Screening Enforcement Policy”: comută între „Strict Block (Recommended)”, „Flag Only (Metadata)”, „Disabled”, apoi înapoi la strict.
  2. „Add or Bulk-Import Screened Multi-Chain Addresses”: adaugă o adresă EVM de test cu categoria „Custom Compliance Block” și scope „Base Mainnet”; adaugă o adresă TRON și una Litecoin cu scope „All Supported Chains (EVM + Solana + BTC)”.
  3. În „Screened EVM Watchlist (<n>)” dezactivează și șterge adresele de test.
  4. Citește „Recent Automated Screening Hits (<n>)”.
- **Rezultat așteptat:** Audit Trail: `AML_UPDATE_ENFORCEMENT_MODE`, `AML_IMPORT_ADDRESSES`, `AML_TOGGLE_ADDRESS`, `AML_DELETE_ADDRESS`. Scope-ul „All” acceptă și adrese LTC, DOGE, TRON (eticheta din listă menționează doar EVM, Solana, BTC; lista derulantă nu are scope separat pentru Litecoin, Dogecoin, TRON). Adresele invalide pentru scope sunt ignorate.
- **Unde verific:** Fila; Audit Trail.
- **Automatizat de:** Manual.

#### TC-ADM-32 — Affiliates (P3)
- **Scop:** Parametrii programului și plățile către afiliați se fac cu step-up, o singură dată.
- **Precondiții:** Un afiliat cu sold eligibil (sau doar citire).
- **Pași:**
  1. „Non-Custodial Affiliate Program Controls (Zero Server Private Keys)”: schimbă un parametru, „Save Program Parameters”.
  2. „Export Payout Batch CSV”.
  3. Înregistrează o plată către un afiliat eligibil.
- **Rezultat așteptat:** Step-up cerut; Audit Trail `AFFILIATE_SETTINGS`, `AFFILIATE_PAYOUT`. O plată nu se poate înregistra de două ori.
- **Unde verific:** Fila; Audit Trail.
- **Automatizat de:** `e2e:guards` (step-up, plată o singură dată).

#### TC-ADM-33 — Inbox (P2)
- **Scop:** Mesajele din formularul de contact se gestionează.
- **Precondiții:** Mesajul din TC-PUB-20.
- **Pași:**
  1. „Support, Integration & Compliance Inbox (<n>)”: deschide mesajul, schimbă statusul, scrie în „Internal Admin Notes (Private)”.
  2. „Send Reply & Mark Replied”; șterge un mesaj de test.
- **Rezultat așteptat:** Răspunsul ajunge pe email (dacă Resend e configurat). Audit Trail: `UPDATE_CONTACT_MESSAGE`, `REPLY_CONTACT_MESSAGE`, `DELETE_CONTACT_MESSAGE`.
- **Unde verific:** Fila; emailul.
- **Automatizat de:** Manual.

#### TC-ADM-34 — Ad Slots (P3)
- **Scop:** Cele 6 sloturi publicitare respectă consimțământul.
- **Precondiții:** Consola deblocată.
- **Pași:**
  1. „Consent-Aware Ad Slots Manager (6 Placements)”: alege un slot, bifează „Slot Active” și „Requires Advertising Cookie Consent (GDPR / ePrivacy)”, salvează; vezi „Isolated Admin Sandbox Preview”.
  2. Pe site, fără consimțământ la publicitate, verifică slotul.
- **Rezultat așteptat:** Fără consimțământ slotul nu se încarcă; cu „Accept All” se încarcă. Audit Trail `UPDATE_AD_SLOT`. Sub câmpul „Ad HTML / Sandboxed Iframe Snippet” o notă listează tokenurile de setări; un token pus în HTML (de ex. `{{fee_percent}}`) apare pe site și în previzualizare cu valoarea în vigoare, niciodată ca `{{fee_percent}}`.
- **Unde verific:** Site; Audit Trail.
- **Automatizat de:** Manual.

#### TC-ADM-35 — Blog & Guides CMS (P3)
- **Scop:** Articolele și ghidurile se publică acum sau programat.
- **Precondiții:** Un articol de test.
- **Pași:**
  1. Fila „Blog & Guides CMS” (sau `/admin/blog`): editează, „Publish Now”; programează altul; folosește „Auto-Drip Schedule”.
- **Rezultat așteptat:** Articolul publicat apare pe `/blog` și în sitemap; cel programat apare doar după ora lui. Audit Trail: `UPDATE_BLOG`, `PUBLISH_NOW_BLOG`, `SCHEDULE_BLOG`, `AUTO_DRIP_SCHEDULE_BLOG` (și echivalentele pentru ghiduri). Sub corpul articolului o notă listează tokenurile de setări (`{{fee_percent}}`, `{{invoice_expiry}}` și celelalte); un token scris în orice câmp al articolului apare pe pagina publicată cu valoarea în vigoare, iar previzualizarea pentru Google îl arată la fel.
- **Unde verific:** Site; Audit Trail.
- **Automatizat de:** `e2e:calendar`.

#### TC-ADM-36 — Audit Trail (P1)
- **Scop:** Jurnalul de audit arată fiecare acțiune sensibilă și livrările eșuate se pot reîncerca.
- **Precondiții:** Acțiuni din testele anterioare.
- **Pași:**
  1. „Failed Merchant Webhook Deliveries (<n>)”: „Refresh Monitor”, „Retry” pe un rând.
  2. „Immutable Security Audit Log (<n>)”: filtrează după acțiune; „Export JSON”.
- **Rezultat așteptat:** Fiecare acțiune din secțiunea 10 apare cu adminul, IP-ul și detaliile (vechi și nou). „Retry” produce `RETRY_WEBHOOK`. Exportul JSON nu conține secrete.
- **Unde verific:** Fila.
- **Automatizat de:** Manual.

#### TC-ADM-37 — Directorul de comercianți (P1)
- **Scop:** `/admin/merchants` găsește orice cont după nume, ID, magazin sau adresă.
- **Precondiții:** Conturile `qa_`.
- **Pași:**
  1. Deschide `/admin/merchants`; citește „Accounts”, „Active”, „Banned”, „Stores”, „Settled volume”, „At their fee limit” (fiecare cont față de limita lui: cea proprie sau limita platformei).
  2. Caută „qa_”, un ID de magazin, o adresă de plată (parțial).
  3. Folosește „Status”, „Role”, 2FA („On or off”), „White-label”, „Fee balance” („Owes a balance”, „At their limit”, „Has a custom limit”), „Sort by” („Newest first”, „Settled volume”, „Paid invoices”, „Last sign-in”); „Search” și „Clear”.
- **Rezultat așteptat:** 50 de conturi pe pagină; coloanele „Account”, „Status”, „Verified”, „2FA”, „Stores”, „Settled volume”, „Paid invoices”, „Fee balance”, „Last sign-in”, „Joined”. Fără potriviri: „No account matches these filters.”
- **Unde verific:** `/admin/merchants`.
- **Automatizat de:** `tests/admin-merchant-detail.test.ts` (filtre, escaparea LIKE).

#### TC-ADM-38 — Fișa comerciantului: conținut (P1)
- **Scop:** `/admin/merchants/<user id>` arată tot contul în 13 secțiuni, fără secrete.
- **Precondiții:** Un cont `qa_` cu activitate.
- **Pași:**
  1. Deschide fișa; folosește navigarea „Overview”, „Revenue”, „Stores”, „Invoices”, „Fee ledger”, „Webhooks”, „Security”, „Affiliates”, „Telegram”, „Contact”, „AML”, „Admin history”, „Notes”.
  2. Deschide `/admin/merchants/usr_inexistent`.
- **Rezultat așteptat:** Antetul cu rol, „Verified”/„Not verified”, „Copy user id”, „Joined”, „Last sign-in”, „Dashboard mode”, „Email” (mascat), „Default payout wallet”, „Referral code”, „Telegram”, „Profile last changed”. Fiecare magazin: adresele cu validitate și listă AML, white-label, metodele de plată cu statusul lor. Fee ledger cu sold curent pe fiecare rând. Nicio cheie sau secret. ID inexistent: pagina „not found”.
- **Unde verific:** Fișa.
- **Automatizat de:** `tests/admin-merchant-detail.test.ts`.

#### TC-ADM-39 — Fișa: dezvăluirea emailului (P2)
- **Scop:** Emailul se arată doar cu step-up și se auditează.
- **Precondiții:** Cont cu email.
- **Pași:**
  1. La „Email” apasă dezvăluirea; în „Reveal this account's email address?” apasă întâi anulare, apoi „Reveal email” cu step-up.
- **Rezultat așteptat:** Anulare: „Cancelled. The email stays hidden.” Succes: emailul și „Copy email”; „Email revealed. The view is recorded in the audit log.” Audit Trail `ADMIN_REVEAL_MERCHANT_EMAIL`; jurnalul comerciantului `ADMIN_EMAIL_REVEALED` cu IP `admin-console`.
- **Unde verific:** Fișa; Audit Trail; Dashboard > Security al comerciantului.
- **Automatizat de:** `tests/admin-merchant-detail.test.ts`.

#### TC-ADM-40 — Fișa: blocare și deblocare (P1)
- **Scop:** Blocarea cere motiv și step-up, închide sesiunile și nu se poate aplica unui super admin.
- **Precondiții:** `qa_merchant_ban`.
- **Pași:**
  1. „Ban account”: citește efectele, lasă motivul gol, apoi completează-l, confirmă „Ban account” cu step-up.
  2. Rulează TC-ACC-11.
  3. „Unban account”.
  4. Pe fișa ta și pe a altui super admin verifică butonul.
- **Rezultat așteptat:** Motiv gol: „Give a reason (at least 3 characters).” Efectele afișate: sesiunile se închid, autentificarea, facturile, pagina publică și payment links sunt blocate; facturile vechi pot fi plătite. Audit Trail `ADMIN_SET_MERCHANT_STATUS`; jurnalul comerciantului `ADMIN_ACCOUNT_BANNED` / `ADMIN_ACCOUNT_REINSTATED`. Pe propriul cont: „You cannot ban your own account.”; pe super admin: „Super admins cannot be banned.”
- **Unde verific:** Fișa; Audit Trail.
- **Automatizat de:** `tests/admin-merchant-detail.test.ts` (regulile acțiunilor).

#### TC-ADM-41 — Fișa: insigna de verificare (P3)
- **Scop:** „Mark as verified” / „Remove verified badge” schimbă doar insigna.
- **Precondiții:** Un cont `qa_`.
- **Pași:**
  1. Aplică și scoate insigna cu step-up.
- **Rezultat așteptat:** „Account marked as verified.” / „Verified badge removed.”; insigna apare/dispare pe dashboard și pe pagina publică. Audit `ADMIN_SET_MERCHANT_VERIFIED`; jurnalul comerciantului `ADMIN_ACCOUNT_VERIFIED` / `ADMIN_ACCOUNT_UNVERIFIED`.
- **Unde verific:** Fișa; `/@<username>`.
- **Automatizat de:** `tests/admin-merchant-detail.test.ts`.

#### TC-ADM-42 — Fișa: resetarea 2FA (P1)
- **Scop:** Resetarea 2FA cere motiv și step-up și oprește codurile pentru acel cont.
- **Precondiții:** `qa_merchant_b` cu 2FA.
- **Pași:**
  1. „Reset 2FA”, citește avertismentele, completează motivul, confirmă „Turn off 2FA”.
  2. Autentifică-te ca `qa_merchant_b`.
- **Rezultat așteptat:** „2FA is off for @qa_merchant_b. Ask them to turn it on again.” Autentificarea nu mai cere cod; schimbarea portofelelor nu mai cere cod. Sesiunile deschise nu sunt afectate. Audit `ADMIN_RESET_MERCHANT_2FA`; jurnal `ADMIN_ACCOUNT_2FA_RESET`. Pentru super admin: „Super admin 2FA is mandatory.”
- **Unde verific:** Fișa; autentificare.
- **Automatizat de:** `tests/admin-merchant-detail.test.ts`.

#### TC-ADM-43 — Fișa: rotirea cheilor unui magazin (P1)
- **Scop:** Adminul poate roti cheia API sau secretul unui magazin fără să le vadă.
- **Precondiții:** Un magazin `qa_` folosit de un script de test.
- **Pași:**
  1. Pe magazin: „Rotate API key” (motiv, step-up); apoi „Rotate webhook secret”.
  2. Încearcă scriptul cu cheia veche.
- **Rezultat așteptat:** Valoarea nouă NU se afișează adminului („Payvify does not show the new key here...”). Cheia veche dă 401. Audit `ADMIN_ROTATE_STORE_API_KEY`, `ADMIN_ROTATE_STORE_WEBHOOK_SECRET`; jurnal `ADMIN_STORE_API_KEY_ROTATED`, `ADMIN_STORE_WEBHOOK_SECRET_ROTATED`.
- **Unde verific:** Fișa; scriptul; Dashboard > Developers al comerciantului.
- **Automatizat de:** `tests/admin-merchant-detail.test.ts`.

#### TC-ADM-44 — Fișa: decontarea directă (P2)
- **Scop:** Permisiunea de transfer direct EVM se acordă și se retrage cu efectele corecte.
- **Precondiții:** Un magazin `qa_`.
- **Pași:**
  1. „Allow direct settlement” (step-up); în dashboard-ul comerciantului apare opțiunea „Direct transfer (only if enabled for your store by Payvify)”.
  2. „Turn off direct settlement” / „Require router”.
- **Rezultat așteptat:** Insigna „Direct EVM settlement allowed” / „not allowed”. La retragere, un magazin setat pe direct revine pe automat. Audit `SET_DIRECT_SETTLEMENT_PERMISSION`; jurnal `ADMIN_DIRECT_SETTLEMENT_CHANGED`.
- **Unde verific:** Fișa; dashboard-ul comerciantului.
- **Automatizat de:** `tests/admin-merchant-detail.test.ts`.

#### TC-ADM-45 — Fișa: ajustarea soldului de taxe (P1)
- **Scop:** Adminul iartă sau adaugă la sold cu o notă vizibilă comerciantului.
- **Precondiții:** Un cont `qa_`.
- **Pași:**
  1. „Adjust balance”: „Forgive (lower it)” sau „Add to it”, „Amount (USD)”, nota; confirmă „Adjust balance” cu step-up.
  2. Încearcă 0 sau 200.000 USD, sau o notă de 2 caractere.
- **Rezultat așteptat:** Rândul „Adjustment by Payvify” în ledger, cu nota și soldul după. Erori: „Give an amount between $0.01 and $100,000.”, „Give a note (3 to 240 characters).” Anulare: „Cancelled. The fee balance was not changed.” Audit `ADJUST_FEE_BALANCE`; jurnal `ADMIN_FEE_BALANCE_ADJUSTED`.
- **Unde verific:** Fișa; Home comerciant.
- **Automatizat de:** `tests/admin-merchant-detail.test.ts`.

#### TC-ADM-46 — Fișa: note interne (P3)
- **Scop:** Notele interne se adaugă fără step-up și nu apar la comerciant.
- **Precondiții:** Niciuna.
- **Pași:**
  1. „Add a note”, scrie textul, „Add note”; încearcă 2 caractere.
- **Rezultat așteptat:** „Note added.”; nota apare în „Notes”. Sub 3 caractere: „Write the note (at least 3 characters).” Audit `ADMIN_MERCHANT_NOTE`; nimic în jurnalul comerciantului.
- **Unde verific:** Fișa; Dashboard > Security al comerciantului (fără intrare).
- **Automatizat de:** `tests/admin-merchant-detail.test.ts`.

#### TC-ADM-47 — Fișa: reîncercare webhook și export JSON (P2)
- **Scop:** Adminul retrimite un webhook și exportă profilul fără secrete.
- **Precondiții:** O livrare a contului.
- **Pași:**
  1. Secțiunea „Webhooks”: „Retry” pe o livrare, „Send again”.
  2. „Export JSON” din antet.
- **Rezultat așteptat:** „Webhook sent.”; o livrare nouă semnată cu statusul curent; audit `RETRY_WEBHOOK`. Exportul descarcă JSON fără chei, secrete sau hash-uri de parolă; audit `ADMIN_EXPORT_MERCHANT_PROFILE`.
- **Unde verific:** Fișa; fișierul; Audit Trail.
- **Automatizat de:** `tests/admin-merchant-detail.test.ts`.

#### TC-ADM-48 — Visitor Analytics (P3)
- **Scop:** Statistica vizitelor fără cookie se încarcă pe intervale.
- **Precondiții:** Trafic pe site.
- **Pași:**
  1. `/admin/analytics`: schimbă intervalul („Date range”).
- **Rezultat așteptat:** „Page views”, „Unique visitors” („Counted once per day, summed”), „Views today”, „Live visitors”; graficul zilnic; „Top pages”, „Top referrers”, „Countries”, dispozitive, „Browsers”, „UTM campaigns”; secțiunea „How visits are counted”. Fără date: mesajele goale („No page views in this range.” etc.).
- **Unde verific:** `/admin/analytics`.
- **Automatizat de:** `tests/analytics.test.ts`, `e2e:analytics`.

#### TC-ADM-49 — Kill-Switches & Fees: limita soldului de taxe pe paginile publice (P1)
- **Scop:** Limita platformei („Fee balance limit (USD)”) se schimbă doar cu step-up, iar paginile publice, documentația, ghidurile de integrare, ghidurile și articolele o arată singure, fără deploy.
- **Precondiții:** Consola deblocată; notează limita curentă (de ex. 150).
- **Pași:**
  1. Admin > Kill-Switches & Fees: citește nota de sub „Fee balance limit (USD)” („From $1 to $100,000. Built-in default: $5.”) și textul de lângă câmp.
  2. Deschide în alte file `/docs` (secțiunea „Networks and coins” și rândul `FEE_BALANCE_DUE` din „Errors”), `/accept/btc`, `/networks/tron`, `/integrations/magento` (întrebarea „What does it cost?”), `/docs/woocommerce` (secțiunea „Coins and networks”), pagina principală (secțiunea „Where the money goes” și întrebarea „How does Payvify collect its fee on Bitcoin, Litecoin, Dogecoin and TRON?”), `/about`, `/llms-full.txt` și un ghid sau un articol care pomenește limita.
  3. Mărește limita cu 10 (de ex. la 160) și salvează cu step-up. Așteaptă 15 secunde și reîncarcă paginile de la pasul 2.
  4. Readu valoarea notată, tot cu step-up.
- **Rezultat așteptat:** La pasul 1 textul spune că paginile publice, documentația, ghidurile de integrare, ghidurile și blogul arată această limită și o actualizează singure în 15 secunde, fără deploy. La pasul 2 fiecare pagină arată limita notată (de ex. „$150”); la pasul 3 arată noua valoare („$160”), în text și în datele structurate (FAQ-ul din sursa paginii), iar mesajul de salvare se termină cu „applies to every account without a limit of its own and shows on the public pages, docs and guides.” Nicăieri nu apare textul `{{fee_limit}}`. Un cont cu limită proprie își vede în continuare limita lui în dashboard („Your limit”). Audit Trail `UPDATE_FEE_BALANCE_LIMIT` cu valoarea veche și cea nouă.
- **Unde verific:** Fila; paginile de mai sus și sursa lor („View page source”); Audit Trail.
- **Automatizat de:** `tests/integrations-pages.test.ts` și `tests/commercial-pages.test.ts` (paginile redate cu limita 150), `tests/admin-networks.test.ts` (textul filei).

#### TC-ADM-50 — Textele publice urmează toate setările (P1)
- **Scop:** Fiecare valoare din setări citată pe site (fereastra facturii, minimul și maximul facturii, valorile white-label, rețelele și monedele pornite, taxa, cota afiliaților) apare cu valoarea în vigoare, fără deploy, și niciun token (`{{...}}`) nu ajunge la vizitator.
- **Precondiții:** Consola deblocată; notează valorile din Kill-Switches & Fees. Nu schimba în producție, doar pentru test, taxa platformei, suprataxa white-label sau cota afiliaților: s-ar schimba facturile și comisioanele reale din acel interval. Acestea sunt acoperite de testele automate de mai jos.
- **Pași:**
  1. Kill-Switches & Fees: citește notele de sub taxa platformei, de sub fereastra și limitele facturilor, de sub valorile white-label și de sub comutatoarele per rețea; apoi nota din Networks & Coins și pe cea din Affiliates.
  2. Schimbă „Invoice Expiry Window (Minutes)” din 30 în 31 și „Maximum Invoice Amount (USD)” din 1000000 în 999999; „Save Fee & Invoice Policy”.
  3. Așteaptă 15 secunde și deschide `/docs` (fereastra facturii și limitele unei facturi), `/llms-full.txt` și ghidul `/guides/headless-ecommerce-custom-cart-crypto-checkout` (fereastra facturii și cifrele calculate din ea); vezi și sursa paginilor.
  4. Readu 30 și 1000000.
  5. Opțional, într-un moment fără trafic: oprește Dogecoin în „Per-Chain Invoice Creation Toggles”, așteaptă 15 secunde, citește bannerul de sus și pagina principală, apoi repornește Dogecoin.
- **Rezultat așteptat:** Pasul 1: notele spun că paginile publice, documentația și ghidurile citează aceste valori și le actualizează singure. Pasul 2: „Saved the fee and invoice policy. New invoices use it at once, and the public pages, docs and guides show the new values within 15 seconds.” Pasul 3: textele arată „31 minutes” și „$999,999” acolo unde înainte scria „30 minutes” și „$1,000,000”; în ghid se schimbă și cifrele calculate din fereastră („32 minutes” devine „33 minutes”, „1,800 seconds” devine „1,860 seconds”, „29:50” devine „30:50”). Pasul 5: numărul de rețele și de monede scade cu unu (8 rețele și 10 monede fără Dogecoin); ghidurile pluginurilor păstrează lista celor 22 de perechi pe care le suportă pluginul și adaugă „Paused by Payvify right now: DOGE on Dogecoin.” Nicăieri, nici în sursa paginii, nu apare `{{`. Audit Trail `UPDATE_INVOICE_POLICY`.
- **Unde verific:** Fila; paginile de mai sus și sursa lor; Audit Trail.
- **Automatizat de:** `tests/settings-text.test.ts` (fiecare token, la valori diferite de cele implicite), `tests/dynamic-g56.test.ts` (turul ghidat, checkout-ul, notele din admin, pluginurile) și celelalte `tests/dynamic-*.test.ts`.

---

## 11. Taxe și venit

Cum ajunge taxa platformei (implicit 0,5%) la proprietar, pe fiecare cale:

| Cale | Perechi | Cum se încasează | Unde vezi banii |
|---|---|---|---|
| Router EVM | USDC și USDT pe Base, Polygon, Arbitrum, BNB Smart Chain (și EURC pe Base dacă e pe lista routerului) | contractul PayvifyRouter (neauditat) împarte plata în aceeași tranzacție: partea comerciantului la comerciant, taxa la trezoreria EVM a rețelei | explorerul rețelei, adresa de trezorerie din Admin > Wallets & Contracts |
| Solana | USDC, USDT, EURC, SOL | al doilea transfer în aceeași tranzacție, spre portofelul de taxe Solana (dacă e setat) | solscan.io, portofelul de taxe Solana |
| Sold de taxe | BTC, LTC, DOGE, USDT/TRX pe TRON, ETH/POL/BNB nativ, transferuri directe EVM, plăți Solana fără al doilea transfer | comerciantul primește tot; taxa se înregistrează pe sold; la limita contului (limita platformei, implicit 5 USD, sau una proprie) aceste metode se opresc până la plată | plata soldului ajunge la trezoreria platformei pe Base, Polygon, Arbitrum, BNB Smart Chain, Solana sau TRON |
| Suprataxă white-label | orice plată a unui magazin white-label sub prag | 0,5% implicit pe soldul de taxe, peste taxa normală | ca soldul de taxe |

Cum deschizi o adresă de trezorerie pe explorer (aceleași formate le folosește dashboard-ul): `https://basescan.org/address/<adresă>`, `https://polygonscan.com/address/<adresă>`, `https://arbiscan.io/address/<adresă>`, `https://bscscan.com/address/<adresă>`, `https://solscan.io/account/<adresă>`, `https://mempool.space/address/<adresă>`, `https://litecoinspace.org/address/<adresă>`, `https://dogechain.com/address/<adresă>`, `https://tronscan.org/#/address/<adresă>`. Tranzacțiile: `/tx/<hash>` (TRON: `/#/transaction/<hash>`).

#### TC-REV-01 — Împărțirea prin router pe Base [cost] (P1)
- **Scop:** Dovedești pe lanț că taxa ajunge la trezorerie în aceeași tranzacție.
- **Precondiții:** Plata din TC-RAIL-01; adresa trezoreriei Base din Admin > Wallets & Contracts.
- **Pași:**
  1. Deschide tranzacția pe basescan.org; secțiunea „ERC-20 Tokens Transferred” și „Logs”.
- **Rezultat așteptat:** Două transferuri USDC din aceeași tranzacție, la rata routerului (implicit 0,5%): plătitor -> comerciant (aproximativ 99,5%) și plătitor -> trezorerie (aproximativ 0,5%, de ex. 0,005 USDC la 1 USD); evenimentul `PaymentRouted` al routerului cu ID-ul facturii. În dashboard „Platform fee” = aceeași valoare.
- **Unde verific:** basescan.org; Dashboard > Payments > detaliu.
- **Automatizat de:** `db.settle.router`, `tests/evm-payment-logs.test.ts`.

#### TC-REV-02 — Routerele pe Polygon, Arbitrum, BNB Smart Chain [cost] (P2)
- **Scop:** Aceeași împărțire pe celelalte rețele EVM.
- **Precondiții:** Plățile din TC-RAIL-05, 08, 11.
- **Pași:**
  1. Verifică fiecare tranzacție pe polygonscan.com, arbiscan.io, bscscan.com.
- **Rezultat așteptat:** Ca la TC-REV-01, cu trezoreria fiecărei rețele.
- **Unde verific:** Explorerele.
- **Automatizat de:** `db.rail.*` (EVM).

#### TC-REV-03 — Rata din contract corespunde setării (P1)
- **Scop:** Rata reală a routerului este cea afișată și cea folosită la prețuri.
- **Precondiții:** Consola deblocată.
- **Pași:**
  1. Admin > Networks & Coins: cardurile EVM, „Router contract” (rata citită on-chain).
  2. System check > „Platform” > „Fee rate and router contracts”.
- **Rezultat așteptat:** Rata on-chain = taxa platformei (50 bps implicit). La nepotrivire, System check dă avertisment. Schimbarea ratei on-chain se face doar de proprietarul contractului cu `setFeeBps`, nu din interfață.
- **Unde verific:** Admin.
- **Automatizat de:** `tests/system-check.test.ts`.

#### TC-REV-04 — Împărțirea pe Solana [cost] (P1)
- **Scop:** Taxa Solana ajunge la portofelul de taxe în aceeași tranzacție.
- **Precondiții:** Plata din TC-RAIL-14 (prin Phantom/Solflare).
- **Pași:**
  1. Deschide semnătura pe solscan.io.
- **Rezultat așteptat:** Două transferuri în aceeași tranzacție: către comerciant și către portofelul de taxe Solana. O plată de pe exchange (fără al doilea transfer) pune taxa pe sold.
- **Unde verific:** solscan.io.
- **Automatizat de:** `db.rail.solana.*`, `tests/solana-binding.test.ts`.

#### TC-REV-05 — Acumularea pe sold, pe fiecare cale directă [cost] (P1)
- **Scop:** Fiecare plată directă adaugă exact taxa pe sold.
- **Precondiții:** Plățile din TC-RAIL-04, 18, 19, 20, 21, 22.
- **Pași:**
  1. Compară, pentru fiecare plată, „Fee owed on a payment” din istoricul soldului cu valoarea în USD x taxa platformei în vigoare la crearea facturii (implicit 0,5%).
  2. Admin > panoul „Fees not taken on-chain” > contul de test.
- **Rezultat așteptat:** Sumele corespund la cent; totalul „Accrued” din admin = suma acumulărilor; fișa comerciantului > „Fee ledger” arată aceleași rânduri cu soldul după fiecare.
- **Unde verific:** Home comerciant; Admin; fișa comerciantului.
- **Automatizat de:** `db.settle.direct`, `tests/fee-ledger.test.ts`.

#### TC-REV-06 — Plata soldului ajunge la trezorerie [cost] (P1)
- **Scop:** Banii din plata soldului ajung în trezoreria platformei, nu la comerciant.
- **Precondiții:** Plățile din TC-FEEBAL-04/05/06.
- **Pași:**
  1. Pe explorer verifică destinatarul fiecărei plăți de sold.
- **Rezultat așteptat:** Destinatarul = adresa de trezorerie a rețelei (EVM, Solana sau TRON) din Wallets & Contracts; ledger-ul are „Fee balance payment” negativ.
- **Unde verific:** Explorerele; Admin.
- **Automatizat de:** `db.webhook.fee-settlement`, `db.fee-balance.limit`.

#### TC-REV-07 — Soldurile trezoreriilor (P2)
- **Scop:** Inspectorul arată aceleași solduri ca explorerele.
- **Precondiții:** Consola deblocată.
- **Pași:**
  1. Admin > Wallets & Contracts > „Inspect All Wallets & Routers Live”; compară cu explorerele.
- **Rezultat așteptat:** Soldurile coincid (la momentul citirii).
- **Unde verific:** Admin; explorere.
- **Automatizat de:** Manual.

#### TC-REV-08 — Cifrele de venit din admin (P2)
- **Scop:** „Total Protocol Fees Earned” și „Gross Merchandise Volume (GMV)” sunt corecte.
- **Precondiții:** Plățile de test cunoscute.
- **Pași:**
  1. Notează cifrele înainte și după o plată prin router și după o plată de sold.
- **Rezultat așteptat:** Plata prin router: GMV crește cu valoarea, taxele cu taxa on-chain. Plata de sold: taxele cresc cu suma plătită, GMV nu se schimbă.
- **Unde verific:** Admin > Overview.
- **Automatizat de:** Manual.

#### TC-REV-09 — Suprataxa white-label în venit (P3)
- **Scop:** Suprataxa ajunge pe sold și apoi în trezorerie la plată.
- **Precondiții:** TC-WL-03.
- **Pași:**
  1. Fișa comerciantului > „Fee ledger”: rândurile „White-label surcharge”; Overview-ul fișei „White-label surcharges”.
- **Rezultat așteptat:** Suma suprataxelor corespunde; Reports > „White-label surcharges” la fel.
- **Unde verific:** Admin; Reports.
- **Automatizat de:** `tests/whitelabel.test.ts`.

#### TC-REV-10 — Magazinul platformei nu datorează taxă (P3)
- **Scop:** Când plata ajunge chiar în trezorerie (magazinul propriu al platformei), nu se acumulează taxă.
- **Precondiții:** Un magazin al tău cu adresa LTC/DOGE/TRON = portofelul de taxe al platformei.
- **Pași:**
  1. Plătește o factură LTC de 1 USD pe acel magazin.
- **Rezultat așteptat:** Nicio acumulare pe sold.
- **Unde verific:** Istoricul soldului.
- **Automatizat de:** `tests/fee-ledger.test.ts`.

#### TC-REV-11 — Promoția 0% (P3)
- **Scop:** Cu „Activate 0% Promo Fee Override”, plățile directe nu acumulează taxă.
- **Precondiții:** Promo activ temporar (TC-ADM-27).
- **Pași:**
  1. Plătește o factură LTC.
- **Rezultat așteptat:** Webhook cu `fee_percent: 0`; nicio acumulare. Facturile prin router folosesc rata din contract (taxa on-chain nu se schimbă din admin).
- **Unde verific:** Webhook; istoricul soldului.
- **Automatizat de:** `tests/fee-ledger.test.ts`.

#### TC-REV-12 — Comisionul de afiliere (P3)
- **Scop:** Plățile unui comerciant referit generează comision pentru afiliat.
- **Precondiții:** Un cont referit (TC-ACC-05) cu o plată reală.
- **Pași:**
  1. Panoul afiliatului (TC-DASH-25) și fișa lui în admin > „Affiliates”.
- **Rezultat așteptat:** „Recent Commission Ledger” are o intrare pentru factură („Commission”, „Rate”), din taxa platformei; „Unpaid Balance” crește.
- **Unde verific:** Dashboard afiliat; fișa în admin.
- **Automatizat de:** `e2e:guards` (parțial).

---

## 12. Operațiuni

#### TC-OPS-01 — Programul Vercel de 15 minute (P1)
- **Scop:** Sweep-ul de plăți rulează la fiecare 15 minute.
- **Precondiții:** Acces la proiectul Vercel; consola deblocată.
- **Pași:**
  1. Vercel > proiect > Schedules (și Cron Jobs): caută `payment-sweep`.
  2. Admin > System check > „Background jobs” > „Payment sweep”.
  3. Repetă pasul 2 după 20 de minute.
- **Rezultat așteptat:** `payment-sweep` cu `*/15 * * * *`, ruta `/api/cron/sweep`, metoda GET. „Last run <x> ago (<oră UTC>)” sub 40 de minute (avertisment peste 40 de minute, eșec peste 2 ore) și avansează între citiri. Cronul zilnic `/api/cron/maintenance` la `0 3 * * *`.
- **Unde verific:** Vercel; System check.
- **Automatizat de:** `tests/cron-schedule.test.ts`, `tests/system-check.test.ts` (pragurile).

#### TC-OPS-02 — Protecția rutelor de cron (P1)
- **Scop:** Rutele de cron răspund doar cu secretul corect.
- **Precondiții:** `CRON_SECRET` setat în Vercel (producție). Fără el ambele rute refuză orice cerere.
- **Pași:**
  1. `curl -i https://payvify.io/api/cron/sweep` și `.../api/cron/maintenance` fără antet.
  2. Cu `Authorization: Bearer gresit`.
  3. Opțional, o singură dată: `curl -H "Authorization: Bearer $CRON_SECRET" https://payvify.io/api/cron/sweep` (rulează un sweep real, doar citiri și actualizări normale).
- **Rezultat așteptat:** 1-2: 401 cu `Cache-Control: no-store`. 3: 200 cu JSON-ul rulării (sau `skipped` dacă altă rulare ține lease-ul).
- **Unde verific:** Terminal.
- **Automatizat de:** `static.route-guards.cron`, `static.route-guards.cron-auth`, `http.api.unauthenticated`.

#### TC-OPS-03 — Rulări care se suprapun (P3)
- **Scop:** Două sweep-uri simultane nu fac aceeași muncă de două ori.
- **Precondiții:** Ca la TC-OPS-02 pasul 3.
- **Pași:**
  1. Trimite două cereri autorizate în aceeași secundă.
- **Rezultat așteptat:** Una lucrează, cealaltă răspunde că a fost sărită (lease-ul `cron_sweep_lease_until` ținut de prima).
- **Unde verific:** Răspunsurile JSON.
- **Automatizat de:** `tests/cron-schedule.test.ts`.

#### TC-OPS-04 — Mentenanța zilnică (P2)
- **Scop:** Rularea de la 03:00 UTC expiră facturi, caută plăți, reîncearcă webhook-uri, verifică gazul și curăță datele vechi.
- **Precondiții:** Consola deblocată.
- **Pași:**
  1. System check > „Background jobs” > „Daily maintenance”.
  2. Opțional, cu secretul, apelează ruta și citește JSON-ul.
- **Rezultat așteptat:** Ultima rulare sub 26 de ore. JSON-ul conține `ok`, `sweepLastRunAt`, `expiredInvoices`, `paymentSweep`, `webhookRetries`, `lowGasWallets`, `purgedRateLimits`, `purgedOtpChallenges`, `purgedPageViews`, `durationMs`; HTTP 200 (500 dacă vreun pas a dat eroare, cu `errors`). Gazul scăzut trimite alerta „Gas wallets running low”.
- **Unde verific:** System check; Telegram.
- **Automatizat de:** `tests/system-check.test.ts`.

#### TC-OPS-05 — Plată nesupravegheată găsită de sweep [cost] (P1)
- **Scop:** O plată făcută fără ca pagina să fie deschisă este găsită în 15-30 de minute.
- **Precondiții:** O factură TRON USDT sau LTC.
- **Pași:**
  1. Copiază adresa și suma, închide pagina, plătește din portofel.
  2. Nu redeschide pagina; urmărește Dashboard > Payments.
- **Rezultat așteptat:** Factura devine „Paid” în cel mult 30 de minute; webhook-ul pleacă.
- **Unde verific:** Dashboard > Payments; logul receptorului.
- **Automatizat de:** `tests/log-scan.test.ts` (scanarea), `tests/cron-schedule.test.ts`.

#### TC-OPS-06 — Failover RPC (P1)
- **Scop:** Când un endpoint RPC cade, plățile se verifică prin următorul, iar adminul este anunțat.
- **Precondiții:** Un endpoint de test nefuncțional (de ex. `https://invalid.example`) adăugat ca P1 pe Base (TC-ADM-17).
- **Pași:**
  1. Plătește o factură USDC on Base.
  2. Citește Multi-RPC Pool și Telegram.
  3. Șterge endpoint-ul de test.
- **Rezultat așteptat:** Plata este verificată prin endpoint-urile următoare sau cele publice; endpoint-ul stricat intră în „FAIL / Cooldown”; Telegram „RPC Cooldown / Failover Alerts” (cel mult o dată pe perioada de răcire).
- **Unde verific:** Admin; Telegram.
- **Automatizat de:** `external.server-rpc.*`.

#### TC-OPS-07 — Sursele de preț (P1)
- **Scop:** Prețurile sunt proaspete și de acord între surse.
- **Precondiții:** Niciuna.
- **Pași:**
  1. System check > „Prices”: câte un rând „<monedă> price”, „EUR/USD rate”, „Checkout display currencies”.
  2. Rulează TC-AUTO-09.
- **Rezultat așteptat:** Prețurile au cel mult 90 de secunde; sursele diferă cu sub 5% (EUR/USD sub 2%). Fără preț: facturile acelei monede răspund 503 `PRICE_UNAVAILABLE`.
- **Unde verific:** System check; raportul verify.
- **Automatizat de:** `external.price.*`.

#### TC-OPS-08 — Alertele Telegram ale operatorului (P2)
- **Scop:** Fiecare tip de alertă ales ajunge la chat-ul admin.
- **Precondiții:** TC-ADM-19.
- **Pași:**
  1. Provoacă: o autentificare de admin, o înregistrare nouă, o plată peste pragul „Large Invoice Paid (≥ USD)”, un mesaj de contact, o schimbare de portofel.
- **Rezultat așteptat:** Câte o alertă pentru fiecare comutator activ; nicio alertă pentru cele oprite. Alertele nu conțin secrete.
- **Unde verific:** Telegram.
- **Automatizat de:** `tests/telegram-hub.test.ts`.

#### TC-OPS-09 — Pauza de mentenanță cap-coadă (P1)
- **Scop:** În mentenanță, facturile noi sunt refuzate, cele existente merg, iar pagina de stare informează.
- **Precondiții:** O factură deschisă creată înainte; fereastră liniștită.
- **Pași:**
  1. Activează pauza (TC-ADM-25).
  2. Creează o factură nouă; plătește factura existentă.
  3. Deschide `/status`.
  4. Dezactivează pauza.
- **Rezultat așteptat:** Factura nouă: 503 `CHECKOUT_PAUSED`. Factura existentă se plătește și se decontează. `/status`: „Scheduled Maintenance Mode Active”. System check: „Checkout maintenance pause” semnalat.
- **Unde verific:** API; `/status`; System check.
- **Automatizat de:** Manual.

#### TC-OPS-10 — Întrerupătoarele nu opresc verificarea facturilor existente [cost] (P1)
- **Scop:** Oprirea unei rețele sau monede nu blochează plățile deja în curs.
- **Precondiții:** O factură TRON USDT deschisă.
- **Pași:**
  1. Oprește TRON (sau doar USDT pe TRON) din admin.
  2. Plătește factura existentă.
  3. Pornește la loc.
- **Rezultat așteptat:** Factura se decontează normal; facturile noi pe TRON sunt refuzate cât timp e oprit.
- **Unde verific:** Dashboard > Payments.
- **Automatizat de:** `db.rails.coin-paused` (parțial).

#### TC-OPS-11 — Monitorizare externă (P2)
- **Scop:** O cădere a site-ului sau a bazei de date este observată din afară.
- **Precondiții:** Un serviciu de uptime.
- **Pași:**
  1. Configurează un monitor pe `https://payvify.io/api/health` care cere status 200 și textul `"ok":true`, la 1-5 minute.
- **Rezultat așteptat:** Monitorul e verde; la o problemă de bază de date răspunsul devine 503.
- **Unde verific:** Serviciul de uptime.
- **Automatizat de:** `http.health`.

#### TC-OPS-12 — Rutina de backup (P2)
- **Scop:** Există o copie recentă, păstrată în siguranță.
- **Precondiții:** TC-ADM-10.
- **Pași:**
  1. Descarcă săptămânal backup-ul și păstrează-l criptat, offline.
  2. Verifică lista tabelelor care au atins plafonul.
- **Rezultat așteptat:** Fișierul se deschide, are toate tabelele, fără secrete.
- **Unde verific:** Fișierul.
- **Automatizat de:** Manual.

#### TC-OPS-13 — Verificările după fiecare deploy (P1)
- **Scop:** Un deploy nou nu strică nimic esențial.
- **Precondiții:** Deploy terminat.
- **Pași:**
  1. Rulează lista de regresie din secțiunea 14.2.
- **Rezultat așteptat:** Toate punctele bifate.
- **Unde verific:** Secțiunea 14.2.
- **Automatizat de:** TC-AUTO-12, System check.

---

## 13. Securitate

### 13.1 Matricea de autorizare

| Zonă | Fără sesiune | Comerciant | Super admin cu consola blocată | Super admin deblocat | Cu secret / cheie |
|---|---|---|---|---|---|
| Pagini publice, `/pay/*`, `/@user` | da | da | da | da | - |
| `GET /api/v1/invoices/{id}`, `POST /api/v1/invoices/{id}`, `/api/verify-payment` | da (cu limită de rată) | da | da | da | - |
| `POST /api/v1/invoices` | 401 | 401 fără cheie | 401 fără cheie | 401 fără cheie | cheia `pvf_live_` a magazinului; 403 dacă proprietarul e blocat |
| `/dashboard/*`, `/api/merchant/*`, `/api/user/*` | redirect `/login` / 401 | doar datele proprii | da (contul propriu) | da | - |
| `/admin/*`, `/api/admin/*` (fără unlock) | redirect `/login` / 401 | 403 „Super Admin Role Required” | poarta de deblocare / refuz | da; acțiunile sensibile cer step-up | - |
| `/api/admin/unlock` | 401 | 403 | da (PIN + 2FA) | da | - |
| `/api/cron/*` | 401 | 401 | 401 | 401 | `Authorization: Bearer <CRON_SECRET>` |
| `/api/telegram/webhook` | 401 | 401 | 401 | 401 | antetul secret Telegram |

#### TC-SEC-01 — Matricea de autorizare (P1)
- **Scop:** Fiecare rând din tabel se comportă exact așa.
- **Precondiții:** Un cont din fiecare categorie.
- **Pași:**
  1. Rulează TC-AUTO-12 (`http.api.unauthenticated`).
  2. Manual: câte o cerere din fiecare coloană spre `/api/merchant/stores`, `/api/admin/settings`, `/api/cron/sweep`, `POST /api/v1/invoices`.
- **Rezultat așteptat:** Coduri ca în tabel; niciun răspuns nu conține date înainte de verificare.
- **Unde verific:** Răspunsuri HTTP.
- **Automatizat de:** `static.route-guards.*`, `http.api.unauthenticated`, `tests/route-guards.test.ts`.

#### TC-SEC-02 — Izolarea între comercianți (P1)
- **Scop:** Un comerciant nu poate citi sau modifica nimic al altuia.
- **Precondiții:** ID-uri de factură și magazin ale lui `qa_merchant_b`; logat ca `qa_merchant_a`.
- **Pași:**
  1. `/dashboard/payments/<factura lui b>`.
  2. `POST /api/merchant/webhooks/resend` cu factura lui b.
  3. `PATCH /api/merchant/stores` cu magazinul lui b.
  4. `POST /api/merchant/webhooks/test` cu magazinul lui b.
  5. `/dashboard/reports?store=<magazinul lui b>`; exportul CSV cu `store=` al lui b.
- **Rezultat așteptat:** 1: 404 „Payment not found”. 2: „Invoice not found or access denied.” 3-4: „Store not found.” 5: „That store is not one of yours, so all your stores are shown.”; exportul conține doar magazinele proprii.
- **Unde verific:** Răspunsuri.
- **Automatizat de:** `tests/merchant-analytics.test.ts` (domeniul magazinelor).

#### TC-SEC-03 — Limitele de rată (P1)
- **Scop:** Limitele documentate sunt active.
- **Precondiții:** Un IP dedicat; script.
- **Pași:**
  1. Verifică prin sondaj limitele din tabelul de mai jos (câte o depășire per endpoint).
- **Rezultat așteptat:**

| Endpoint | Limită |
|---|---|
| `POST /api/auth/login` | 12 / 10 min / IP |
| `POST /api/auth/register` | 10 / 15 min / IP |
| `POST /api/auth/verify-2fa` | 10 / 15 min / IP |
| `POST /api/admin/unlock` | 10 / 15 min / IP |
| `POST /api/v1/invoices` | 120 / min / IP (429 + `Retry-After`) |
| `GET /api/v1/invoices/{id}` | 180 / min / IP |
| `POST /api/v1/invoices/{id}` | 60 / min / IP; schimbarea monedei 12 / oră / factură |
| `POST /api/verify-payment` | 60 / min / IP |
| `POST /api/public/pay/{username}` | 30 / min / IP |
| `POST /api/merchant/invoices` (dashboard) | 60 / min / cont (429 + `Retry-After`) |
| `POST /api/merchant/payment-links` | 60 / 10 min / cont |
| coduri OTP (2FA, wallet lock) | 10 / 15 min / cont; 5 încercări per cod; 10 coduri greșite / 15 min |
| schimbarea parolei | 5 / 15 min / cont |
| magazine: creare / actualizare / afișare secret / rotire | 10 / oră; 30 / 10 min; 10 / oră; 10 / oră |
| webhook de test / retrimitere | 10 / 10 min; 20 / 10 min |
| export CSV / rapoarte | 10 / 10 min; 20 / 10 min |
| plata soldului de taxe | 10 / 10 min |
| formular de contact | 5 / 15 min |
| System check | 6 / min / admin |

- **Unde verific:** Răspunsuri 429.
- **Automatizat de:** `db.api.rate-limit`, `static.route-guards.public`.

#### TC-SEC-04 — Protecția SSRF pentru URL-urile de webhook (P1)
- **Scop:** Payvify nu poate fi folosit pentru a apela adrese interne.
- **Precondiții:** Un domeniu de test pe care îl controlezi (pentru pasul 2).
- **Pași:**
  1. Încearcă ca URL de webhook (magazin și `callback_url` în API): `http://localhost/x`, `http://127.0.0.1/x`, `http://10.0.0.1/x`, `http://169.254.169.254/latest/meta-data`, `http://[::1]/x`, `https://intern.local/x`, `https://app.internal/x`, `https://user:pass@shop.example/x`, `ftp://shop.example/x`.
  2. Un nume de domeniu public care rezolvă (DNS) la `127.0.0.1`; trimite „Send test webhook”.
- **Rezultat așteptat:** 1: refuz la salvare, cu motivul („... private or reserved address.”, „... must be a public internet host name.”, „... must not contain a username or password.”, „... must use http or https.”). 2: livrarea este refuzată („The callback host resolves to a private or reserved address.”). Redirecționările nu sunt urmate.
- **Unde verific:** Dashboard; rezultatul testului.
- **Automatizat de:** `tests/outbound-and-csv.test.ts`, `tests/webhook-test-send.test.ts`.

#### TC-SEC-05 — CSRF (P1)
- **Scop:** Un site străin nu poate face acțiuni în numele unui comerciant logat.
- **Precondiții:** Logat ca `qa_merchant_a`; o pagină HTML pe alt domeniu.
- **Pași:**
  1. Pe pagina străină, un formular care trimite POST spre `https://payvify.io/api/merchant/payment-links` și unul `fetch(..., {credentials: "include"})` spre `/api/merchant/stores`.
- **Rezultat așteptat:** Cookie-ul `payvify_session` (SameSite=Lax) nu este trimis în POST-uri cross-site, deci răspunsul este 401; rutele așteaptă JSON. CSP-ul are `form-action 'self'`.
- **Unde verific:** DevTools pe pagina străină.
- **Automatizat de:** Manual.

#### TC-SEC-06 — Clickjacking (P2)
- **Scop:** Paginile Payvify nu se pot încărca în cadrul altui site.
- **Precondiții:** O pagină HTML pe alt domeniu.
- **Pași:**
  1. `<iframe src="https://payvify.io/pay/<id>">` și `<iframe src="https://payvify.io/dashboard">`.
- **Rezultat așteptat:** Browserul refuză (`X-Frame-Options: SAMEORIGIN`, `frame-ancestors 'self'`). De aceea codul de buton deschide o filă nouă.
- **Unde verific:** DevTools > Console.
- **Automatizat de:** `http.security-headers`.

#### TC-SEC-07 — Secretele nu sunt afișate niciodată (P1)
- **Scop:** Cheile, secretele, PIN-ul și hash-urile nu apar acolo unde nu trebuie.
- **Precondiții:** Toate rolurile.
- **Pași:**
  1. View Source / Network pe `/dashboard`, `/dashboard/developers` (înainte de „Reveal”), `/dashboard/integrations`, `/admin` (toate filele), fișa comerciantului, backup, export JSON, raportul verify, logurile pluginurilor.
- **Rezultat așteptat:** Doar prefixul cheii (`pvf_live_...`), secretul mascat (`whsec_••••`). Afișarea completă doar după confirmare, 2 minute, cu `Cache-Control: no-store` și jurnalizare. Adminul nu vede niciodată cheile noi după rotire. URL-urile RPC mascate. Emailurile comercianților mascate până la dezvăluirea auditată.
- **Unde verific:** Browser; fișiere.
- **Automatizat de:** `tests/admin-merchant-detail.test.ts`, `tests/system-check.test.ts` (curățarea textelor), redactarea verify.

#### TC-SEC-08 — XSS în câmpurile introduse de utilizatori (P1)
- **Scop:** Textele introduse nu se execută ca HTML nicăieri.
- **Precondiții:** Șirurile XSS din Anexa A.
- **Pași:**
  1. Pune-le în: numele magazinului, bio, nota unui payment link, `description`, `order_id`, `metadata`, câmpurile formularului de contact, brand name white-label.
  2. Deschide `/pay/<id>`, `/@<username>`, dashboard (Payments, detaliu, Reports, Webhooks), admin (Overview, Inbox, fișa comerciantului), emailurile și mesajele Telegram generate.
- **Rezultat așteptat:** Textul apare literal (escapat); niciun `alert`; consola fără erori CSP de execuție.
- **Unde verific:** Browser; email; Telegram.
- **Automatizat de:** `tests/merchant-analytics.test.ts`, `tests/merchant-account.test.ts`, `tests/payment-links.test.ts` (escaparea).

#### TC-SEC-09 — Injecție în CSV (P2)
- **Scop:** Exporturile nu creează formule active în Excel.
- **Precondiții:** O factură cu `order_id` = `=1+1` și una cu descrierea `@SUM(A1)`.
- **Pași:**
  1. Exportă din Payments, Reports și (admin) „Export Payout Batch CSV”.
- **Rezultat așteptat:** Celulele sunt neutralizate (text, nu formule).
- **Unde verific:** Excel / LibreOffice.
- **Automatizat de:** `tests/outbound-and-csv.test.ts`, `tests/merchant-analytics.test.ts`.

#### TC-SEC-10 — Sesiuni (P1)
- **Scop:** Sesiunile sunt sigure și se închid la blocare.
- **Precondiții:** Logat.
- **Pași:**
  1. Verifică atributele cookie-ului.
  2. Blochează contul din admin (TC-ADM-40) și reîncarcă dashboard-ul.
  3. Schimbă parola dintr-un browser și verifică alt browser deja logat.
- **Rezultat așteptat:** `payvify_session`: HttpOnly, SameSite=Lax, Secure, 24 de ore; sesiunea adminului deblocat expiră după 8 ore. Blocarea închide sesiunea imediat. Schimbarea parolei NU închide celelalte sesiuni (rămân până la expirarea de 24 de ore; pagina spune acest lucru). Notează asta ca limitare cunoscută.
- **Unde verific:** DevTools; browsere.
- **Automatizat de:** Manual.

#### TC-SEC-11 — Jurnalele de audit și de securitate (P1)
- **Scop:** Fiecare acțiune sensibilă lasă urme în locul potrivit.
- **Precondiții:** Acțiunile din secțiunile 3, 4, 8, 10.
- **Pași:**
  1. Compară lista de acțiuni făcute cu Audit Trail (admin) și „Account activity” (comerciant).
- **Rezultat așteptat:** Fiecare acțiune de admin are rândul ei cu adminul, IP-ul și valorile vechi/noi; acțiunile asupra unui cont apar și la comerciant cu IP `admin-console`, fără numele adminului și fără motiv; notele interne nu apar la comerciant.
- **Unde verific:** Audit Trail; Dashboard > Security.
- **Automatizat de:** `tests/admin-merchant-detail.test.ts`.

#### TC-SEC-12 — Screening AML pe toate căile (P1)
- **Scop:** AML se aplică la înregistrare, la salvarea adreselor și la verificarea plătitorului.
- **Precondiții:** Lista de test.
- **Pași:**
  1. Rulează TC-ACC-04, TC-STORE-15 și TC-INV-32.
- **Rezultat așteptat:** Toate trei trec.
- **Unde verific:** Ca în testele citate.
- **Automatizat de:** Manual.

#### TC-SEC-13 — Testnet refuzat în producție (P1)
- **Scop:** Nicio cale nu creează o factură pe Base Sepolia pe payvify.io.
- **Precondiții:** Niciuna.
- **Pași:**
  1. API cu `network: "base_sepolia"`.
  2. Caută în dashboard câmpul „Base Sepolia Testnet Payout Wallet”, opțiunea „Base Sepolia (local testing only)” și butonul „Simulate Testnet Payment”.
  3. System check > „Platform” > „Testnet switch”.
- **Rezultat așteptat:** 1: 400. 2: nimic nu apare. 3: OK (testnet oprit).
- **Unde verific:** API; dashboard; System check.
- **Automatizat de:** `db.api.validation`, `static.coverage.customer-rails`.

#### TC-SEC-14 — Protecția împotriva reluării (replay) (P1)
- **Scop:** Nici plățile, nici webhook-urile nu pot fi reluate.
- **Precondiții:** O factură plătită; un webhook salvat.
- **Pași:**
  1. Rulează TC-INV-27 (același hash pe altă factură).
  2. Retrimite manual (curl) un webhook vechi de 20 de minute la receptorul tău.
- **Rezultat așteptat:** 1: `TX_REPLAY_REJECTED`. 2: receptorul (exemplul din `/docs`) răspunde 400 pentru timestamp vechi.
- **Unde verific:** Răspunsuri.
- **Automatizat de:** `db.settle.once`, `tests/payment-replay-rules.test.ts`, `tests/webhook-signature.test.ts`.

#### TC-SEC-15 — Afirmații corecte despre contract (P1)
- **Scop:** Nicio pagină, document sau plugin nu spune că routerul este auditat.
- **Precondiții:** Niciuna.
- **Pași:**
  1. Caută „audited” / „audit” pe site (`/security`, `/docs`, `/networks/*`, `/compare/*`, ghiduri, blog), în `llms.txt`, `llms-full.txt` și în pluginuri.
- **Rezultat așteptat:** Nicio afirmație că PayvifyRouter ar fi auditat.
- **Unde verific:** Browser; căutare în fișiere.
- **Automatizat de:** Manual.

#### TC-SEC-16 — Cheile sunt stocate doar ca hash (P2)
- **Scop:** Cheile API și cheile personale nu sunt stocate în clar.
- **Precondiții:** Backup-ul din TC-ADM-10.
- **Pași:**
  1. Caută în backup câmpurile cheilor.
- **Rezultat așteptat:** Backup-ul nu conține cheile; autentificarea cu cheia personală compară un hash SHA-256; cheia API se caută după hash (`static.route-guards.v1`).
- **Unde verific:** Fișierul.
- **Automatizat de:** `static.route-guards.v1`.

---

## 14. Lista de verificare înainte de lansare și la fiecare deploy

### 14.1 Înainte de lansare (go-live)

Bifează fiecare punct; un punct nebifat P1 blochează lansarea.

**Configurare și secrete**
- [ ] Vercel, producție: `CRON_SECRET`, `DATABASE_URL`, `MASTER_ENCRYPTION_KEY`, `JWT_SECRET`, `ADMIN_MASTER_PIN` setate; `NEXT_PUBLIC_ENABLE_TESTNET` nesetat sau diferit de `true`. System check > „Platform” > „Required environment variables” și „Testnet switch” fără eșec.
- [ ] Vercel > Schedules listează `payment-sweep` (`*/15 * * * *`, `/api/cron/sweep`); cronul zilnic `/api/cron/maintenance` există; „Payment sweep” are ultima rulare sub 40 de minute (TC-OPS-01, TC-OPS-02).
- [ ] Rotirea `MASTER_ENCRYPTION_KEY` este planificată ca operațiune separată (strică linkurile de plată blocate existente și valorile criptate).

**Bani și contracte**
- [ ] Trezoreriile EVM (Base, Polygon, Arbitrum, BNB Smart Chain) setate, nu adresa de seed; portofelele de taxe Solana, Bitcoin, Litecoin, Dogecoin, TRON setate și valide (TC-ADM-20, TC-ADM-21). System check > fiecare rețea > „Fee wallet” fără eșec.
- [ ] Routerele PayvifyRouter (neauditate) au cod la adresa salvată, USDC/USDT acceptate, rata on-chain egală cu taxa platformei (TC-REV-03). System check: „Router contract” și „Router token list” fără eșec.
- [ ] Confirmările nu sunt sub valorile implicite (System check „Confirmations”).
- [ ] Cel puțin un RPC privat pe fiecare rețea EVM și pe Solana (System check avertizează dacă sunt doar publice).
- [ ] Plăți reale de 1 USD trecute: USDC on Base (TC-RAIL-01), USDC on Solana (TC-RAIL-14), USDT on TRON (TC-RAIL-21), plus BTC (TC-RAIL-18).
- [ ] Soldul de taxe: pauza la limita contului (TC-FEEBAL-03), plata pe EVM și pe Solana sau TRON (TC-FEEBAL-04/05/06) și limita platformei arătată singură pe paginile publice (TC-ADM-49) verificate; taxele ajung în trezorerie (TC-REV-06).

**Notificări și securitate**
- [ ] Super adminul are TOTP și Telegram înrolate, codurile de recuperare păstrate offline, PIN puternic (TC-ADM-24).
- [ ] Botul Telegram: webhook înregistrat, chat-ul admin legat, alertele alese (TC-ADM-19); System check „Admin Telegram chat” fără avertisment.
- [ ] Resend: cheie salvată, domeniu de expeditor verificat, email de test primit (TC-ADM-18).
- [ ] AML în modul „Strict Block (Recommended)”, lista populată (populare inițială, de ex. cu `npm run aml:seed-ofac`, doar conștient, pentru că scrie în baza de date).
- [ ] Antetele de securitate prezente (TC-PUB-31); matricea de autorizare verificată (TC-SEC-01).

**Produs**
- [ ] `npm run verify -- --all` PASS, raportul arhivat (TC-AUTO-13).
- [ ] Pluginurile: `npm run build:plugins -- --check` la zi, descărcările cu SHA-256 corect (TC-PLG-01); Magento și WHMCS testate pe o instalare reală (TC-MG-*, TC-WHMCS-*).
- [ ] Webhook: „Send test webhook” reușit și un `invoice.paid` real verificat cu semnătura (TC-WH-02, TC-WH-06).
- [ ] Nicio mențiune de testnet sau de contract auditat pe site (TC-PUB-24, TC-SEC-15).
- [ ] Versiunile documentelor legale setate (TC-ADM-07); banner-ul de cookie funcționează (TC-PUB-22).
- [ ] Sitemap trimis în Google Search Console; `robots.txt` corect (TC-PUB-27, TC-PUB-28).
- [ ] Monitor extern pe `/api/health` (TC-OPS-11); backup descărcat și păstrat (TC-ADM-10).
- [ ] Mentenanța oprită, „Global Checkout Operational”, toate rețelele și monedele dorite pornite; orice pauză intenționată este notată.

### 14.2 Regresie la fiecare deploy

**Înainte de merge (local, fără bază de date):**
1. `npm run typecheck` (TC-AUTO-01).
2. `npm test` (TC-AUTO-02).
3. `npm run verify` (TC-AUTO-04).
4. `npm run build:plugins -- --check` (TC-AUTO-07).
5. Dacă s-a schimbat un plugin: `npm run check:plugins` și harness-ul platformei (TC-AUTO-15...22), apoi `npm run build:plugins`.

**După deploy (producție):**
1. `npm run verify -- --http --base https://payvify.io` (TC-AUTO-12).
2. `/api/health` = 200 cu `"ok": true`.
3. Admin > System check fără „Failed” (TC-ADM-16); „Payment sweep” încă rulează (TC-OPS-01).
4. Fum (smoke): autentificare comerciant; deblocare admin; `POST /api/v1/invoices` = 201 și aceeași cerere = 200 (TC-INV-08); `/pay/<id>` se deschide; „Send test webhook” reușit; Payments, Reports, Developers se încarcă; `/docs` și `/integrations` se încarcă.
5. Dacă s-a schimbat codul de plată, decontare, taxe sau webhooks: TC-RAIL-01 și TC-RAIL-14 (plăți reale de 1 USD) și o cale directă (TC-RAIL-21), plus TC-WH-06.
6. Dacă s-a schimbat adminul: o acțiune cu step-up și intrarea ei în Audit Trail (TC-ADM-36).
7. Dacă s-a schimbat conținutul: TC-PUB-25...29.
8. Plan de revenire: Vercel > Deployments > Instant Rollback la deploy-ul anterior. Regula proiectului este ca schimbările de schemă să fie doar aditive, astfel încât codul vechi să ruleze pe schema nouă; confirmă asta pentru deploy-ul respectiv înainte de revenire.

---

## Anexa A. Date de test

### A.1 Adrese exemplu (NU trimite fonduri)

Toate au fost verificate cu validatorii aplicației (`src/lib/address-validation.ts`) la data documentului. Adresele valide sunt fie adrese publice binecunoscute, fie adrese de tip „ardere” (hash zero) fără cheie privată cunoscută. Nu trimite bani pe niciuna.

| Rețea | Valide (trebuie acceptate) | Invalide (trebuie refuzate) |
|---|---|---|
| EVM (Base, Polygon, Arbitrum, BNB Smart Chain) | `0x000000000000000000000000000000000000dEaD` | `0x000000000000000000000000000000000000dEa` (39 hex); `0x000000000000000000000000000000000000dEaG` (caracter non-hex) |
| Solana | `11111111111111111111111111111111` (System Program); `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` (mint-ul USDC, doar ca format) | `0PjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` (conține „0”); `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGG` (prea scurtă) |
| Bitcoin | `1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa` (Legacy); `3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy` (P2SH); `bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4` (SegWit, vector BIP173); `bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0` (Taproot, vector BIP350) | `1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb` (checksum); `bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t5` (checksum); `tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx` (testnet) |
| Litecoin | `LKDxGDJq5fF4FohAB8zJH24mDDNHDNtqsE` (L); `M7uAERuQW2AotfyLDyewFGcLUDtAYu9v5V` (M); `ltc1qw508d6qejxtdg4y5r3zarvary0c5xw7kgmn4n9` (SegWit); `ltc1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqp9ysmq` (SegWit) | `1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa` (adresă Bitcoin); `LKDxGDJq5fF4FohAB8zJH24mDDNHDNtqsF` (checksum) |
| Dogecoin | `D596YFweJQuHY1BbjazZYmAbt8jJPbKehC` (D); `9rSGfPZLcyCGzY4uYEL1fkzJr6fkicS2rs` (P2SH) | `LKDxGDJq5fF4FohAB8zJH24mDDNHDNtqsE` (adresă Litecoin); `D596YFweJQuHY1BbjazZYmAbt8jJPbKehD` (checksum) |
| TRON | `T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb` (adresa zero); `TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t` (contractul USDT, doar ca format) | `TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6u` (checksum); `410000000000000000000000000000000000000000` (forma hex) |

Pentru plățile reale folosește doar adresele tale. Nu lăsa niciuna dintre adresele de mai sus salvată pe un magazin care primește plăți. Pentru AML folosește o adresă de test pe care o adaugi tu în listă și o ștergi după test.

### A.2 Sume și identificatori

| Ce | Valoare | Folosit în |
|---|---|---|
| Suma standard de test | 1,00 USD (USDC pe Base sau Solana) | TC-RAIL-01, 14, pluginuri |
| BTC | 5,00 USD | TC-RAIL-18 |
| Sub minimul platformei | 0,49 USD | TC-INV-12 |
| Peste maximul platformei | 1.000.001 USD | TC-INV-12 |
| Sub minimul DOGE | 0,50 USD (dacă 1 DOGE > 0,50 USD) | TC-INV-14 |
| `order_id` pentru perechi | `QA-RAIL-01` ... `QA-RAIL-22` | 5.2 |
| `order_id` pentru idempotență | `QA-IDEM-1`, `QA-IDEM-2`, `QA-IDEM-3` | TC-INV-08...10 |
| `metadata` de test | `{"qa": "run-2026-11-30", "customer_id": "cust_qa_1"}` | TC-INV-08, TC-WH-06 |
| `metadata` prea mare | un obiect cu un text de 4.001 caractere (PowerShell: `'x' * 4001`) | TC-INV-05 |

### A.3 Șiruri pentru teste de securitate

| Scop | Șir |
|---|---|
| XSS simplu | `<script>alert(1)</script>` |
| XSS prin atribut | `<img src=x onerror=alert(1)>` |
| XSS în link | `javascript:alert(1)` |
| Injecție CSV | `=1+1`, `+cmd`, `-2+3`, `@SUM(A1)`, `=HYPERLINK("http://x","y")` |
| SSRF | `http://169.254.169.254/latest/meta-data`, `http://127.0.0.1/`, `http://[::1]/`, `https://app.internal/` |

### A.4 Cereri API gata de folosit

Creare cu alegerea clientului (înlocuiește cheia; nu o lipi în rapoarte):

```bash
curl -X POST https://payvify.io/api/v1/invoices \
  -H "Content-Type: application/json" \
  -H "X-Payvify-Key: $PAYVIFY_API_KEY" \
  -d '{"amount": 1.00, "amount_currency": "USD", "order_id": "QA-CHOICE-1", "description": "QA test", "metadata": {"qa": "1"}}'
```

Creare cu pereche fixă:

```bash
curl -X POST https://payvify.io/api/v1/invoices \
  -H "Content-Type: application/json" \
  -H "X-Payvify-Key: $PAYVIFY_API_KEY" \
  -d '{"amount": 1.00, "order_id": "QA-RAIL-01", "network": "base", "currency": "USDC"}'
```

Citire (fără cheie):

```bash
curl https://payvify.io/api/v1/invoices/inv_xxxxxxxxxxxxxxxxxxxx
```

Verificarea unei semnături de webhook (Node, într-un terminal):

```bash
node -e "const c=require('crypto');const raw=require('fs').readFileSync('body.json');console.log('sha256='+c.createHmac('sha256',process.env.PAYVIFY_WEBHOOK_SECRET).update(raw).digest('hex'))"
```

Compară rezultatul cu antetul `X-Payvify-Signature` al livrării (corpul brut, exact cum a fost primit).

---

## Anexa B. Glosar RO-EN al termenilor din interfață

| Română (în acest document) | Engleză (în produs) | Explicație |
|---|---|---|
| factură | invoice | O cerere de plată cu sumă, monedă, termen; ID `inv_` + 20 hex. |
| link de plată semnat | payment link | Link spre `/@username`, nu expiră, poate fi plătit de mai multe ori; „Locked” sau „Editable”. |
| link de factură | invoice link | O singură factură, cu termen; „One-off invoice links”, „Create invoice link”. |
| pagina publică | public payment page (`/@username`) | Pagina unde oricine îți poate plăti. |
| magazin | store | Ține adresele de plată, cheia API și secretul de webhook; ID `mrc_`. |
| adresă de plată | payout wallet / payout address | Adresa ta unde ajung banii. |
| cheie API | API key (`X-Payvify-Key`, `pvf_live_...`) | Pentru serverul tău, la crearea facturilor. |
| cheie personală | Personal Access API Key (`pvf_user_...`) | A treia credențială la autentificare. |
| secret de webhook | webhook secret (`whsec_...`) | Cheia HMAC cu care verifici webhook-urile. |
| sold de taxe | fee balance | Taxele care nu s-au putut lua on-chain; pauză la limita contului (limita platformei, implicit 5 USD, sau una proprie). |
| împărțire prin router | router split (`router_split`) | Taxa separată de contractul PayvifyRouter în aceeași tranzacție. |
| transfer direct | direct transfer (`direct_p2p`) | Toată suma la comerciant; taxa pe sold. |
| decontare | settlement | Marcarea facturii ca plătită după verificarea on-chain. |
| alegerea clientului | customer choice / universal checkout | Clientul alege rețeaua și moneda pe pagina de plată. |
| sumă deschisă | open amount („Client Enters Amount”) | Clientul introduce suma. |
| confirmări | confirmations | Blocuri după tranzacție până la „paid”. |
| livrare | delivery | O încercare de webhook (`whlog_...`). |
| reîncercare automată | automatic retry | Până la 5 încercări, la 2, 10, 30, 120 de minute, verificate la 15 minute. |
| retrimitere | resend | Trimitere manuală; intră în cele 5 încercări. |
| rotire | rotate | Înlocuirea cheii sau a secretului; valoarea veche nu mai merge. |
| afișare | reveal | Arătarea valorii complete pentru 2 minute. |
| întrerupător | kill-switch | Oprirea creării de facturi global, pe rețea sau pe monedă. |
| confirmare suplimentară | step-up | PIN-ul master sau codul 2FA cerut la acțiunile sensibile. |
| jurnal de audit | Audit Trail | Istoricul acțiunilor de admin. |
| trezorerie / portofel de taxe | treasury / fee wallet | Adresa platformei unde ajung taxele. |
| suprataxă | surcharge | Taxa în plus pentru white-label, sub prag. |
| verificare AML | AML screening | Verificarea adreselor față de liste de sancțiuni și fraude. |
| sweep | payment sweep | Rularea la 15 minute care caută plăți, expiră facturi și reîncearcă webhook-uri. |
| testnet | testnet | Rețea de test; payvify.io NU are. |

---

## Anexa C. Fișă rapidă API

**Endpoint-uri**

| Metodă și cale | Autentificare | Limită | Rezultat |
|---|---|---|---|
| `POST /api/v1/invoices` | `X-Payvify-Key: pvf_live_...` | 120/min/IP | 201 nou; 200 aceeași factură deschisă doar când întreaga cerere este identică |
| `GET /api/v1/invoices/{invoice_id}` | niciuna | 180/min/IP | statusul și detaliile; 404 `{"error": "Invoice not found."}` |
| `POST /api/v1/invoices/{invoice_id}` | niciuna | 60/min/IP | acțiunile paginii de plată (hash, sumă deschisă, alegerea monedei) |
| `POST /api/verify-payment` | niciuna | 60/min/IP | verifică un hash; `MALFORMED_TX_HASH`, `WRONG_NETWORK`, `TX_REPLAY_REJECTED`, `INVOICE_ALREADY_PAID` |
| `GET /api/health` | niciuna | - | `{"ok": true, ...}` sau 503 |

**Câmpurile cererii de creare:** `amount` (număr), `amount_currency` (`USD`/`EUR`), `currency`, `network`, `order_id` (1-128 caractere, șir), `callback_url`, `success_url`, `description` (până la 240), `metadata` (obiect, cel mult 4.000 de caractere ca JSON), `allow_open_amount`, `settlement_mode` (`auto`, `router_split`, `direct_p2p`).

**Statusuri:** `pending` -> `confirming` -> `paid`; `expired` după fereastra de plată (30 de minute implicit); o plată dovedită în 26 de ore după expirare poate deconta factura. Nu există „underpaid”, „overpaid” sau „cancelled”.

**Erori:**

| HTTP | `code` | Când |
|---|---|---|
| 400 | - | JSON invalid („Invalid JSON payload.”), validare („Validation failed” + `issues`), limite globale, lipsă adresă |
| 400 | `AMOUNT_BELOW_RAIL_MINIMUM` / `AMOUNT_ABOVE_RAIL_MAXIMUM` | limitele unei perechi |
| 400 | `AMOUNT_OUTSIDE_RAIL_LIMITS` | alegerea clientului: nicio monedă nu acceptă suma |
| 400 | `AMOUNT_BELOW_COIN_MINIMUM` | sub minimul monedei (de ex. sub 1 DOGE) |
| 400 | `FEE_BALANCE_DUE` | soldul de taxe la limita contului, implicit 5 USD (BTC, LTC, DOGE, TRON, monede native, transferuri directe) |
| 401 | - | cheie lipsă, malformată sau necunoscută |
| 403 | - | proprietarul magazinului blocat sau inactiv |
| 429 | - | limită de rată (`Retry-After` la creare) |
| 500 | - | eroare internă; nimic creat |
| 503 | `CHECKOUT_PAUSED` / `CHAIN_PAUSED` / `COIN_PAUSED` / `PRICE_UNAVAILABLE` | pauză globală, de rețea, de monedă sau lipsă de preț |

**Webhook:** POST JSON la `callback_url` sau la URL-ul magazinului; antete `Content-Type: application/json`, `User-Agent: Payvify-Webhook-Dispatcher/1.0`, `X-Payvify-Signature: sha256=<hex>` (HMAC-SHA256 pe corpul brut, cu secretul `whsec_` întreg), `X-Payvify-Event`, `X-Payvify-Delivery: whlog_<20 hex>`. Corpul are 22 de chei în ordinea din TC-WH-06; refuză un `timestamp` mai vechi de 15 minute. Răspunde 2xx în 8 secunde; fără redirecționări. Cel mult 5 încercări (2, 10, 30, 120 de minute, verificate la 15 minute). Testul din dashboard are `"test": true` și `invoice_id` `inv_test_...`.

**URL-urile de webhook ale pluginurilor (pentru regulile de firewall):**

| Plugin | Adresă |
|---|---|
| WooCommerce | `/?wc-api=wc_payvify_gateway` sau `/wc-api/wc_payvify_gateway/` |
| Easy Digital Downloads | `/index.php?edd-listener=payvify` |
| PrestaShop | `/module/payvify/webhook` cu URL-uri prietenoase, altfel `index.php?fc=module&module=payvify&controller=webhook` (adresa exactă apare la „Webhook address” în setări); verificarea: `/module/payvify/cron?token=...` |
| OpenCart | `index.php?route=extension/payvify/payment/payvify.callback` (webhook); verificarea: `index.php?route=extension/payvify/payment/payvify.cron&token=...` |
| Magento 2 | `/payvify/webhook` (al store view-ului comenzii) |
| WHMCS | `/modules/gateways/callback/payvify.php` |

