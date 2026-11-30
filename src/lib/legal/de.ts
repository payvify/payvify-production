import type { LegalLocaleBundle } from "./types";

export const legalDe: LegalLocaleBundle = {
  ui: {
    effectiveDateLabel: "Datum des Inkrafttretens",
    policyVersionLabel: "Richtlinienversion",
    tocHeading: "Inhaltsverzeichnis",
    printButtonLabel: "Drucken / Als PDF speichern",
    openCookieSettingsButton: "Cookie-Einstellungen",
    homeBreadcrumb: "Startseite",
    nonCustodialBadge: "Strikte Non-Custodial-Software-Governance",
    relatedPoliciesHeading: "Weiterführende Rechts- und Governance-Dokumente",
    termsLinkLabel: "Allgemeine Geschäftsbedingungen",
    privacyLinkLabel: "DSGVO-Datenschutzerklärung",
    cookiesLinkLabel: "Cookie-Richtlinie",
  },
  terms: {
    title: "Allgemeine Geschäfts- und Nutzungsbedingungen (AGB)",
    metaTitle: "AGB — Non-Custodial-Zahlungsrouting-Vereinbarung",
    metaDescription:
      "Umfassende Allgemeine Geschäftsbedingungen für die Non-Custodial-Zahlungssoftware Payvify.io, PayvifyRouter-Smart-Contracts, REST-APIs und Händlerpflichten.",
    effectiveDateValue: "24. November 2026",
    intro:
      "Diese Allgemeinen Geschäfts- und Nutzungsbedingungen („Bedingungen“) bilden einen rechtsverbindlichen Vertrag zwischen Ihnen (als unabhängigem Creator, Freelancer, Entwickler, gewerblichem Händler oder Käufer) und Payvify Non-Custodial Payment Systems („Payvify“, „wir“ oder „uns“) über den Zugang und die Nutzung der Softwareplattform payvify.io, der REST-APIs, des WooCommerce-Plugins, gehosteter Zahlungsseiten sowie quelloffener EVM-Smart-Contract-Schnittstellen.",
    sections: [
      {
        id: "section-1",
        heading: "1. Geltungsbereich, Zustimmung und Teilnahmeberechtigung",
        paragraphs: [
          "Mit der Registrierung eines Payvify-Kontos, dem Erstellen von Zahlungsrechnungen, dem Aufruf von Payvify-API-Endpunkten oder der Interaktion mit einer gehosteten Checkout-Oberfläche bzw. dem PayvifyRouter-Smart-Contract bestätigen Sie, dass Sie diese Bedingungen, unsere Datenschutzerklärung und unsere Cookie-Richtlinie gelesen, verstanden und verbindlich akzeptiert haben.",
          "Sie sichern zu, dass Sie mindestens achtzehn (18) Jahre alt (bzw. in Ihrer Rechtsordnung volljährig) und unbeschränkt geschäftsfähig sind sowie – falls Sie im Namen eines Unternehmens handeln – über die erforderliche Vertretungsmacht verfügen.",
        ],
      },
      {
        id: "section-2",
        heading: "2. Art des Dienstes — Strikt nicht-verwahrende (Non-Custodial) Softwareschnittstelle",
        paragraphs: [
          "Payvify ist ausschließlich ein Anbieter technischer Non-Custodial-Orchestrierungssoftware, öffentlicher Blockchain-RPC-Indexierung, kryptografischer Webhook-Zustellung und Smart-Contract-Schnittstellen. Payvify ist KEINE Bank, kein Kreditinstitut, kein Zahlungsinstitut, kein Finanztransferdienstleister, kein Kryptoverwahrer (Custodian/VASP), keine Börse, kein Broker und kein Treuhänder (Escrow).",
          "Zu keinem Zeitpunkt eines Zahlungsvorgangs erzeugt, speichert, besitzt, bündelt, verwahrt oder kontrolliert Payvify private Schlüssel oder Gelder von Händlern oder Käufern, noch verfügt Payvify über die technische Möglichkeit, Guthaben einzufrieren, einzuziehen oder umzuleiten. Sämtliche Transfers digitaler Vermögenswerte erfolgen direkt Peer-to-Peer auf öffentlichen EVM-Blockchains (Base, Polygon, Arbitrum One, BNB Smart Chain), Solana und Bitcoin zwischen der selbstverwalteten Wallet des Käufers und der Auszahlungs-Wallet des Händlers (entweder direkt oder über atomares On-Chain-Split-Settlement).",
        ],
      },
      {
        id: "section-3",
        heading: "3. Kontoregistrierung, kryptografische API-Schlüssel (pvf_user_) und Sicherheitsverantwortung",
        paragraphs: [
          "Die Händler-Authentifizierung nutzt eine Drei-Faktor-Architektur bestehend aus Benutzername, Master-Passwort und einem kryptografisch erzeugten persönlichen 256-Bit-Zugangsschlüssel mit dem Präfix pvf_user_. Für Shop-Integrationen werden zusätzlich Store-API-Schlüssel (pvf_live_) und Webhook-HMAC-Geheimnisse (whsec_) bereitgestellt.",
          "Sie tragen die alleinige und ausschließliche Verantwortung für die Sicherung Ihrer Zugangsdaten, Ihres pvf_user_-Schlüssels, der privaten Schlüssel und Seed-Phrasen Ihrer Hardware- oder Software-Wallets sowie Ihrer Zwei-Faktor-Authentifizierung (2FA). Da Payvify niemals Klartext-Passwörter oder private Wallet-Schlüssel speichert, führt der Verlust Ihrer Wallet-Seed-Phrase unwiderruflich zum Verlust des Zugriffs auf die dort liegenden Vermögenswerte.",
        ],
        bullets: [
          "Prüfen Sie stets die EIP-55-Prüfsumme jeder hinterlegten EVM-Auszahlungsadresse auf Base, Polygon, Arbitrum One und BNB Smart Chain.",
          "Halten Sie die 2FA-Wallet-Sperre (Wallet-Lock) aktiviert, bevor Sie Auszahlungsadressen ändern.",
          "Rotieren Sie Store-API-Schlüssel und Webhook-Geheimnisse im Händler-Dashboard sofort bei Verdacht auf eine Serverkompromittierung.",
        ],
      },
      {
        id: "section-4",
        heading: "4. Protokoll-Routing-Gebühr ({{fee_percent}}) gegenüber Blockchain-Netzwerkgebühren (Gas)",
        paragraphs: [
          "Payvify erhebt keine monatlichen Grundgebühren ($0.00/Monat) und keine Einrichtungsgebühren. Bei Abwicklung über den Smart-Contract-Split-Modus (router_split) zieht PayvifyRouter.sol atomar die aktive Protokoll-Routing-Gebühr ab (standardmäßig {{fee_percent,dp2}}, im unveränderlichen Solidity-Bytecode dauerhaft auf maximal MAX_FEE_BPS = 500 bzw. 5.00% begrenzt) und überweist den Nettobetrag ({{net_percent,dp2}} beim Standardsatz) innerhalb derselben EVM-Transaktion direkt an die Wallet des Händlers.",
          "Auf der Blockchain abgerechnete Protokollgebühren sind endgültig und nicht erstattungsfähig. Unabhängig von der Payvify-Gebühr fallen für jede Blockchain-Transaktion Netzwerk-Gasgebühren im nativen Token des jeweiligen Netzwerks (ETH auf Base/Arbitrum, POL auf Polygon, BNB auf BNB Smart Chain) an, die vom Absender direkt an die Netzwerk-Validatoren gezahlt werden.",
        ],
      },
      {
        id: "section-5",
        heading: "5. Unwiderruflichkeit von Blockchain-Transaktionen und Ausschluss von Rückbuchungen",
        paragraphs: [
          "Auf öffentlichen EVM-Blockchains bestätigte Transaktionen sind kryptografisch unveränderlich und unumkehrbar. Weder Payvify noch ein Netzwerk-Validator kann einen bestätigten Stablecoin-Transfer stornieren, zurückholen oder eine Rückbuchung (Chargeback) durchführen.",
          "Jegliche kaufmännischen Streitigkeiten über Warenlieferung, Leistungsqualität, Überzahlungen, Unterzahlungen, Überweisungen im falschen Netzwerk oder Rückerstattungswünsche bestehen ausschließlich zwischen Käufer und Händler. Der Händler entscheidet eigenverantwortlich über freiwillige Rücküberweisungen aus seiner eigenen Wallet.",
        ],
      },
      {
        id: "section-6",
        heading: "6. Pflichten des Händlers, Steuerkonformität und verbotene Aktivitäten",
        paragraphs: [
          "Händler sind allein verantwortlich für die Ermittlung, Erhebung, Meldung und Abführung sämtlicher anfallenden Steuern (Umsatzsteuer/MwSt., Ertragsteuern), Buchführungspflichten und lokalen gewerberechtlichen Vorgaben.",
          "Es ist streng untersagt, Software, APIs oder Zahlungslinks von Payvify für rechtswidrige, täuschende oder sanktionierte Zwecke einzusetzen.",
        ],
        bullets: [
          "Verstöße gegen internationale Wirtschaftssanktionen (insbesondere OFAC-, EU-, UN- oder UK-HM-Treasury-Sanktionslisten).",
          "Handel mit illegalen Betäubungsmitteln, gestohlenen Daten, Schadsoftware, Ransomware, Produktfälschungen, nicht einvernehmlichen Inhalten oder illegalen Waffen.",
          "Betrügerische Anlagemodelle, Phishing, Schneeballsysteme, Geldwäsche oder Terrorismusfinanzierung.",
          "Versuche, Transaktions-Hashes zu fälschen, RPC-Endpunkte zu missbrauchen oder Anti-Replay-Schutzmechanismen zu umgehen.",
        ],
      },
      {
        id: "section-7",
        heading: "7. Risiken von Smart Contracts, RPC-Knoten und Blockchain-Netzwerken",
        paragraphs: [
          "Sie erkennen die inhärenten technischen Risiken kryptografischer Protokolle und öffentlicher Blockchain-Netzwerke ausdrücklich an. Obwohl PayvifyRouter.sol auf OpenZeppelin ReentrancyGuard und SafeERC20 aufbaut und Payvify einen Multi-RPC-Failover-Pool betreibt, hat Payvify keine Kontrolle über öffentliche Blockchains oder Stablecoin-Emittenten.",
          "Payvify haftet nicht für Verluste oder Verzögerungen infolge von Block-Reorganisationen, Chain-Forks, L2-Sequencer-Ausfällen, Gaspreis-Spitzen, Ausfällen externer RPC-Anbieter, Adresssperrungen oder Kursabweichungen (Depeg) von USDC oder USDT sowie Fehlern in Drittanbieter-Web3-Wallets.",
        ],
      },
      {
        id: "section-8",
        heading: "8. API-Nutzung, Ratenbegrenzungen (Rate Limits), Webhooks und Fair Use",
        paragraphs: [
          "Der Zugriff auf die Payvify-REST-APIs (/api/v1/invoices, /api/verify-payment) unterliegt automatisierten IP- und schlüsselbasierten Ratenbegrenzungen zum Schutz der Systemstabilität. Missbräuchliches Scraping, Denial-of-Service-Lasten oder exzessives Polling können zu HTTP-429-Drosselungen oder zur Sperrung des API-Schlüssels führen.",
          "Händler mit automatisierter Bestellabwicklung müssen den HMAC-SHA256-Header X-Payvify-Signature kryptografisch prüfen und idempotent sicherstellen, dass status === 'paid' vorliegt, bevor Leistungen freigegeben werden.",
        ],
      },
      {
        id: "section-9",
        heading: "9. Geistiges Eigentum, Open-Source-Komponenten und Werbeplätze",
        paragraphs: [
          "Die Marke Payvify, das Oberflächendesign, die Dokumentation, redaktionelle Fachartikel und die Orchestrierungssoftware verbleiben im geistigen Eigentum von Payvify, vorbehaltlich geltender Open-Source-Lizenzen für eigenständige Smart-Contract- oder Plugin-Dateien.",
          "Auf einzelnen Seiten können klar gekennzeichnete Eigenhinweise oder gesponserte Drittanbieter-Banner eingeblendet werden. Payvify übernimmt keine Gewähr oder Haftung für dort beworbene Angebote Dritter.",
        ],
      },
      {
        id: "section-10",
        heading: "10. Gewährleistungsausschluss („WIE BESEHEN“) und Haftungsbeschränkung",
        paragraphs: [
          "DIE PAYVIFY-SOFTWARE, SMART CONTRACTS, APIS UND DOKUMENTATION WERDEN STRIKT „WIE BESEHEN“ (AS IS) UND „NACH VERFÜGBARKEIT“ (AS AVAILABLE) OHNE JEGLICHE AUSDRÜCKLICHE ODER STILLSCHWEIGENDE GEWÄHRLEISTUNG BEREITGESTELLT, EINSCHLIESSLICH DER MARKTGÄNGIGKEIT, EIGNUNG FÜR EINEN BESTIMMTEN ZWECK ODER UNUNTERBROCHENEN VERFÜGBARKEIT.",
          "SOWEIT GESETZLICH ZULÄSSIG, HAFTEN PAYVIFY UND SEINE ENTWICKLER NICHT FÜR INDIREKTE, ZUFÄLLIGE ODER FOLGESCHÄDEN, ENTGANGENEN GEWINN ODER DEN VERLUST DIGITALER VERMÖGENSWERTE. IN JEDEM FALL IST DIE GESAMTHAFTUNG VON PAYVIFY DER HÖHE NACH AUF DIE SUMME DER PROTOKOLLGEBÜHREN BEGRENZT, DIE PAYVIFY IN DEN DREI (3) MONATEN VOR DEM SCHADENSEREIGNIS TATSÄCHLICH VON IHREM KONTO ERHALTEN HAT.",
        ],
      },
      {
        id: "section-11",
        heading: "11. Kontosperrung, Kündigung und Datenexport",
        paragraphs: [
          "Sie können die Nutzung von Payvify jederzeit beenden und Ihr Rechnungsjournal im CSV-Format direkt aus dem Händler-Dashboard exportieren. Payvify behält sich vor, den Dashboard- und API-Zugang (status = banned) bei Verstößen gegen Abschnitt 6 oder Sicherheitsgefährdungen zu sperren.",
          "Aufgrund der strikten Non-Custodial-Architektur berührt oder blockiert eine Sperrung des Softwarezugangs niemals Guthaben, die bereits auf Ihrer externen EVM-Wallet eingegangen sind.",
        ],
      },
      {
        id: "section-12",
        heading: "12. Änderungen der Bedingungen und Kontaktinformationen",
        paragraphs: [
          "Wir können diese Bedingungen anpassen, um Protokoll-Upgrades, neue Netzwerke oder gesetzliche Vorgaben abzubilden. Bei jeder Aktualisierung werden die oben angezeigte Richtlinienversion und das Datum des Inkrafttretens erhöht. Die fortgesetzte Nutzung gilt als Zustimmung zur aktualisierten Fassung.",
          "Rechtliche Anfragen richten Sie bitte an legal@payvify.io.",
        ],
      },
    ],
  },
  privacy: {
    title: "Datenschutzerklärung gemäß DSGVO und ePrivacy",
    metaTitle: "Datenschutzerklärung — DSGVO-Datenminimierung & AES-256-GCM-Schutz",
    metaDescription:
      "Umfassende DSGVO-, ePrivacy- und CCPA-Datenschutzerklärung zu Payvifys Non-Custodial-Datenminimierung, AES-256-GCM-Verschlüsselung, Blockchain-Transparenz und Betroffenenrechten.",
    effectiveDateValue: "24. November 2026",
    intro:
      "Payvify Non-Custodial Payment Systems („Payvify“, „wir“) entwickelt Zahlungsinfrastruktur nach dem Grundsatz kryptografischer Datenminimierung. Diese Datenschutzerklärung erläutert die Verarbeitung eng begrenzter technischer Kontodaten gemäß der Verordnung (EU) 2016/679 (Datenschutz-Grundverordnung — „DSGVO“), der Richtlinie 2002/58/EG („ePrivacy-Richtlinie“) sowie anwendbarer internationaler Datenschutzgesetze einschließlich CCPA/CPRA.",
    sections: [
      {
        id: "section-1",
        heading: "1. Verantwortlicher und Geltungsbereich",
        paragraphs: [
          "Payvify ist Verantwortlicher im Sinne der DSGVO für Kontoregistrierungen, Dashboard-Einstellungen und Sicherheitsprotokolle auf payvify.io. Erstellen Händler über unsere API Rechnungen mit Bestellreferenzen oder Metadaten, handelt der jeweilige Händler als eigenständiger Verantwortlicher gegenüber seinem Käufer, während Payvify die technischen Rechnungsdaten ausschließlich zur On-Chain-Verifizierung und Zustellung signierter Webhooks verarbeitet.",
        ],
      },
      {
        id: "section-2",
        heading: "2. Grundsatz der Datenminimierung — Welche Daten wir erheben",
        paragraphs: [
          "Wir verarbeiten ausschließlich das technische Minimum an Daten, das für das Non-Custodial-Routing und den Kontoschutz unerlässlich ist:",
        ],
        bullets: [
          "Kontozugangsdaten: Gewählter Benutzername, gesalzener bcryptjs-Passwort-Hash (Cost 12), SHA-256-Hash und AES-256-GCM-Chiffretext Ihres persönlichen Zugangsschlüssels sowie eine optionale AES-256-GCM-verschlüsselte Wiederherstellungs-E-Mail.",
          "Händler- & Freelancer-Konfiguration: Öffentliche Auszahlungsadressen für EVM (0x...), Solana (Base58) und Bitcoin (bc1... / 1... / 3...), optionale öffentliche Profil-Biografie, Shop-Namen, Webhook-Ziel-URLs sowie AES-256-GCM-verschlüsselte API-Schlüssel und Webhook-Geheimnisse.",
          "Rechnungs- & Abwicklungstelemetrie: Bestellnummern, Token-Beträge, gewähltes Blockchain-Netzwerk (EVM, Solana oder Bitcoin), öffentliche Zahler-Wallet-Adresse, öffentlicher Transaktions-Hash (tx_hash), Blockbestätigungen und HTTP-Webhook-Protokolle.",
          "Sicherheits- & Missbrauchsschutzprotokolle: Client-IP-Adresse, gekürzter User-Agent, Rate-Limit-Zähler und Authentifizierungsereignisse zur Abwehr von Brute-Force- und Replay-Angriffen.",
          "Besuchsstatistik: Cookiefreie Zählung von Seitenaufrufen (Seite, verweisende Website, Land, Gerätetyp, Browserfamilie und Kampagnen-Tags), 400 Tage lang gespeichert; IP-Adressen und User-Agent-Zeichenketten werden nicht gespeichert, und Besucher werden über einen Hash gezählt, dessen zufälliger Schlüssel täglich wechselt und anschließend gelöscht wird, sodass Besuche nicht tageübergreifend verknüpft werden können.",
        ],
      },
      {
        id: "section-3",
        heading: "3. Daten, die wir NIEMALS erheben",
        paragraphs: [
          "Bauartbedingt fordert, erhebt, überträgt oder speichert Payvify niemals:",
        ],
        bullets: [
          "Private Wallet-Schlüssel, mnemonische Seed-Phrasen oder Keystore-Passwörter.",
          "Fiat-Bankverbindungen, Zahlungskartendaten (PAN/CVV) oder verwahrte Kundenguthaben.",
          "Amtliche Ausweisdokumente, biometrische Selfies oder invasive KYC-Datensammlungen.",
          "Unbefugtes seitenübergreifendes Verhaltens-Profiling oder externe QR-Code-Tracking-Server auf Bezahlseiten.",
        ],
      },
      {
        id: "section-4",
        heading: "4. Transparenzhinweis zu öffentlichen Blockchains",
        paragraphs: [
          "WICHTIGER HINWEIS: Kryptowährungszahlungen erfolgen direkt auf dezentralen öffentlichen Blockchains (Base, Polygon, Arbitrum One, BNB Smart Chain, Solana, Bitcoin und Base Sepolia). Wallet-Adressen, überwiesene Token-Beträge, Smart-Contract-Events (PaymentRouted) und Transaktions-Hashes auf öffentlichen Blockchains sind dauerhaft öffentlich einsehbar, auf tausenden unabhängigen Knoten weltweit repliziert und kryptografisch unveränderlich.",
          "Payvify betreibt oder kontrolliert keine öffentlichen Blockchains und kann On-Chain-Einträge technisch nicht gemäß Art. 17 DSGVO („Recht auf Löschung“) verändern oder löschen. Off-Chain-Daten in der Payvify-Datenbank unterliegen uneingeschränkt unseren nachstehenden Löschregeln.",
        ],
      },
      {
        id: "section-5",
        heading: "5. Rechtsgrundlagen der Verarbeitung nach Art. 6 DSGVO",
        paragraphs: [
          "Für Nutzer im Europäischen Wirtschaftsraum (EWR), im Vereinigten Königreich und in der Schweiz stützen wir die Verarbeitung auf folgende Rechtsgrundlagen:",
        ],
        bullets: [
          "Vertragserfüllung — Art. 6 Abs. 1 lit. b DSGVO: Verarbeitung von Kontodaten, öffentlichen Auszahlungsadressen, Rechnungsstatus und Webhooks zur Bereitstellung des angeforderten Non-Custodial-Dienstes.",
          "Berechtigtes Interesse — Art. 6 Abs. 1 lit. f DSGVO: Verarbeitung von IP-Ratenbegrenzungen, OTP-Challenges, Anti-Replay-Prüfungen und bereinigten Sicherheitsprotokollen zum Schutz vor Betrug und unbefugtem Zugriff.",
          "Ausdrückliche Einwilligung — Art. 6 Abs. 1 lit. a DSGVO & Art. 5 Abs. 3 ePrivacy: Speicherung optionaler funktionaler UI-Präferenzen oder Laden von Drittanbieter-Werbeslots AUSSCHLIESSLICH nach aktiver Einwilligung im Cookie-Präferenzcenter.",
        ],
      },
      {
        id: "section-6",
        heading: "6. Datensicherheit und kryptografische Schutzmaßnahmen",
        paragraphs: [
          "Payvify setzt mehrschichtige Sicherheitsmechanismen ein: authentifizierte AES-256-GCM-Verschlüsselung (zufällige 96-Bit-IVs und 128-Bit-Integritätstags) für sämtliche API-Schlüssel, Webhook-Geheimnisse, optionale E-Mail-Adressen und benutzerdefinierte RPC-URLs; bcrypt-Passwort-Hashing (Cost 12); signierte JWT-Sitzungscookies mit HttpOnly und SameSite=Lax; 2FA-Wallet-Lock; parametrisierte PostgreSQL-Abfragen über TLS; sowie lokale QR-Generierung (EIP-681, Solana Pay und BIP-21) ohne externe Bildserver.",
        ],
      },
      {
        id: "section-7",
        heading: "7. Speicherdauer und Löschkonzept",
        paragraphs: [
          "Konto- und Shop-Konfigurationen werden gespeichert, solange Ihr Konto aktiv ist. Abgelaufene unbezahlte Rechnungen und eingelöste OTP-Codes werden regelmäßig bereinigt. Sicherheits- und Rate-Limit-Protokolle werden nur so lange aufbewahrt, wie dies zur Missbrauchsaufklärung erforderlich ist (in der Regel 30 bis 90 Tage).",
          "Nach bestätigtem Löschantrag entfernt Payvify Ihr Profil, Ihre verschlüsselte E-Mail, API-Schlüssel und Webhook-Geheimnisse innerhalb von dreißig (30) Tagen endgültig aus den aktiven Datenbanken, sofern keine gesetzlichen Aufbewahrungspflichten für anonymisierte Buchungsbelege bestehen.",
        ],
      },
      {
        id: "section-8",
        heading: "8. Drittinfrastruktur und Auftragsverarbeiter",
        paragraphs: [
          "Payvify reduziert externe Dienstleister auf ein Minimum. Anwendungsdaten werden in einer verwalteten PostgreSQL-Datenbank gespeichert, geschützt durch TLS bei der Übertragung und AES-256-GCM im Ruhezustand. Zur Blockverifizierung fragt der Server JSON-RPC- und Esplora-Knoten für Base, Polygon, Arbitrum, BNB Chain, Solana und Bitcoin ab und übermittelt dabei ausschließlich öffentliche Block- und Transaktionsabfragen – niemals Händler-E-Mails oder Zugangsdaten. Kontaktanfragen über /contact können über die Resend-HTTPS-API zugestellt werden; bei optional aktivierter Telegram-2FA werden Einmalcodes über die Telegram Bot API gesendet.",
        ],
      },
      {
        id: "section-9",
        heading: "9. Ihre Datenschutzrechte nach DSGVO und CCPA",
        paragraphs: [
          "Je nach Rechtsordnung stehen Ihnen unentgeltlich folgende Rechte zu:",
        ],
        bullets: [
          "Auskunft und Datenübertragbarkeit (Art. 15 & 20 DSGVO): Einsicht in Ihre Kontodaten und jederzeitiger Export Ihrer Rechnungsdaten im maschinenlesbaren CSV-Format.",
          "Berichtigung und Löschung (Art. 16 & 17 DSGVO): Aktualisierung Ihrer Biografie, Wallets oder E-Mail bzw. Löschung personenbezogener Off-Chain-Daten.",
          "Einschränkung und Widerspruch (Art. 18 & 21 DSGVO): Widerspruch gegen Verarbeitungen auf Grundlage berechtigter Interessen.",
          "Jederzeitiger Widerruf der Einwilligung (Art. 7 Abs. 3 DSGVO): Sofortiger Widerruf funktionaler oder werbebezogener Cookie-Einwilligungen über die Schaltfläche „Cookie-Einstellungen“ in der Fußzeile.",
          "CCPA/CPRA-Garantie (Kein Datenverkauf): Payvify verkauft KEINE personenbezogenen Daten und benachteiligt keinen Nutzer wegen der Ausübung seiner Datenschutzrechte.",
          "Beschwerderecht: Betroffene im EWR und UK können sich jederzeit an ihre zuständige Datenschutzaufsichtsbehörde wenden.",
        ],
      },
      {
        id: "section-10",
        heading: "10. Internationale Datentransfers, Jugendschutz, Änderungen und Kontakt",
        paragraphs: [
          "Soweit technische Infrastruktur Übermittlungen außerhalb des EWR erfordert, stützen wir diese auf die Standardvertragsklauseln (SCC) der Europäischen Kommission in Verbindung mit TLS-1.3-Transportverschlüsselung und AES-256-GCM-Ruheverschlüsselung. Die Dienste von Payvify richten sich nicht an Personen unter 18 Jahren.",
          "Wesentliche Aktualisierungen erhöhen die oben ausgewiesene Richtlinienversion. Zur Ausübung Ihrer Rechte erreichen Sie unseren Datenschutzbeauftragten unter privacy@payvify.io.",
        ],
      },
    ],
  },
  cookies: {
    title: "Cookie- und Lokale-Speicher-Richtlinie",
    metaTitle: "Cookie-Richtlinie — ePrivacy- & DSGVO-Speicherverzeichnis",
    metaDescription:
      "Vollständiges Verzeichnis aller First-Party-Cookies und localStorage-Schlüssel von Payvify.io einschließlich payvify_session, NEXT_LOCALE, payvify_cookie_consent und einwilligungsbasierter Werbeslots.",
    effectiveDateValue: "24. November 2026",
    intro:
      "Diese Cookie- und Lokale-Speicher-Richtlinie erläutert transparent, welche Cookies und Browser-Speicherschlüssel Payvify.io einsetzt, welchem genauen technischen Zweck sie dienen und wie Sie gemäß der EU-Richtlinie 2002/58/EG (ePrivacy) sowie der DSGVO jederzeit die volle Kontrolle über nicht notwendige Speicherungen behalten.",
    inventoryHeading: "Vollständiges Verzeichnis der Cookies und Browser-Speicherschlüssel",
    inventoryColumns: {
      name: "Cookie / Speicherschlüssel",
      storageType: "Typ",
      category: "Einwilligungskategorie",
      purpose: "Genauer technischer Zweck",
      duration: "Speicherdauer / Ablauf",
    },
    inventoryRows: [
      {
        name: "payvify_session",
        storageType: "HTTP-Cookie (HttpOnly, SameSite=Lax)",
        category: "Unbedingt erforderlich",
        purpose:
          "Speichert das kryptografisch signierte HS256-JWT-Sitzungstoken für angemeldete Händler und Administratoren. Für Client-JavaScript unzugänglich.",
        duration: "7 Tage (oder sofortige Löschung beim Abmelden)",
      },
      {
        name: "NEXT_LOCALE",
        storageType: "HTTP-Cookie (SameSite=Lax)",
        category: "Unbedingt erforderlich",
        purpose:
          "Speichert die vom Nutzer ausdrücklich gewählte Oberflächen- und Vertragssprache (en, ru, es, fr, de) zur sprachgerechten Darstellung.",
        duration: "365 Tage",
      },
      {
        name: "payvify_cookie_consent",
        storageType: "HTTP-Cookie (SameSite=Lax) & localStorage",
        category: "Unbedingt erforderlich",
        purpose:
          "Dokumentiert Ihre granulare DSGVO-Einwilligung (necessary, functional, analytics_ads, Richtlinienversion und ISO-Zeitstempel), damit abgelehnte Kategorien blockiert bleiben.",
        duration: "180 Tage (oder bis zu einer neuen Richtlinienversion)",
      },
      {
        name: "PAYVIFY_REF",
        storageType: "HTTP-Cookie (SameSite=Lax, First-Party)",
        category: "Unbedingt erforderlich / Partner-Zuordnung",
        purpose:
          "Speichert den alphanumerischen Partner-Empfehlungscode (PVF...) ausschließlich nach Aufruf eines expliziten ?ref=-Affiliate-Links zur Zuordnung von Händlerregistrierungen ohne Cross-Site-Tracking.",
        duration: "30 Tage",
      },
      {
        name: "payvify_ui_prefs",
        storageType: "Browser-localStorage",
        category: "Funktional",
        purpose:
          "Speichert optionale Komforteinstellungen der Oberfläche, etwa das Einklappen der Schnellstart-Checkliste im Dashboard. Wird nur bei Zustimmung zu Funktionalen Cookies gesetzt.",
        duration: "Dauerhaft bis zur Löschung oder zum Widerruf",
      },
      {
        name: "Einwilligungspflichtige Werbeslots (requires_consent = 1)",
        storageType: "Isoliertes Iframe / Drittanbieter-Werbeskript",
        category: "Analyse & Werbung",
        purpose:
          "Optionale Krypto-Werbebanner von Drittnetzwerken. Werden technisch vollständig am Laden und Ausführen gehindert, solange keine ausdrückliche Einwilligung für Analyse & Werbung vorliegt.",
        duration: "Standardmäßig blockiert; bei Zustimmung gemäß Anbieter",
      },
    ],
    sections: [
      {
        id: "section-1",
        heading: "1. Was sind Cookies und lokaler Browser-Speicher (localStorage)?",
        paragraphs: [
          "Cookies sind kleine Textdateien, die ein Webserver in Ihrem Browser ablegt und bei Folgeanfragen an dieselbe Domain zurückerhält. Lokaler Speicher (window.localStorage) ermöglicht es einer Webanwendung, Schlüssel-Wert-Einstellungen lokal auf Ihrem Endgerät zu sichern, ohne sie automatisch in HTTP-Headern zu übertragen.",
        ],
      },
      {
        id: "section-2",
        heading: "2. Null Dark Patterns und standardmäßige Deaktivierung optionaler Kategorien",
        paragraphs: [
          "Payvify setzt konsequent auf Datenschutz durch Technikgestaltung (Privacy by Default). Bei Ihrem ersten Besuch sind sowohl „Funktional“ als auch „Analyse & Werbung“ standardmäßig deaktiviert (AUS). Unser Banner bietet drei visuell gleichwertige Schaltflächen — Alle akzeptieren, Nicht notwendige ablehnen und Einstellungen anpassen — ohne manipulative Farbgestaltung und ohne das Lesen rechtlicher Seiten zu blockieren.",
        ],
      },
      {
        id: "section-3",
        heading: "3. Echte technische Durchsetzung bei Werbeplätzen",
        paragraphs: [
          "Eigene Plattformhinweise ohne Tracking-Skripte werden sicher in bereinigten HTML-Containern ohne Cookies dargestellt. Sobald ein Administrator einen Werbeplatz als einwilligungspflichtig kennzeichnet (requires_consent = 1), verhindert die Consent-Engine von Payvify das Einbinden des Iframes oder Skripts im DOM vollständig, sofern in payvify_cookie_consent nicht analytics_ads: true gespeichert ist.",
        ],
      },
      {
        id: "section-4",
        heading: "4. So ändern oder widerrufen Sie Ihre Einwilligung jederzeit",
        paragraphs: [
          "Sie können Ihre Auswahl jederzeit mit einem Klick über die dauerhafte Schaltfläche „Cookie-Einstellungen“ in der globalen Fußzeile oder oben auf dieser Seite einsehen, anpassen oder widerrufen. Ein Widerruf aktualisiert sofort payvify_cookie_consent, entfernt payvify_ui_prefs und blendet einwilligungspflichtige Werbeplätze unmittelbar aus.",
          "Darüber hinaus können Sie Cookies jederzeit direkt in den Datenschutzeinstellungen Ihres Browsers (Chrome, Firefox, Safari, Brave oder Edge) löschen. Bitte beachten Sie, dass das Löschen von payvify_session Sie aus der Händler-Konsole abmeldet.",
        ],
      },
    ],
  },
};
