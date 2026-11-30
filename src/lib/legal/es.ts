import type { LegalLocaleBundle } from "./types";

export const legalEs: LegalLocaleBundle = {
  ui: {
    effectiveDateLabel: "Fecha de entrada en vigor",
    policyVersionLabel: "Versión de la política",
    tocHeading: "Índice de contenidos",
    printButtonLabel: "Imprimir / Guardar PDF",
    openCookieSettingsButton: "Configuración de cookies",
    homeBreadcrumb: "Inicio",
    nonCustodialBadge: "Gobernanza de software estrictamente no custodial",
    relatedPoliciesHeading: "Documentos legales y de gobernanza relacionados",
    termsLinkLabel: "Términos y Condiciones",
    privacyLinkLabel: "Política de Privacidad RGPD",
    cookiesLinkLabel: "Política de Cookies",
  },
  terms: {
    title: "Términos y Condiciones del Servicio",
    metaTitle: "Términos y Condiciones — Acuerdo de Enrutamiento No Custodial",
    metaDescription:
      "Términos y Condiciones completos que regulan el software de pagos no custodial Payvify.io, los contratos inteligentes PayvifyRouter, la API REST y las obligaciones del comerciante.",
    effectiveDateValue: "24 de noviembre de 2026",
    intro:
      "Los presentes Términos y Condiciones («Términos») constituyen un acuerdo legalmente vinculante entre usted (ya sea como creador independiente, freelancer, desarrollador, comerciante corporativo o comprador) y Payvify Non-Custodial Payment Systems («Payvify», «nosotros» o «nuestro»), que regula el acceso y uso de la plataforma de software payvify.io, sus APIs REST, el plugin para WooCommerce, los enlaces de pago alojados y las interfaces de contratos inteligentes EVM de código abierto.",
    sections: [
      {
        id: "section-1",
        heading: "1. Aceptación de los Términos y Elegibilidad",
        paragraphs: [
          "Al registrar una cuenta en Payvify, generar facturas de pago, invocar endpoints de la API de Payvify o interactuar con cualquier interfaz de pago alojada o contrato inteligente PayvifyRouter, usted reconoce haber leído, comprendido y aceptado quedar vinculado por estos Términos, nuestra Política de Privacidad y nuestra Política de Cookies.",
          "Usted declara y garantiza que tiene al menos dieciocho (18) años de edad (o la mayoría de edad legal en su jurisdicción), plena capacidad jurídica para celebrar contratos vinculantes y, cuando actúe en nombre de una empresa u organización, plena autoridad corporativa para obligar a dicha entidad.",
        ],
      },
      {
        id: "section-2",
        heading: "2. Naturaleza del Servicio — Interfaz de Software Estrictamente No Custodial",
        paragraphs: [
          "Payvify es estrictamente un proveedor de software de orquestación técnica no custodial, indexador de nodos RPC de blockchains públicas, despachador de webhooks criptográficos e interfaz de contratos inteligentes. Payvify NO es un banco, entidad de crédito, entidad de pago, transmisor de dinero, custodio de activos virtuales (VASP), casa de cambio, bróker ni agente de depósito en garantía (escrow).",
          "En ningún momento del ciclo de vida de una transacción Payvify genera, almacena, posee, agrupa, custodia, controla ni tiene capacidad técnica para congelar, confiscar o redirigir fondos de comerciantes o compradores. Todas las transferencias de criptoactivos se ejecutan directamente entre pares (peer-to-peer) en blockchains públicas EVM (Base, Polygon, Arbitrum One, BNB Smart Chain), Solana y Bitcoin entre la billetera autocustodiada del comprador y la dirección de cobro designada por el comerciante (ya sea directamente o mediante liquidación atómica en cadena).",
        ],
      },
      {
        id: "section-3",
        heading: "3. Registro de Cuenta, Claves API Criptográficas (pvf_user_) y Responsabilidad de Seguridad",
        paragraphs: [
          "La autenticación de comerciantes emplea una arquitectura de triple credencial que requiere su nombre de usuario, contraseña maestra y una Clave de Acceso Personal de 256 bits generada criptográficamente con el prefijo pvf_user_. Las integraciones por tienda utilizan además Claves API de Tienda (pvf_live_) y Secretos HMAC de Webhook (whsec_).",
          "Usted asume la responsabilidad única y exclusiva de respaldar y proteger sus credenciales, su clave pvf_user_, las claves privadas y frases semilla (seed phrases) de sus billeteras físicas o de software, y sus canales de autenticación de dos factores (2FA). Dado que Payvify jamás almacena contraseñas en texto plano ni claves privadas de billeteras, la pérdida de su frase semilla impedirá permanentemente el acceso a los fondos de dicha billetera.",
        ],
        bullets: [
          "Verifique siempre la suma de comprobación EIP-55 de cada dirección EVM de cobro configurada en Base, Polygon, Arbitrum One y BNB Smart Chain.",
          "Mantenga activa la protección 2FA Wallet-Lock antes de modificar cualquier dirección de pago.",
          "Rote de inmediato las Claves API de Tienda y los Secretos de Webhook desde el Panel de Comerciante si sospecha cualquier compromiso en su servidor.",
        ],
      },
      {
        id: "section-4",
        heading: "4. Comisión de Enrutamiento del Protocolo ({{fee_percent}}) frente a Comisiones de Gas de Red",
        paragraphs: [
          "Payvify cobra $0.00 en cuotas mensuales o de alta. Cuando un pago se liquida mediante el modo de división por contrato inteligente (router_split), el contrato PayvifyRouter.sol deduce atómicamente la comisión activa del protocolo ({{fee_percent,dp2}} por defecto, con un límite máximo inmutable compilado en Solidity de MAX_FEE_BPS = 500 o 5.00%) y transfiere el importe neto ({{net_percent,dp2}} con la tarifa predeterminada) directamente a la billetera del comerciante dentro de la misma transacción EVM.",
          "Las comisiones de enrutamiento liquidadas en cadena son definitivas y no reembolsables. De forma independiente a la comisión de Payvify, toda transacción en blockchain requiere comisiones de gas pagadas en el token nativo de la red (ETH en Base/Arbitrum, POL en Polygon o BNB en BNB Smart Chain) directamente a los validadores descentralizados por quien envía la transacción.",
        ],
      },
      {
        id: "section-5",
        heading: "5. Irreversibilidad de las Transacciones en Blockchain y Ausencia de Contracargos",
        paragraphs: [
          "Las transacciones confirmadas en blockchains públicas EVM son criptográficamente inmutables e irreversibles. Ni Payvify ni ningún validador de red puede revertir, cancelar, anular o ejecutar un contracargo (chargeback) sobre una transferencia confirmada de stablecoins.",
          "Cualquier disputa comercial relativa a la entrega de productos, calidad del servicio, pagos en exceso, pagos insuficientes, envíos en redes incorrectas o solicitudes de reembolso existe única y exclusivamente entre el comprador y el comerciante. El comerciante conserva el control exclusivo para emitir reembolsos voluntarios desde su propia billetera a la dirección del comprador.",
        ],
      },
      {
        id: "section-6",
        heading: "6. Obligaciones del Comerciante, Cumplimiento Fiscal y Actividades Prohibidas",
        paragraphs: [
          "Los comerciantes son los únicos responsables de determinar, recaudar, declarar e ingresar todos los impuestos aplicables (IVA, impuestos sobre ventas, impuesto sobre la renta), registros contables y obligaciones regulatorias derivadas de su actividad comercial.",
          "Usted se compromete a no utilizar el software, las APIs ni los enlaces de pago de Payvify en relación con actividades ilícitas, engañosas o sujetas a sanciones.",
        ],
        bullets: [
          "Infracción de listas internacionales de sanciones económicas (incluidas OFAC, Sanciones Consolidadas de la UE, ONU o HM Treasury del Reino Unido).",
          "Venta de estupefacientes ilegales, datos robados, malware, ransomware, mercancía falsificada, contenido no consentido o armas ilegales.",
          "Esquemas de inversión fraudulentos, phishing, estructuras piramidales, blanqueo de capitales o financiación del terrorismo.",
          "Intentos de falsificar hashes de transacción, abusar de nodos RPC o eludir las protecciones contra ataques de repetición (anti-replay).",
        ],
      },
      {
        id: "section-7",
        heading: "7. Riesgos de Contratos Inteligentes, Nodos RPC y Redes Blockchain",
        paragraphs: [
          "Usted reconoce y asume expresamente los riesgos técnicos inherentes a los protocolos criptográficos y a las redes blockchain públicas. Aunque PayvifyRouter.sol emplea los estándares ReentrancyGuard y SafeERC20 de OpenZeppelin y Payvify opera un grupo Multi-RPC con conmutación por error, Payvify no controla las redes subyacentes ni a los emisores de stablecoins.",
          "Payvify no será responsable de pérdidas o retrasos causados por reorganizaciones de bloques, bifurcaciones (forks), caídas de secuenciadores L2, picos de gas, interrupciones de proveedores RPC externos, congelación de direcciones o pérdida de paridad (depeg) de USDC o USDT, ni fallos en billeteras Web3 de terceros.",
        ],
      },
      {
        id: "section-8",
        heading: "8. Uso de la API, Límites de Tasa, Webhooks y Uso Razonable",
        paragraphs: [
          "El acceso a las APIs REST de Payvify (/api/v1/invoices, /api/verify-payment) está sujeto a límites automatizados de tasa (rate limits) por IP y clave API para proteger la estabilidad de la infraestructura. El rastreo abusivo, ataques de denegación de servicio o sondeos excesivos pueden dar lugar a respuestas HTTP 429 o a la suspensión de la clave API.",
          "Los comerciantes que integren cumplimiento automatizado deben verificar criptográficamente la cabecera HMAC-SHA256 X-Payvify-Signature y confirmar de manera idempotente que status === 'paid' antes de entregar bienes o servicios.",
        ],
      },
      {
        id: "section-9",
        heading: "9. Propiedad Intelectual, Componentes de Código Abierto y Espacios Publicitarios",
        paragraphs: [
          "La marca Payvify, el diseño de interfaz, la documentación, las guías técnicas editoriales y el software de orquestación siguen siendo propiedad intelectual de Payvify, sin perjuicio de las licencias de código abierto aplicables a contratos inteligentes o plugins independientes.",
          "Algunas páginas de Payvify pueden mostrar anuncios propios o banners patrocinados de terceros claramente identificados. Payvify no respalda ni asume responsabilidad por productos o servicios de terceros promocionados en dichos espacios.",
        ],
      },
      {
        id: "section-10",
        heading: "10. Exclusión de Garantías («TAL CUAL» / «SEGÚN DISPONIBILIDAD») y Limitación de Responsabilidad",
        paragraphs: [
          "EL SOFTWARE, LOS CONTRATOS INTELIGENTES, LAS APIS Y LA DOCUMENTACIÓN DE PAYVIFY SE PROPORCIONAN ESTRICTAMENTE «TAL CUAL» (AS IS) Y «SEGÚN DISPONIBILIDAD» (AS AVAILABLE), SIN GARANTÍAS DE NINGÚN TIPO, EXPRESAS, IMPLÍCITAS O LEGALES, INCLUIDAS LAS GARANTÍAS DE COMERCIABILIDAD, IDONEIDAD PARA UN FIN PARTICULAR O DISPONIBILIDAD ININTERRUMPIDA.",
          "EN LA MÁXIMA MEDIDA PERMITIDA POR LA LEY APLICABLE, PAYVIFY Y SUS INGENIEROS NO SERÁN RESPONSABLES POR DAÑOS INDIRECTOS, INCIDENTALES, CONSECUENTES, ESPECIALES O PUNITIVOS, PÉRDIDA DE ACTIVOS DIGITALES O LUCRO CESANTE. EN CUALQUIER CASO, LA RESPONSABILIDAD TOTAL ACUMULADA DE PAYVIFY NO SUPERARÁ EL IMPORTE TOTAL DE LAS COMISIONES DE PROTOCOLO EFECTIVAMENTE PERCIBIDAS POR PAYVIFY DE SU CUENTA DURANTE LOS TRES (3) MESES ANTERIORES A LA RECLAMACIÓN.",
        ],
      },
      {
        id: "section-11",
        heading: "11. Suspensión de Cuenta, Terminación y Exportación de Datos",
        paragraphs: [
          "Usted puede dejar de usar Payvify en cualquier momento y exportar su libro contable histórico de facturas en formato CSV directamente desde el Panel de Comerciante. Payvify se reserva el derecho de suspender o cancelar el acceso al panel y a la API (status = banned) a las cuentas que infrinjan la Sección 6 o comprometan la seguridad.",
          "Dado que Payvify es estrictamente no custodial, la suspensión del acceso al software jamás confisca, bloquea ni afecta a los fondos ya liquidados en su billetera EVM externa.",
        ],
      },
      {
        id: "section-12",
        heading: "12. Modificaciones de los Términos e Información de Contacto",
        paragraphs: [
          "Podemos actualizar estos Términos periódicamente para reflejar mejoras del protocolo, nuevas redes soportadas o requisitos normativos. Cada actualización incrementa el número de Versión de la Política mostrado en la parte superior y actualiza la Fecha de Entrada en Vigor. El uso continuado de Payvify implica la aceptación de los Términos revisados.",
          "Para consultas legales o notificaciones de cumplimiento, escriba a legal@payvify.io.",
        ],
      },
    ],
  },
  privacy: {
    title: "Política de Privacidad y Protección de Datos (RGPD / ePrivacy)",
    metaTitle: "Política de Privacidad — Minimización de Datos RGPD y Seguridad Criptográfica",
    metaDescription:
      "Política de Privacidad completa conforme al RGPD, Directiva ePrivacy y CCPA: minimización de datos sin custodia, cifrado AES-256-GCM, aviso sobre blockchain pública y derechos del usuario.",
    effectiveDateValue: "24 de noviembre de 2026",
    intro:
      "Payvify Non-Custodial Payment Systems («Payvify», «nosotros») diseña su infraestructura de pagos bajo el principio de minimización criptográfica de datos. Esta Política de Privacidad explica cómo tratamos datos técnicos y de cuenta estrictamente limitados conforme al Reglamento (UE) 2016/679 (Reglamento General de Protección de Datos — «RGPD»), la Directiva 2002/58/CE («Directiva ePrivacy») y leyes globales aplicables como CCPA/CPRA.",
    sections: [
      {
        id: "section-1",
        heading: "1. Identidad del Responsable del Tratamiento y Alcance",
        paragraphs: [
          "Payvify actúa como Responsable del Tratamiento respecto de los registros de cuentas de comerciantes, preferencias del panel y registros de seguridad procesados en payvify.io. Cuando los comerciantes generan facturas con referencias de pedido o metadatos a través de nuestra API, el comerciante actúa como Responsable del Tratamiento independiente frente a su comprador, y Payvify procesa los datos técnicos de la factura únicamente para verificar la liquidación en cadena y entregar webhooks firmados.",
        ],
      },
      {
        id: "section-2",
        heading: "2. Principio de Minimización de Datos — Qué Recopilamos",
        paragraphs: [
          "Recopilamos estrictamente los campos técnicos mínimos indispensables para enrutar facturas no custodiales y proteger las cuentas de comerciantes:",
        ],
        bullets: [
          "Credenciales de Cuenta: Nombre de usuario elegido, hash de contraseña con sal bcryptjs (coste 12), hash SHA-256 y texto cifrado AES-256-GCM de su Clave de Acceso Personal, y correo electrónico opcional de recuperación cifrado con AES-256-GCM.",
          "Configuración de Comerciante y Freelancer: Direcciones públicas de cobro EVM (0x...), Solana (Base58) y Bitcoin (bc1... / 1... / 3...), biografía pública opcional, nombres de tiendas, URLs de retorno de webhooks, y Claves API y Secretos de Webhook cifrados mediante AES-256-GCM.",
          "Telemetría de Facturas y Liquidación: Identificadores de pedido, importes en tokens, red blockchain seleccionada (EVM, Solana o Bitcoin), dirección pública de la billetera pagadora, hash público de transacción (tx_hash), confirmaciones de bloque y registros HTTP de entrega de webhooks.",
          "Registros de Seguridad y Antiabuso: Dirección IP del cliente, cadena User-Agent truncada, contadores de límite de tasa y eventos de seguridad de autenticación necesarios para bloquear ataques de fuerza bruta y repetición.",
          "Estadísticas de Visitas: Recuento de páginas vistas sin cookies (página, sitio de referencia, país, tipo de dispositivo, familia de navegador y etiquetas de campaña), conservado durante 400 días; no se almacenan direcciones IP ni cadenas User-Agent, y los visitantes se cuentan mediante un hash cuya clave aleatoria cambia cada día y después se elimina, de modo que las visitas no pueden vincularse entre días distintos.",
        ],
      },
      {
        id: "section-3",
        heading: "3. Datos que NUNCA Recopilamos",
        paragraphs: [
          "Por diseño arquitectónico, Payvify jamás solicita, recopila, transmite ni almacena:",
        ],
        bullets: [
          "Claves privadas de billeteras, frases semilla mnemotécnicas (seed phrases) ni contraseñas de archivos keystore.",
          "Números de cuentas bancarias fiduciarias, números de tarjetas de pago (PAN/CVV) ni saldos custodiales.",
          "Documentos gubernamentales de identidad, selfies biométricos ni expedientes invasivos de KYC.",
          "Perfiles conductuales entre sitios sin consentimiento ni píxeles externos de generación de códigos QR en páginas de pago.",
        ],
      },
      {
        id: "section-4",
        heading: "4. Aviso de Transparencia sobre Blockchains Públicas",
        paragraphs: [
          "AVISO IMPORTANTE: Los pagos en criptomonedas se ejecutan directamente en blockchains públicas descentralizadas (Base, Polygon, Arbitrum One, BNB Smart Chain, Solana, Bitcoin y Base Sepolia). Las direcciones de billetera, los importes transferidos, los eventos de contratos inteligentes (PaymentRouted) y los hashes de transacción difundidos en blockchains públicas son permanentemente públicos, se replican en miles de nodos independientes y son criptográficamente inmutables.",
          "Payvify no opera ni controla las blockchains públicas y no puede modificar, ocultar ni suprimir datos registrados en cadena conforme al Artículo 17 del RGPD («Derecho de supresión»). Los registros fuera de cadena almacenados en la base de datos de Payvify sí están sujetos a nuestras políticas de retención y eliminación.",
        ],
      },
      {
        id: "section-5",
        heading: "5. Bases Jurídicas del Tratamiento según el RGPD (Artículo 6)",
        paragraphs: [
          "Para usuarios del Espacio Económico Europeo (EEE), Reino Unido y Suiza, nos basamos en las siguientes bases jurídicas estrictas:",
        ],
        bullets: [
          "Ejecución de un Contrato — Art. 6(1)(b) RGPD: Tratamiento de credenciales, direcciones públicas de cobro, estados de facturas y envío de webhooks necesarios para prestar el servicio no custodial solicitado.",
          "Interés Legítimo — Art. 6(1)(f) RGPD: Tratamiento de límites de tasa por IP, desafíos OTP, controles anti-replay y registros de auditoría saneados estrictamente necesarios para prevenir el fraude y proteger las cuentas.",
          "Consentimiento Explícito — Art. 6(1)(a) RGPD y Art. 5(3) ePrivacy: Almacenamiento de preferencias funcionales opcionales o carga de espacios publicitarios de terceros ÚNICAMENTE tras su aceptación expresa en el Centro de Preferencias de Cookies.",
        ],
      },
      {
        id: "section-6",
        heading: "6. Seguridad de los Datos y Salvaguardias Criptográficas",
        paragraphs: [
          "Payvify aplica medidas técnicas y organizativas de defensa en profundidad: cifrado autenticado AES-256-GCM (IV aleatorios de 96 bits y etiquetas de integridad de 128 bits) para todas las claves API, secretos de webhook, correos opcionales y URLs RPC personalizadas; hash de contraseñas bcrypt coste 12; cookies de sesión JWT firmadas con HttpOnly y SameSite=Lax; bloqueo 2FA Wallet-Lock; consultas parametrizadas PostgreSQL sobre TLS; y generación local de códigos QR (EIP-681, Solana Pay y BIP-21) sin servidores externos.",
        ],
      },
      {
        id: "section-7",
        heading: "7. Plazos de Conservación y Política de Supresión",
        paragraphs: [
          "Las configuraciones de cuenta y tienda se conservan mientras su cuenta permanezca activa. Las facturas vencidas no pagadas y los códigos OTP consumidos se depuran periódicamente. Los registros de seguridad y límites de tasa se conservan únicamente durante el tiempo necesario para investigar abusos (habitualmente entre 30 y 90 días).",
          "Tras una solicitud verificada de eliminación de cuenta, Payvify suprime de forma permanente su perfil, correo cifrado, claves API y secretos de webhook de las bases activas en un plazo máximo de treinta (30) días, salvo registros contables anonimizados exigidos por ley.",
        ],
      },
      {
        id: "section-8",
        heading: "8. Infraestructura de Terceros y Subencargados",
        paragraphs: [
          "Payvify reduce al mínimo los subencargados externos. Los registros de la aplicación se almacenan en infraestructura gestionada PostgreSQL protegida con TLS en tránsito y cifrado AES-256-GCM en reposo. Para verificar bloques, el servidor consulta proveedores JSON-RPC y Esplora en Base, Polygon, Arbitrum, BNB Chain, Solana y Bitcoin enviando únicamente consultas públicas de bloques y transacciones, sin transmitir jamás credenciales ni correos de comerciantes. Las consultas enviadas en /contact pueden despacharse mediante Resend HTTPS API, y si el usuario activa notificaciones 2FA por Telegram, los códigos OTP se envían mediante Telegram Bot API.",
        ],
      },
      {
        id: "section-9",
        heading: "9. Sus Derechos de Privacidad bajo el RGPD y la CCPA",
        paragraphs: [
          "Según su jurisdicción, usted dispone gratuitamente de los siguientes derechos exigibles:",
        ],
        bullets: [
          "Derecho de Acceso y Portabilidad (Art. 15 y 20 RGPD): Consultar los datos de su cuenta y exportar el historial de facturas en formato CSV legible por máquina en cualquier momento.",
          "Derecho de Rectificación y Supresión (Art. 16 y 17 RGPD): Actualizar su biografía, billeteras o correo, o solicitar el borrado de datos personales fuera de cadena.",
          "Derecho a la Limitación y Oposición (Art. 18 y 21 RGPD): Oponerse al tratamiento basado en intereses legítimos.",
          "Derecho a Retirar el Consentimiento en Cualquier Momento (Art. 7(3) RGPD): Revocar al instante el consentimiento de cookies funcionales o publicitarias mediante el botón «Configuración de cookies» del pie de página.",
          "Garantía de No Venta CCPA/CPRA: Payvify NO vende información personal a cambio de contraprestación económica ni aplica trato discriminatorio por ejercer derechos de privacidad.",
          "Derecho a Presentar una Reclamación: Los residentes del EEE/Reino Unido pueden reclamar ante su Autoridad Nacional de Protección de Datos.",
        ],
      },
      {
        id: "section-10",
        heading: "10. Transferencias Internacionales, Menores de Edad, Cambios y Contacto",
        paragraphs: [
          "Cuando la infraestructura técnica implique transmisiones fuera del EEE, aplicamos las Cláusulas Contractuales Tipo (SCC) de la Comisión Europea junto con cifrado TLS 1.3 en tránsito y AES-256-GCM en reposo. Los servicios de Payvify no están dirigidos a menores de 18 años.",
          "Cualquier modificación sustancial de esta Política incrementará el número de Versión mostrado arriba. Para ejercer sus derechos o contactar con nuestro Delegado de Protección de Datos, escriba a privacy@payvify.io.",
        ],
      },
    ],
  },
  cookies: {
    title: "Política de Cookies y Almacenamiento Local",
    metaTitle: "Política de Cookies — Inventario de Almacenamiento ePrivacy y RGPD",
    metaDescription:
      "Inventario transparente de cada cookie propia y clave localStorage utilizada por Payvify.io: payvify_session, NEXT_LOCALE, payvify_cookie_consent y espacios publicitarios sujetos a consentimiento.",
    effectiveDateValue: "24 de noviembre de 2026",
    intro:
      "Esta Política de Cookies y Almacenamiento Local explica qué cookies y claves de almacenamiento del navegador utiliza Payvify.io, la finalidad técnica exacta de cada una y cómo usted conserva el control granular sobre cualquier almacenamiento no esencial conforme a la Directiva 2002/58/CE (ePrivacy) y al RGPD.",
    inventoryHeading: "Inventario Completo de Cookies y Almacenamiento del Navegador",
    inventoryColumns: {
      name: "Cookie / Clave",
      storageType: "Tipo",
      category: "Categoría de Consentimiento",
      purpose: "Finalidad Técnica Exacta",
      duration: "Duración / Caducidad",
    },
    inventoryRows: [
      {
        name: "payvify_session",
        storageType: "Cookie HTTP (HttpOnly, SameSite=Lax)",
        category: "Estrictamente necesarias",
        purpose:
          "Almacena el token JWT firmado criptográficamente (HS256) que autentica a comerciantes y administradores conectados. Inaccesible desde JavaScript del cliente.",
        duration: "7 días (o eliminación inmediata al cerrar sesión)",
      },
      {
        name: "NEXT_LOCALE",
        storageType: "Cookie HTTP (SameSite=Lax)",
        category: "Estrictamente necesarias",
        purpose:
          "Recuerda el idioma de la interfaz y de los documentos legales seleccionado explícitamente por el usuario (en, ru, es, fr, de).",
        duration: "365 días",
      },
      {
        name: "payvify_cookie_consent",
        storageType: "Cookie HTTP (SameSite=Lax) y localStorage",
        category: "Estrictamente necesarias",
        purpose:
          "Guarda su estado estructurado de consentimiento RGPD (necessary, functional, analytics_ads, versión y marca temporal ISO) para mantener bloqueadas las categorías rechazadas.",
        duration: "180 días (o hasta cambio de versión de la política)",
      },
      {
        name: "PAYVIFY_REF",
        storageType: "Cookie HTTP (SameSite=Lax, Propia)",
        category: "Estrictamente necesarias / Atribución de socios",
        purpose:
          "Almacena el código alfanumérico de socio afiliado (PVF...) únicamente cuando visita un enlace explícito con ?ref= para atribuir el registro del comerciante sin rastreo entre sitios.",
        duration: "30 días",
      },
      {
        name: "payvify_ui_prefs",
        storageType: "localStorage del navegador",
        category: "Funcionales",
        purpose:
          "Guarda preferencias opcionales de interfaz, como contraer la lista de inicio rápido en el panel. Solo se escribe si usted acepta las cookies Funcionales.",
        duration: "Persistente hasta su borrado o revocación",
      },
      {
        name: "Espacios Publicitarios con Consentimiento (requires_consent = 1)",
        storageType: "Iframe aislado / Script publicitario externo",
        category: "Analítica y publicidad",
        purpose:
          "Espacios publicitarios opcionales de redes cripto de terceros. Bloqueados estrictamente frente a renderizado o peticiones de red salvo consentimiento expreso de Analítica y publicidad.",
        duration: "Bloqueado por defecto; según proveedor si se acepta",
      },
    ],
    sections: [
      {
        id: "section-1",
        heading: "1. ¿Qué son las Cookies y el Almacenamiento Local del Navegador?",
        paragraphs: [
          "Las cookies son pequeños fragmentos de texto almacenados por un servidor web en su navegador y devueltos en solicitudes posteriores al mismo origen. El Almacenamiento Local (window.localStorage) permite guardar preferencias clave-valor localmente en su dispositivo sin transmitirlas en cabeceras HTTP.",
        ],
      },
      {
        id: "section-2",
        heading: "2. Cero Patrones Oscuros y Desactivación por Defecto de Categorías Opcionales",
        paragraphs: [
          "Payvify aplica privacidad por defecto desde el diseño. En su primera visita, tanto las preferencias Funcionales como las de Analítica y publicidad están desactivadas (OFF). Nuestro banner ofrece tres botones con idéntica jerarquía visual —Aceptar todo, Rechazar no esenciales y Personalizar preferencias— sin colores engañosos ni muros que bloqueen la lectura de documentos legales.",
        ],
      },
      {
        id: "section-3",
        heading: "3. Bloqueo Técnico Real en Espacios Publicitarios",
        paragraphs: [
          "Los avisos propios sin scripts de seguimiento se renderizan en contenedores HTML saneados sin establecer cookies. Cuando un administrador marca un espacio publicitario con requisito de consentimiento (requires_consent = 1), el motor de consentimiento de Payvify impide que el iframe o script se monte en el DOM a menos que payvify_cookie_consent contenga analytics_ads: true.",
        ],
      },
      {
        id: "section-4",
        heading: "4. Cómo Modificar o Retirar su Consentimiento en Cualquier Momento",
        paragraphs: [
          "Puede revisar, cambiar o retirar su consentimiento en cualquier instante pulsando el botón permanente «Configuración de cookies» situado en el pie de página global o el botón superior de esta página. Al retirar el consentimiento se actualiza de inmediato payvify_cookie_consent, se elimina payvify_ui_prefs y se desmontan los espacios publicitarios sujetos a consentimiento.",
          "También puede borrar las cookies desde la configuración de privacidad de su navegador (Chrome, Firefox, Safari, Brave o Edge). Tenga en cuenta que eliminar payvify_session cerrará su sesión en el Panel de Comerciante.",
        ],
      },
    ],
  },
};
