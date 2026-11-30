import type { LegalLocaleBundle } from "./types";

export const legalFr: LegalLocaleBundle = {
  ui: {
    effectiveDateLabel: "Date d'entrée en vigueur",
    policyVersionLabel: "Version de la politique",
    tocHeading: "Sommaire du document",
    printButtonLabel: "Imprimer / Enregistrer en PDF",
    openCookieSettingsButton: "Paramètres des cookies",
    homeBreadcrumb: "Accueil",
    nonCustodialBadge: "Gouvernance logicielle strictement non-custodiale",
    relatedPoliciesHeading: "Documents juridiques et de gouvernance associés",
    termsLinkLabel: "Conditions Générales d'Utilisation",
    privacyLinkLabel: "Politique de Confidentialité RGPD",
    cookiesLinkLabel: "Politique relative aux Cookies",
  },
  terms: {
    title: "Conditions Générales d'Utilisation et de Service",
    metaTitle: "Conditions Générales — Contrat de Routage Non-Custodial",
    metaDescription:
      "Conditions Générales complètes régissant le logiciel de paiement non-custodial Payvify.io, les contrats intelligents PayvifyRouter, l'API REST et les obligations des marchands.",
    effectiveDateValue: "24 novembre 2026",
    intro:
      "Les présentes Conditions Générales d'Utilisation (« Conditions ») constituent un contrat juridiquement contraignant entre vous (en qualité de créateur indépendant, freelance, développeur, marchand professionnel ou acheteur) et Payvify Non-Custodial Payment Systems (« Payvify », « nous » ou « notre »), régissant l'accès et l'utilisation de la plateforme logicielle payvify.io, de ses API REST, du plugin WooCommerce, des pages de paiement hébergées et des interfaces de contrats intelligents EVM open-source.",
    sections: [
      {
        id: "section-1",
        heading: "1. Acceptation des Conditions et Éligibilité",
        paragraphs: [
          "En créant un compte Payvify, en générant des factures de paiement, en appelant les endpoints de l'API Payvify ou en interagissant avec une interface de paiement hébergée ou le contrat intelligent PayvifyRouter, vous reconnaissez avoir lu, compris et accepté sans réserve les présentes Conditions, notre Politique de Confidentialité et notre Politique relative aux Cookies.",
          "Vous déclarez et garantissez être âgé d'au moins dix-huit (18) ans (ou avoir atteint la majorité légale dans votre juridiction), disposer de la pleine capacité juridique pour contracter et, lorsque vous agissez au nom d'une société ou organisation, détenir tous les pouvoirs nécessaires pour engager cette entité.",
        ],
      },
      {
        id: "section-2",
        heading: "2. Nature du Service — Interface Logicielle Strictement Non-Custodiale",
        paragraphs: [
          "Payvify agit exclusivement en tant qu'éditeur de logiciel d'orchestration technique non-custodial, indexeur de nœuds RPC de blockchains publiques, répartiteur de webhooks cryptographiques et interface de contrats intelligents. Payvify N'EST PAS une banque, un établissement de crédit, un établissement de paiement, un transmetteur de fonds, un prestataire dépositaire sur actifs numériques (PSAN conservateur), une plateforme d'échange, un courtier ni un agent séquestre (escrow).",
          "À aucun moment du cycle de vie d'une transaction Payvify ne génère, ne stocke, ne détient, ne mutualise, ne conserve, ne contrôle ni n'a la capacité technique de geler, saisir ou rediriger les fonds des marchands ou des acheteurs. Tous les transferts d'actifs numériques s'exécutent directement de pair à pair (peer-to-peer) sur des blockchains publiques EVM (Base, Polygon, Arbitrum One, BNB Smart Chain), Solana et Bitcoin entre le portefeuille auto-hébergé de l'acheteur et l'adresse de réception désignée par le marchand (directement ou via répartition atomique sur chaîne).",
        ],
      },
      {
        id: "section-3",
        heading: "3. Création de Compte, Clés API Cryptographiques (pvf_user_) et Responsabilité de Sécurité",
        paragraphs: [
          "L'authentification des marchands repose sur une architecture à triple identifiant exigeant votre nom d'utilisateur, votre mot de passe maître et une Clé d'Accès Personnelle de 256 bits générée cryptographiquement avec le préfixe pvf_user_. Les intégrations par boutique utilisent en complément des Clés API Boutique (pvf_live_) et des Secrets HMAC de Webhook (whsec_).",
          "Vous assumez la responsabilité unique et exclusive de la sauvegarde et de la protection de vos identifiants, de votre clé pvf_user_, des clés privées et phrases mnémoniques (seed phrases) de vos portefeuilles matériels ou logiciels, ainsi que de vos canaux d'authentification à deux facteurs (2FA). Payvify ne stockant jamais de mots de passe en clair ni de clés privées de portefeuille, la perte de votre phrase mnémonique entraîne la perte définitive d'accès aux fonds de ce portefeuille.",
        ],
        bullets: [
          "Vérifiez systématiquement la somme de contrôle EIP-55 de chaque adresse EVM de réception configurée sur Base, Polygon, Arbitrum One et BNB Smart Chain.",
          "Maintenez le verrouillage 2FA Wallet-Lock actif avant toute modification d'adresse de paiement.",
          "Effectuez immédiatement une rotation des Clés API Boutique et des Secrets Webhook dans le Tableau de Bord en cas de suspicion de compromission serveur.",
        ],
      },
      {
        id: "section-4",
        heading: "4. Frais de Routage du Protocole ({{fee_percent}}) et Frais de Gaz Blockchain",
        paragraphs: [
          "Payvify ne facture aucun abonnement mensuel ($0.00/mois) ni frais d'installation. Lorsqu'un paiement est réglé via le mode de répartition par contrat intelligent (router_split), le contrat PayvifyRouter.sol déduit de manière atomique les frais actifs de routage du protocole ({{fee_percent,dp2}} par défaut, plafonnés de manière immuable dans le bytecode Solidity à MAX_FEE_BPS = 500 soit 5.00% maximum) et transfère le montant net ({{net_percent,dp2}} au taux standard) directement vers le portefeuille du marchand au sein de la même transaction EVM.",
          "Les frais de routage exécutés sur la blockchain sont définitifs et non remboursables. Indépendamment des frais de protocole Payvify, toute transaction blockchain requiert le paiement de frais de gaz réseau dans le jeton natif de la chaîne (ETH sur Base/Arbitrum, POL sur Polygon ou BNB sur BNB Smart Chain) versés directement aux validateurs décentralisés par l'expéditeur de la transaction.",
        ],
      },
      {
        id: "section-5",
        heading: "5. Irréversibilité des Transactions Blockchain et Absence de Rétrofacturation",
        paragraphs: [
          "Les transactions confirmées sur les blockchains publiques EVM sont cryptographiquement immuables et irréversibles. Ni Payvify ni aucun validateur réseau ne peut annuler, inverser, rappeler ou initier une rétrofacturation (chargeback) sur un transfert confirmé de stablecoins.",
          "Tout litige commercial relatif à la livraison d'un produit, à la qualité d'une prestation, à un trop-perçu, à un paiement partiel, à un envoi sur un mauvais réseau ou à une demande de remboursement relève strictement et exclusivement de la relation entre l'acheteur et le marchand. Le marchand conserve seul le contrôle technique d'émettre un remboursement volontaire depuis son propre portefeuille.",
        ],
      },
      {
        id: "section-6",
        heading: "6. Obligations du Marchand, Conformité Fiscale et Activités Interdites",
        paragraphs: [
          "Les marchands sont seuls responsables du calcul, de la collecte, de la déclaration et du reversement de toutes les taxes applicables (TVA, taxes sur le chiffre d'affaires, impôt sur les sociétés ou sur le revenu), de leur comptabilité et de leurs obligations réglementaires locales.",
          "Vous vous engagez à ne pas utiliser le logiciel, les API ou les liens de paiement Payvify dans le cadre d'activités illicites, trompeuses ou soumises à sanctions internationales.",
        ],
        bullets: [
          "Violation des listes internationales de sanctions économiques (notamment OFAC, Sanctions consolidées de l'UE, ONU ou Trésor britannique).",
          "Vente de stupéfiants illicites, données volées, logiciels malveillants, rançongiciels, contrefaçons, contenus non consentis ou armes illégales.",
          "Schémas d'investissement frauduleux, hameçonnage (phishing), systèmes de Ponzi, blanchiment de capitaux ou financement du terrorisme.",
          "Tentatives d'usurpation de hachages de transaction, d'abus des nœuds RPC ou de contournement des protections anti-rejeu (anti-replay).",
        ],
      },
      {
        id: "section-7",
        heading: "7. Risques liés aux Contrats Intelligents, aux Nœuds RPC et aux Réseaux Blockchain",
        paragraphs: [
          "Vous reconnaissez et acceptez expressément les risques techniques inhérents aux protocoles cryptographiques et aux réseaux blockchain publics. Bien que PayvifyRouter.sol s'appuie sur les standards ReentrancyGuard et SafeERC20 d'OpenZeppelin et que Payvify opère un pool Multi-RPC à basculement automatique, Payvify ne contrôle ni les blockchains sous-jacentes ni les émetteurs de stablecoins.",
          "Payvify décline toute responsabilité en cas de pertes ou retards résultant de réorganisations de blocs, forks réseau, pannes de séquenceurs L2, hausses soudaines du gaz, indisponibilités de fournisseurs RPC tiers, gel d'adresses ou perte d'ancrage (depeg) de l'USDC ou de l'USDT, ou défaillances de portefeuilles Web3 tiers.",
        ],
      },
      {
        id: "section-8",
        heading: "8. Utilisation de l'API, Limites de Débit, Webhooks et Usage Loyal",
        paragraphs: [
          "L'accès aux API REST de Payvify (/api/v1/invoices, /api/verify-payment) est soumis à des limites automatiques de fréquence (rate limits) par adresse IP et clé API afin de préserver la stabilité du système. Toute extraction abusive, attaque par déni de service ou interrogation excessive peut entraîner un blocage HTTP 429 ou la suspension de la clé API.",
          "Les marchands automatisant la livraison de commandes doivent vérifier cryptographiquement l'en-tête HMAC-SHA256 X-Payvify-Signature et contrôler de façon idempotente l'état status === 'paid' avant toute exécution.",
        ],
      },
      {
        id: "section-9",
        heading: "9. Propriété Intellectuelle, Composants Open-Source et Espaces Publicitaires",
        paragraphs: [
          "La marque Payvify, l'interface utilisateur, la documentation, les guides de recherche éditoriaux et le logiciel d'orchestration demeurent la propriété intellectuelle exclusive de Payvify, sous réserve des licences open-source applicables aux contrats intelligents ou extensions distribués séparément.",
          "Certaines pages peuvent afficher des annonces internes ou des bannières sponsorisées tierces clairement identifiées. Payvify ne cautionne pas et n'assume aucune responsabilité quant aux produits ou services tiers présentés dans ces emplacements.",
        ],
      },
      {
        id: "section-10",
        heading: "10. Exclusion de Garanties (« EN L'ÉTAT ») et Limitation de Responsabilité",
        paragraphs: [
          "LE LOGICIEL, LES CONTRATS INTELLIGENTS, LES API ET LA DOCUMENTATION PAYVIFY SONT FOURNIS STRICTEMENT « EN L'ÉTAT » (AS IS) ET « SELON DISPONIBILITÉ » (AS AVAILABLE), SANS GARANTIE D'AUCUNE SORTE, EXPRESSE, IMPLICITE OU LÉGALE, Y COMPRIS TOUTE GARANTIE DE QUALITÉ MARCHANDE, D'ADÉQUATION À UN USAGE PARTICULIER OU DE DISPONIBILITÉ ININTERROMPUE.",
          "DANS LA LIMITE MAXIMALE AUTORISÉE PAR LA LOI APPLICABLE, PAYVIFY ET SES INGÉNIEURS NE SAURAIENT ÊTRE TENUS RESPONSABLES D'AUCUN DOMMAGE INDIRECT, ACCESSOIRE, CONSÉCUTIF OU PUNITIF, NI D'AUCUNE PERTE D'ACTIFS NUMÉRIQUES OU DE CHIFFRE D'AFFAIRES. EN TOUT ÉTAT DE CAUSE, LA RESPONSABILITÉ TOTALE CUMULÉE DE PAYVIFY N'EXCÉDERA PAS LE MONTANT TOTAL DES FRAIS DE PROTOCOLE EFFECTIVEMENT PERÇUS PAR PAYVIFY AUPRÈS DE VOTRE COMPTE AU COURS DES TROIS (3) MOIS PRÉCÉDANT LA RÉCLAMATION.",
        ],
      },
      {
        id: "section-11",
        heading: "11. Suspension de Compte, Résiliation et Exportation des Données",
        paragraphs: [
          "Vous pouvez cesser d'utiliser Payvify à tout moment et exporter votre grand livre historique de factures au format CSV directement depuis le Tableau de Bord. Payvify se réserve le droit de suspendre ou résilier l'accès au tableau de bord et à l'API (status = banned) en cas de violation de la Section 6 ou de menace pour la sécurité.",
          "Payvify étant strictement non-custodial, la suspension de l'accès logiciel ne confisque, ne bloque ni n'affecte jamais les fonds déjà réglés sur votre portefeuille EVM externe.",
        ],
      },
      {
        id: "section-12",
        heading: "12. Modification des Conditions et Contact Juridique",
        paragraphs: [
          "Nous pouvons mettre à jour les présentes Conditions afin de refléter les évolutions du protocole, l'ajout de nouveaux réseaux ou les exigences légales. Chaque révision incrémente le numéro de Version affiché en haut de cette page et met à jour la Date d'entrée en vigueur. La poursuite de l'utilisation vaut acceptation des Conditions révisées.",
          "Pour toute question juridique ou notification réglementaire, contactez legal@payvify.io.",
        ],
      },
    ],
  },
  privacy: {
    title: "Politique de Confidentialité et de Protection des Données (RGPD / ePrivacy)",
    metaTitle: "Politique de Confidentialité — Minimisation RGPD et Sécurité Cryptographique",
    metaDescription:
      "Politique de Confidentialité complète conforme au RGPD, à la directive ePrivacy et au CCPA : minimisation des données sans garde de fonds, chiffrement AES-256-GCM, transparence blockchain et droits des utilisateurs.",
    effectiveDateValue: "24 novembre 2026",
    intro:
      "Payvify Non-Custodial Payment Systems (« Payvify », « nous ») conçoit son infrastructure de paiement selon le principe de minimisation cryptographique des données. La présente Politique de Confidentialité détaille le traitement strictement limité des données techniques et de compte conformément au Règlement (UE) 2016/679 (« RGPD »), à la Directive 2002/58/CE (« Directive ePrivacy ») et aux législations internationales applicables (dont le CCPA/CPRA).",
    sections: [
      {
        id: "section-1",
        heading: "1. Identité du Responsable de Traitement et Périmètre",
        paragraphs: [
          "Payvify agit en qualité de Responsable de Traitement pour les comptes marchands, les préférences d'interface et les journaux de sécurité traités sur payvify.io. Lorsqu'un marchand émet des factures contenant des références de commande ou des métadonnées via notre API, le marchand agit comme Responsable de Traitement indépendant vis-à-vis de son client, et Payvify traite les enregistrements techniques de facturation uniquement pour vérifier le règlement sur la blockchain et livrer les webhooks signés.",
        ],
      },
      {
        id: "section-2",
        heading: "2. Principe de Minimisation des Données — Ce que Nous Collectons",
        paragraphs: [
          "Nous collectons strictement le minimum de champs techniques indispensables au routage non-custodial et à la sécurité des comptes :",
        ],
        bullets: [
          "Identifiants de Compte : Nom d'utilisateur choisi, hachage salé bcryptjs (coût 12) du mot de passe, hachage SHA-256 et texte chiffré AES-256-GCM de votre Clé d'Accès Personnelle, ainsi que l'adresse e-mail de récupération facultative chiffrée en AES-256-GCM.",
          "Configuration Marchand et Freelance : Adresses publiques de réception EVM (0x...), Solana (Base58) et Bitcoin (bc1... / 1... / 3...), biographie publique facultative, noms de boutiques, URL de rappel webhook, et Clés API / Secrets Webhook chiffrés en AES-256-GCM.",
          "Télémétrie de Facturation et Règlement : Identifiants de commande, montants en jetons, réseau blockchain choisi (EVM, Solana ou Bitcoin), adresse publique du portefeuille payeur, hachage public de transaction (tx_hash), nombre de confirmations de blocs et journaux HTTP de livraison webhook.",
          "Journaux de Sécurité et Anti-Abus : Adresse IP cliente, chaîne User-Agent tronquée, compteurs de limitation de débit et événements d'authentification requis pour bloquer les attaques par force brute et par rejeu.",
          "Statistiques de Visites : Comptage des pages vues sans cookies (page, site référent, pays, type d'appareil, famille de navigateur et balises de campagne), conservé pendant 400 jours ; aucune adresse IP ni chaîne User-Agent n'est stockée, et les visiteurs sont comptés au moyen d'un hachage dont la clé aléatoire change chaque jour puis est supprimée, de sorte que les visites ne peuvent pas être reliées d'un jour à l'autre.",
        ],
      },
      {
        id: "section-3",
        heading: "3. Ce que Nous ne Collectons JAMAIS",
        paragraphs: [
          "Par conception architecturale, Payvify ne demande, ne collecte, ne transmet et ne stocke jamais :",
        ],
        bullets: [
          "Les clés privées de portefeuille, phrases mnémoniques (seed phrases) ou mots de passe keystore.",
          "Les coordonnées bancaires fiduciaires, numéros de cartes bancaires (PAN/CVV) ou soldes dépositaires.",
          "Les pièces d'identité gouvernementales, selfies biométriques ou dossiers KYC intrusifs.",
          "Le profilage comportemental inter-sites sans consentement ou les pixels externes de génération de QR codes sur les pages de paiement.",
        ],
      },
      {
        id: "section-4",
        heading: "4. Avis de Transparence sur les Blockchains Publiques",
        paragraphs: [
          "AVIS IMPORTANT : Les paiements en cryptomonnaies s'exécutent directement sur des blockchains publiques décentralisées (Base, Polygon, Arbitrum One, BNB Smart Chain, Solana, Bitcoin et Base Sepolia). Les adresses de portefeuille, montants transférés, événements de contrats intelligents (PaymentRouted) et hachages de transaction inscrits sur une blockchain publique sont définitivement publics, répliqués sur des milliers de nœuds indépendants et cryptographiquement immuables.",
          "Payvify n'exploite ni ne contrôle les blockchains publiques et ne peut modifier, masquer ou effacer les écritures inscrites sur la chaîne au titre de l'Article 17 du RGPD (« Droit à l'effacement »). Les données hors chaîne stockées dans la base Payvify restent soumises à nos règles de conservation et de suppression ci-dessous.",
        ],
      },
      {
        id: "section-5",
        heading: "5. Bases Légales du Traitement selon le RGPD (Article 6)",
        paragraphs: [
          "Pour les utilisateurs situés dans l'Espace Économique Européen (EEE), au Royaume-Uni et en Suisse, nos traitements reposent sur les bases juridiques suivantes :",
        ],
        bullets: [
          "Exécution d'un Contrat — Art. 6(1)(b) RGPD : Traitement des identifiants, adresses publiques de réception, statuts de factures et envois de webhooks nécessaires à la fourniture du service non-custodial demandé.",
          "Intérêt Légitime — Art. 6(1)(f) RGPD : Traitement des compteurs anti-abus par IP, défis OTP, vérifications anti-rejeu et journaux d'audit assainis strictement nécessaires à la protection des comptes et à la prévention de la fraude.",
          "Consentement Explicite — Art. 6(1)(a) RGPD et Art. 5(3) ePrivacy : Enregistrement de préférences fonctionnelles facultatives ou chargement d'emplacements publicitaires tiers UNIQUEMENT après votre opt-in explicite dans le Centre de Préférences des Cookies.",
        ],
      },
      {
        id: "section-6",
        heading: "6. Sécurité des Données et Garanties Cryptographiques",
        paragraphs: [
          "Payvify met en œuvre une défense en profondeur : chiffrement authentifié AES-256-GCM (vecteurs d'initialisation aléatoires de 96 bits et balises d'intégrité de 128 bits) pour toutes les clés API, secrets webhook, e-mails facultatifs et URL RPC privées ; hachage bcrypt coût 12 ; cookies de session JWT signés avec attributs HttpOnly et SameSite=Lax ; verrouillage 2FA Wallet-Lock ; requêtes paramétrées PostgreSQL sous TLS ; et génération locale de QR codes (EIP-681, Solana Pay et BIP-21) sans appel à des serveurs d'images tiers.",
        ],
      },
      {
        id: "section-7",
        heading: "7. Durées de Conservation et Politique de Suppression",
        paragraphs: [
          "Les configurations de compte et de boutique sont conservées tant que votre compte demeure actif. Les factures expirées non payées et les codes OTP utilisés sont purgés périodiquement. Les journaux de sécurité et de limitation de débit ne sont conservés que pendant la durée nécessaire à la détection des abus (généralement 30 à 90 jours).",
          "Sur demande vérifiée de suppression de compte, Payvify efface définitivement votre profil, e-mail chiffré, clés API et secrets webhook de ses bases actives sous trente (30) jours, hors écritures comptables anonymisées requises par la loi.",
        ],
      },
      {
        id: "section-8",
        heading: "8. Infrastructures Tierces et Sous-Traitants Ultérieurs",
        paragraphs: [
          "Payvify limite au strict minimum le recours à des sous-traitants externes. Les données applicatives sont hébergées sur une base PostgreSQL sécurisée par TLS en transit et AES-256-GCM au repos. Pour vérifier la finalité des blocs, le serveur interroge des fournisseurs JSON-RPC et Esplora sur Base, Polygon, Arbitrum, BNB Chain, Solana et Bitcoin en transmettant uniquement des requêtes publiques de blocs et transactions, sans jamais envoyer d'identifiants ou d'e-mails marchands. Les messages soumis via /contact peuvent être acheminés via l'API HTTPS Resend, et si l'utilisateur active les notifications Telegram 2FA, les codes OTP sont transmis via l'API Telegram Bot.",
        ],
      },
      {
        id: "section-9",
        heading: "9. Vos Droits en Matière de Confidentialité (RGPD et CCPA)",
        paragraphs: [
          "Selon votre juridiction, vous disposez gratuitement des droits suivants :",
        ],
        bullets: [
          "Droit d'Accès et de Portabilité (Art. 15 et 20 RGPD) : Consulter vos données de compte et exporter votre registre de factures au format CSV lisible par machine à tout moment.",
          "Droit de Rectification et d'Effacement (Art. 16 et 17 RGPD) : Mettre à jour votre biographie, vos portefeuilles ou votre e-mail, ou demander l'effacement de vos données personnelles hors chaîne.",
          "Droit à la Limitation et d'Opposition (Art. 18 et 21 RGPD) : Vous opposer aux traitements fondés sur l'intérêt légitime.",
          "Droit de Retrait du Consentement à Tout Moment (Art. 7(3) RGPD) : Révoquer instantanément votre consentement aux cookies fonctionnels ou publicitaires via le bouton « Paramètres des cookies » situé dans le pied de page.",
          "Garantie de Non-Vente CCPA/CPRA : Payvify NE vend PAS d'informations personnelles et garantit l'absence de toute discrimination lors de l'exercice de vos droits.",
          "Droit d'Introduire une Réclamation : Les résidents de l'EEE et du Royaume-Uni peuvent saisir leur autorité nationale de protection des données (telle que la CNIL).",
        ],
      },
      {
        id: "section-10",
        heading: "10. Transferts Internationaux, Protection des Mineurs, Mises à Jour et Contact",
        paragraphs: [
          "Lorsque l'infrastructure technique implique des flux transfrontaliers hors de l'EEE, nous appliquons les Clauses Contractuelles Types (CCT) de la Commission européenne assorties d'un chiffrement TLS 1.3 en transit et AES-256-GCM au repos. Les services Payvify ne s'adressent pas aux personnes de moins de 18 ans.",
          "Toute mise à jour substantielle incrémente le numéro de Version indiqué en haut de cette page. Pour exercer vos droits ou contacter notre Délégué à la Protection des Données, écrivez à privacy@payvify.io.",
        ],
      },
    ],
  },
  cookies: {
    title: "Politique relative aux Cookies et au Stockage Local",
    metaTitle: "Politique relative aux Cookies — Inventaire ePrivacy et RGPD",
    metaDescription:
      "Inventaire exhaustif de chaque cookie interne et clé localStorage utilisés par Payvify.io : payvify_session, NEXT_LOCALE, payvify_cookie_consent et emplacements publicitaires soumis au consentement.",
    effectiveDateValue: "24 novembre 2026",
    intro:
      "La présente Politique relative aux Cookies et au Stockage Local explique quels cookies et quelles clés de stockage navigateur sont utilisés par Payvify.io, leur finalité technique exacte et la manière dont vous conservez un contrôle granulaire total conformément à la Directive européenne 2002/58/CE (ePrivacy) et au RGPD.",
    inventoryHeading: "Inventaire Complet des Cookies et du Stockage Navigateur",
    inventoryColumns: {
      name: "Cookie / Clé de stockage",
      storageType: "Type",
      category: "Catégorie de Consentement",
      purpose: "Finalité Technique Exacte",
      duration: "Durée de Conservation",
    },
    inventoryRows: [
      {
        name: "payvify_session",
        storageType: "Cookie HTTP (HttpOnly, SameSite=Lax)",
        category: "Strictement nécessaires",
        purpose:
          "Stocke le jeton de session JWT signé cryptographiquement (HS256) authentifiant les marchands et administrateurs connectés. Inaccessible au JavaScript client.",
        duration: "7 jours (ou suppression immédiate à la déconnexion)",
      },
      {
        name: "NEXT_LOCALE",
        storageType: "Cookie HTTP (SameSite=Lax)",
        category: "Strictement nécessaires",
        purpose:
          "Mémorise la langue d'interface et des documents juridiques explicitement choisie par l'utilisateur (en, ru, es, fr, de).",
        duration: "365 jours",
      },
      {
        name: "payvify_cookie_consent",
        storageType: "Cookie HTTP (SameSite=Lax) et localStorage",
        category: "Strictement nécessaires",
        purpose:
          "Enregistre votre choix structuré de consentement RGPD (necessary, functional, analytics_ads, version de politique et horodatage ISO) afin de maintenir le blocage des catégories refusées.",
        duration: "180 jours (ou jusqu'à changement de version de politique)",
      },
      {
        name: "PAYVIFY_REF",
        storageType: "Cookie HTTP (SameSite=Lax, Interne)",
        category: "Strictement nécessaires / Attribution partenaire",
        purpose:
          "Mémorise le code de parrainage partenaire (PVF...) uniquement lorsque vous arrivez via un lien affilié explicite ?ref= afin d'attribuer l'inscription marchande sans suivi inter-sites.",
        duration: "30 jours",
      },
      {
        name: "payvify_ui_prefs",
        storageType: "localStorage du navigateur",
        category: "Fonctionnels",
        purpose:
          "Mémorise des préférences d'affichage non essentielles, comme le repli de la liste de démarrage rapide du tableau de bord. Écrit uniquement si les cookies Fonctionnels sont acceptés.",
        duration: "Persistant jusqu'à suppression ou retrait du consentement",
      },
      {
        name: "Emplacements Publicitaires sous Consentement (requires_consent = 1)",
        storageType: "Iframe isolée / Script publicitaire tiers",
        category: "Mesure d'audience et publicité",
        purpose:
          "Bannières publicitaires crypto tierces facultatives. Strictement bloquées contre tout affichage ou requête réseau tant que le consentement « Mesure d'audience et publicité » n'est pas accordé.",
        duration: "Bloqué par défaut ; selon la régie en cas d'acceptation",
      },
    ],
    sections: [
      {
        id: "section-1",
        heading: "1. Que sont les Cookies et le Stockage Local du Navigateur ?",
        paragraphs: [
          "Les cookies sont de petits fichiers texte déposés par un serveur web dans votre navigateur et renvoyés lors des requêtes ultérieures vers la même origine. Le Stockage Local (window.localStorage) permet à une application d'enregistrer localement sur votre appareil des préférences clé-valeur sans les transmettre dans les en-têtes HTTP.",
        ],
      },
      {
        id: "section-2",
        heading: "2. Zéro Design Trompeur (Dark Patterns) et Désactivation par Défaut",
        paragraphs: [
          "Payvify applique une confidentialité stricte dès la conception. Lors de votre première visite, les catégories « Fonctionnels » et « Mesure d'audience et publicité » sont désactivées (OFF) par défaut. Notre bandeau présente trois boutons de poids visuel strictement identique — Tout accepter, Refuser le non-essentiel et Personnaliser — sans couleurs trompeuses ni mur bloquant la lecture des pages juridiques.",
        ],
      },
      {
        id: "section-3",
        heading: "3. Blocage Technique Effectif sur les Emplacements Sponsorisés",
        paragraphs: [
          "Les annonces internes sans traceur s'affichent dans des conteneurs HTML assainis sans déposer de cookie. Lorsqu'un administrateur marque un emplacement publicitaire comme soumis au consentement (requires_consent = 1), le contrôleur client de Payvify empêche tout montage de l'iframe ou du script dans le DOM tant que payvify_cookie_consent ne contient pas analytics_ads: true.",
        ],
      },
      {
        id: "section-4",
        heading: "4. Comment Modifier ou Retirer Votre Consentement à Tout Moment",
        paragraphs: [
          "Vous pouvez consulter, modifier ou retirer votre consentement en un clic à tout moment via le bouton permanent « Paramètres des cookies » dans le pied de page global ou en haut de cette page. Le retrait met immédiatement à jour payvify_cookie_consent, supprime payvify_ui_prefs et démonte tout emplacement publicitaire soumis au consentement.",
          "Vous pouvez également supprimer les cookies depuis les paramètres de confidentialité de votre navigateur (Chrome, Firefox, Safari, Brave ou Edge). Notez que la suppression de payvify_session vous déconnectera de la Console Marchand.",
        ],
      },
    ],
  },
};
