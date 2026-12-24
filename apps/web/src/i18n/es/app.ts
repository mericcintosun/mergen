/**
 * The words of the app, in Spanish. ../en/app.ts decides the entries and explains the rules.
 *
 * Neutral Latin American Spanish, as one friend writes to another: "tú", short sentences and
 * everyday words. Names and amounts come in through {{name}}; no sentence depends on the
 * gender or the number of what is filled in.
 */
import type { AppWords } from "../words";

export const app: AppWords = {
  shell: {
    home: "Inicio de Mergen",
    language: "Idioma",
    theme: {
      toLight: "Cambiar al modo claro",
      toDark: "Cambiar al modo oscuro",
    },
    about: {
      title: "Sobre esta demo",
      body: "Esta es una demo en la red de prueba de Stellar, una red pública para enviar dinero. Aquí el dinero es de prueba, no es dinero real. Tu vínculo se guarda ahí y termina por sí solo después de {{days}} días.",
      bodyDay:
        "Esta es una demo en la red de prueba de Stellar, una red pública para enviar dinero. Aquí el dinero es de prueba, no es dinero real. Tu vínculo se guarda ahí y termina por sí solo después de 1 día.",
      real: "Los números de teléfono reales también funcionan, como ensayo. La forma de comprobarlos es nueva y ningún experto externo la ha revisado. Úsalos solo para probar, nunca con dinero real.",
      close: "Entendido",
    },
    stillLinked: {
      title: "Tu número sigue activo",
      body: "Empezar de cero no lo desactiva. Sigue llevando a tu billetera hasta que termine el vínculo.",
      unlink: "Desactivarlo primero",
      anyway: "Empezar de cero de todos modos",
    },
    tabs: {
      label: "Mergen",
      mine: "Mi número",
      pay: "Pagar",
      activity: "Actividad",
    },
    menu: {
      label: "Más",
      howItWorks: "Cómo funciona",
      privacy: "Privacidad",
      about: "Sobre esta demo",
      guide: "Mostrar la guía",
      startOver: "Empezar de cero",
    },
  },

  method: {
    "face-id": "Face ID",
    "touch-id": "Touch ID",
    "windows-hello": "Windows Hello",
    "screen-lock": "tu bloqueo de pantalla",
    passkey: "tu huella o tu rostro",
  },

  wallet: {
    passkey: "Tu billetera",
    test: "Tu billetera de prueba",
    second: "Segunda billetera",
  },

  setup: {
    title: "Cobra con tu número de teléfono",
    lead: "Tú haces el primer paso. Los otros dos vienen enseguida.",
    leadBack: "Tu billetera está lista. Ahora viene el número.",
    leadOwn: "Tres pasos. El segundo es con Telegram.",
    leadPractice: "Tres pasos. El segundo es un acceso de práctica.",
    leadLost: "Tu número anterior ya no lleva a esta billetera. Puedes conseguir uno nuevo.",
    steps: {
      wallet: {
        title: "Crea tu billetera",
        passkey: "Se abre con {{method}}. Sin contraseña.",
        test: "Una billetera de prueba rápida. Desaparece al cerrar esta página.",
        own: "La que ya tienes, {{wallet}}.",
        making: "Confirma con {{method}}. Puede que te lo pida dos veces.",
        makingTest: "Creando una billetera de prueba…",
        money: "Agregando dinero de prueba gratis…",
        makingSmart: "Preparando tu billetera. Tarda unos 20 segundos.",
        done: "Listo.",
      },
      number: {
        title: "Consigue un número",
        titleOwn: "Usa tu propio número",
        titlePractice: "Usa un número de práctica",
        idle: "Un número de teléfono inventado para esta demo.",
        idleOwn: "Telegram confirma que es tuyo.",
        idlePractice: "Uno inventado, con un acceso simulado.",
        finding: "Buscando un número libre…",
        prove: "Telegram confirma que es tuyo cuando aceptas ahí. Tu número no nos llega.",
        provePractice: "Presiona el botón de abajo. Se abre una página nuestra, no Telegram.",
        checking: "Tu dispositivo comprueba la respuesta de Telegram…",
        checkingPractice: "Tu dispositivo comprueba la respuesta…",
        done: "Listo.",
      },
      link: {
        title: "Vincula los dos",
        idle: "El dinero enviado al número llega a tu billetera.",
        linking: "Guardándolo en Stellar, la red de pagos…",
        approve: "Apruébalo en {{wallet}}…",
        done: "Listo.",
      },
    },
    start: "Empezar",
    own: "Ya tengo una billetera Stellar",
    ownNumber: "Usar mi propio número de teléfono",
    quick: "Usar una billetera de prueba rápida",
    payOnly: "Solo quiero pagarle a alguien",
    before: "Ya creé una billetera aquí",
    note: "Gratis, con dinero de prueba.",
    telegram: "Continuar con Telegram",
    telegramLink: "Abrir Telegram en otra pestaña",
    open: {
      telegram: "La ventana de Telegram está abierta. Acepta allí.",
      practice: "La ventana de práctica está abierta. Sigue allí.",
    },
    telegramErrors: {
      blocked: "Tu navegador no abrió la ventana de Telegram. Ábrela en otra pestaña.",
      no_answer:
        "Telegram todavía no responde. Di que sí allí, o ábrelo otra vez. Si no llega nada, permite las ventanas en esta página y vuelve a cargarla.",
      inside_telegram: "Abre esta página en un navegador fuera de Telegram e intenta de nuevo.",
      refused: "Telegram no compartió tu número. Puedes intentar de nuevo.",
    },
    practice: {
      offer: "¿Solo estás mirando? Practica con un acceso simulado",
      open: "Abrir el acceso de práctica",
      link: "Abrir el acceso de práctica en otra pestaña",
      errors: {
        blocked: "Tu navegador no abrió la ventana. Ábrela en otra pestaña.",
        no_answer:
          "Todavía no llega nada. Continúa en la otra pestaña, o ábrela otra vez. Si no llega nada, permite las ventanas en esta página y vuelve a cargarla.",
        refused: "Saliste del acceso de práctica. Puedes intentar de nuevo.",
        taken:
          "Ese número ya se está usando para practicar. No se vinculó nada. Intenta de nuevo y elige otro.",
        not_proven:
          "La respuesta no sirve aquí, o ya es demasiado antigua. No se vinculó nada. Intenta de nuevo. Si sigue igual, revisa la hora de este dispositivo.",
      },
    },
    madeUp: "Usar un número inventado",
    checking: {
      body: "En una laptop nueva tarda de 5 a 10 segundos. La primera vez también descarga unos 23 MB. Un teléfono tarda más y puede que no lo logre.",
      keep: "Tu número se queda contigo. Deja esta página abierta.",
      elapsed: "Tiempo transcurrido",
    },
    confirm: "Vincular con {{method}}",
    stop: "Cancelar",
    retry: "Intentar de nuevo",
    back: "Atrás",
    picture: "Tu número y tu billetera, vinculándose",
    errors: {
      passkey_cancelled: "No se confirmó. No se creó nada.",
      passkey_unfinished: "Presiona una vez más y tu billetera queda lista.",
      passkey_unsupported:
        "Este navegador no puede guardar una billetera. Aquí funciona una billetera de prueba rápida.",
      passkey_not_found: "Esa billetera ya no está en este dispositivo.",
      passkey_failed: "No se pudo crear la billetera. Intenta de nuevo.",
      no_money: "El dinero de prueba no llegó. No se vinculó nada.",
      pool_exhausted: "Todos los números de la demo están ocupados ahora. Intenta más tarde.",
      rate_limited: "Demasiados intentos desde aquí. Espera {{remaining}}.",
      taken:
        "Este número ya lleva a otra billetera. Desactívalo ahí primero, o espera a que ese vínculo termine.",
      not_proven:
        "Telegram no confirmó el número, o su respuesta ya es demasiado antigua. No se vinculó nada. Intenta de nuevo.",
      not_a_phone:
        "Telegram dio un número que solo funciona en Telegram. Nadie podría pagarle, así que no se vinculó nada. Entra allí con una cuenta que tenga un número de teléfono.",
      no_proof:
        "Este dispositivo no pudo terminar la comprobación. No se vinculó nada. Intenta de nuevo. Una computadora puede lograrlo donde un teléfono no.",
      no_prover:
        "Se cortó la conexión antes de que este dispositivo tuviera lo que necesita. No se vinculó nada. Intenta de nuevo.",
      name_too_long:
        "Tu nombre en Telegram es demasiado largo y no cabe en esta comprobación. No se vinculó nada. Acórtalo allí e intenta de nuevo.",
      bad_signature: "Algo salió mal. No se vinculó nada.",
      unavailable: "Mergen no respondió. No se vinculó nada.",
      unconfirmed: "Se cortó la conexión. No pudimos comprobar si funcionó.",
      low_funds: "Tu billetera no tiene suficiente dinero de prueba. No se vinculó nada.",
      stopped: "Cancelaste. No se vinculó nada.",
      cancelled: "Dijiste que no en tu billetera. No se vinculó nada.",
      no_answer: "Tu billetera no respondió. Ábrela e intenta de nuevo. No se vinculó nada.",
      wrong_network:
        "Tu billetera está en otra red. Cámbiala a la red de prueba e intenta de nuevo. No se vinculó nada.",
      other_account:
        "Tu billetera respondió con otra cuenta. Vuelve a la anterior e intenta de nuevo. No se vinculó nada.",
      changed: "Tu billetera devolvió otra cosa. No se vinculó nada.",
      wallet_failed: "Tu billetera no pudo aprobarlo. No se vinculó nada.",
    },
  },

  open: {
    title: "Hola de nuevo",
    body: "Tu billetera está en este dispositivo. Se abre con {{method}}.",
    pick: "Tu dispositivo muestra las billeteras que creaste aquí. Elige la tuya.",
    action: "Abrir mi billetera",
    opening: "Abriendo…",
    without: "Empezar de cero sin ella",
    withoutHint: "Una billetera nueva ocupará su lugar en este dispositivo.",
    errors: {
      cancelled: "No se confirmó. Intenta de nuevo.",
      unsupported: "Este navegador no puede abrirla.",
      not_found: "La billetera ya no está en este dispositivo.",
      failed: "No se abrió. Revisa tu conexión e intenta de nuevo.",
      none: "No encontramos ninguna billetera tuya en este dispositivo.",
    },
  },

  recall: {
    title: "¿Cuál es tu número?",
    body: "Tu billetera está abierta. Escribe tu número una vez para ver si lleva aquí.",
    label: "Tu número de teléfono",
    action: "Continuar",
    checking: "Comprobando…",
    skip: "No lo recuerdo",
    skipHint: "Recibirás un número nuevo para la misma billetera.",
    errors: {
      invalid: "Esto no parece un número de teléfono.",
      elsewhere: "Ese número no lleva a esta billetera.",
      failed: "No pudimos comprobarlo. Intenta de nuevo.",
    },
  },

  pictures: {
    mine: "Tus tres imágenes",
    mineHint: "Quien te paga con Mergen ve las mismas tres. Así sabe que eres tú.",
    /** The person looks at their own number, as somebody who pays it sees it. */
    mineSeen: "Quien te paga ve aquí las mismas tres.",
    theirs: "Sus tres imágenes",
    theirsHint: "Esa persona ve las mismas tres en su pantalla.",
  },

  number: {
    title: "Mi número",
    ready: "Ya cualquiera puede pagarle a este número.",
    leadsTo: "Este número lleva a: {{wallet}}",
    /** The balance names its wallet: after a change of wallets it is another amount. */
    inWallet: {
      passkey: "En tu billetera",
      test: "En tu billetera de prueba",
      second: "En tu segunda billetera",
      own: "En {{wallet}}",
    },
    testMoney: "dinero de prueba",
    /** In a wallet that was made here, which starts with some. */
    freeMoney: "dinero de prueba gratis para empezar",
    /** In its place after a change of wallets, into one of the person's own. */
    stayed: "Lo que tenías antes sigue en tu billetera anterior.",
    /** And into one that was made here: it began with free test money of its own. */
    stayedFree:
      "Dinero de prueba gratis para empezar. Lo que tenías antes sigue en tu billetera anterior.",
    receivedTitle: "Recibido",
    nothingYet: "Nada todavía.",
    plus: "+{{money}}",
    arrived: "Llegó un pago de {{money}}",
    /** Up at the card, for a while after it did. */
    arrivedHere: "Recibiste {{money}} en tu billetera.",
    offline: "No podemos revisar los pagos ahora.",
    ends: {
      days: "El vínculo de este número termina en {{days}} días",
      day: "El vínculo de este número termina en 1 día",
      hours: "El vínculo de este número termina en {{hours}} horas",
      soon: "El vínculo de este número termina en menos de dos horas",
    },
    confirmed: "Telegram confirmó este número.",
    practice: "Este es un número de práctica. El acceso fue simulado.",
    share: "Compartir",
    shareText:
      "Puedes pagarme con mi número de teléfono: {{number}}. Abre {{page}}, o envía a {{address}} desde una billetera en la red de prueba de Stellar.",
    shareNumber: "Puedes pagarme con mi número de teléfono: {{number}}. Abre {{page}}",
    shared: "Copiado. Envíaselo a quien te paga.",
    move: "Cambiar de billetera",
    off: "Desactivar",
  },

  keep: {
    action: "Conservarlo más tiempo",
    again: "Vincularlo de nuevo",
    after: "{{ends}}. Después nadie puede pagarte a este número hasta que lo vincules de nuevo.",
    passing:
      "{{ends}}. Esta billetera de prueba desaparece al cerrar la página. Desactiva tu número antes, o espera a que termine y vincúlalo de nuevo.",
    renew: "{{ends}}. Para conservarlo más tiempo, di que sí otra vez en Telegram.",
    ended: "El vínculo terminó.",
    endedOwn: "El vínculo terminó. Para vincular el número de nuevo, di que sí en Telegram.",
    nobody: "Ahora nadie puede pagarle a este número.",
    working: "Vinculándolo de nuevo…",
    done: "Listo. Tu número sigue vinculado hasta el {{date}}.",
    errors: {
      failed: "No funcionó. No cambió nada. Intenta de nuevo.",
      unknown:
        "Se cortó la conexión. Puede que haya funcionado. Intenta de nuevo para comprobarlo.",
      no_money: "El dinero de prueba no llegó. No cambió nada. Intenta de nuevo.",
      low_funds: "Tu billetera no tiene suficiente dinero de prueba. No cambió nada.",
      stopped: "Cancelaste. No cambió nada.",
      cancelled: "No se aprobó. No cambió nada.",
      no_answer: "Tu billetera no respondió. Ábrela e intenta de nuevo. No cambió nada.",
      wrong_network:
        "Tu billetera está en otra red. Cámbiala a la red de prueba e intenta de nuevo.",
      other_account:
        "Tu billetera respondió con otra cuenta. Vuelve a la anterior e intenta de nuevo.",
      changed: "Tu billetera devolvió otra cosa. No cambió nada.",
      wallet_failed: "Tu billetera no pudo aprobarlo. No cambió nada.",
      other_number:
        "Telegram respondió con otro número. No cambió nada. Entra allí con la cuenta de este número.",
      taken: "Este número ya lleva a otra billetera. Puedes conseguir uno nuevo.",
      not_proven:
        "Telegram no confirmó el número, o su respuesta ya es demasiado antigua. No cambió nada. Intenta de nuevo.",
      no_proof:
        "Este dispositivo no pudo terminar la comprobación. No cambió nada. Intenta de nuevo. Una computadora puede lograrlo donde un teléfono no.",
      no_prover:
        "Se cortó la conexión antes de que este dispositivo tuviera lo que necesita. No cambió nada. Intenta de nuevo.",
      name_too_long:
        "Tu nombre en Telegram es demasiado largo y no cabe en esta comprobación. No cambió nada. Acórtalo allí e intenta de nuevo.",
      rate_limited: "Demasiados intentos desde aquí. Espera {{remaining}}.",
    },
  },

  move: {
    title: "Billetera nueva, mismo número",
    lead: "Tu número y tus tres imágenes se quedan. El dinero nuevo va a la billetera nueva. El de la anterior se queda ahí.",
    to: {
      passkey: "Una billetera nueva aquí",
      passkeyBack: "Tu billetera de Mergen",
      passkeyHint: "Se abre con {{method}}.",
      own: "Una billetera que ya tengo",
      ownHint: "Una billetera Stellar en este navegador.",
      test: "Una billetera de prueba",
      testHint:
        "Solo para verlo funcionar. Al cerrar la página desaparece solo esta billetera de prueba. Entonces puedes conseguir un número nuevo.",
      /** For a person's own number, which they cannot simply get anew. */
      testHintOwn:
        "Solo para verlo funcionar. Desaparece al cerrar esta página. Recupera tu número antes, o llevará a una billetera que nadie puede abrir.",
      second: "Una segunda billetera de prueba",
      first: "La primera billetera de prueba",
      alsoTestHint: "Solo para verlo funcionar. Como esta, desaparece al cerrar la página.",
    },
    moving: "Moviendo tu número…",
    approve: "Apruébalo en {{wallet}}…",
    money: "Preparando la billetera nueva…",
    done: "Listo. Mismo número, billetera nueva.",
    errors: {
      failed: "El cambio no funcionó. Tu número sigue llevando a la billetera anterior.",
      unknown: "Se cortó la conexión. Puede que tu número se haya movido. Revisa en un momento.",
      no_money: "El dinero de prueba no llegó. No cambió nada.",
      low_funds: "La billetera nueva no tiene suficiente dinero de prueba. No cambió nada.",
      stopped: "Cancelaste antes de que tu billetera respondiera. No cambió nada.",
      cancelled: "No se aprobó. No cambió nada.",
      no_answer: "La billetera no respondió. Ábrela e intenta de nuevo. No cambió nada.",
      wrong_network:
        "La billetera está en otra red. Cámbiala a la red de prueba e intenta de nuevo.",
      other_account:
        "La billetera respondió con otra cuenta. Vuelve a la anterior e intenta de nuevo.",
      changed: "La billetera devolvió otra cosa. No cambió nada.",
      wallet_failed: "La billetera no pudo aprobarlo. No cambió nada.",
    },
  },

  off: {
    title: "¿Desactivar este número?",
    body: "Deja de llevar a tu billetera al instante. El dinero que ya tienes sigue siendo tuyo.",
    slide: "Desliza para desactivar",
    working: "Desactivando…",
    stop: "Cancelar",
    keyboard: "Desactivarlo",
    keep: "Dejarlo activo",
    errors: {
      failed: "No funcionó. Tu número sigue activo. Intenta de nuevo.",
      unknown: "Se cortó la conexión. Puede que tu número siga activo. Intenta de nuevo.",
      no_money: "No funcionó. Tu número sigue activo.",
      low_funds: "Tu billetera no tiene suficiente dinero de prueba. Tu número sigue activo.",
      stopped: "Cancelaste antes de que tu billetera respondiera. Tu número sigue activo.",
      cancelled: "No se aprobó. Tu número sigue activo.",
      no_answer: "Tu billetera no respondió. Ábrela e intenta de nuevo. Tu número sigue activo.",
      wrong_network:
        "Tu billetera está en otra red. Cámbiala a la red de prueba e intenta de nuevo.",
      other_account:
        "Tu billetera respondió con otra cuenta. Vuelve a la anterior e intenta de nuevo.",
      changed: "Tu billetera devolvió otra cosa. Tu número sigue activo.",
      wallet_failed: "Tu billetera no pudo aprobarlo. Tu número sigue activo.",
    },
    doneTitle: "Tu número está desactivado.",
    doneBody: "Ya no lleva a ninguna billetera.",
    checking: "Comprobando…",
    checked: "Comprobado ahora mismo",
    stillFound: "Todavía aparece activo. Vuelve a mirar en un momento.",
    couldNotCheck: "No se pudo comprobar ahora.",
    payAgain: "Intentar pagarle",
    again: "Conseguir un número nuevo",
  },

  guide: {
    title: "Mira lo que puede hacer",
    progress: "{{done}} de {{total}} listos",
    steps: {
      link: "Vincula un número a una billetera",
      receive: "Recibe un pago",
      move: "Cambia de billetera y conserva el número",
      again: "Un pago a la billetera anterior se detiene",
      unlink: "Desactiva el número cuando quieras",
      blocked: "Intenta pagarle al número desactivado",
    },
    actions: {
      receive: "Envía {{money}} a tu número",
      move: "Cambia de billetera",
      again: "Enviar los dos pagos",
      unlink: "Desactivar el número",
      blocked: "Intenta pagarle",
    },
    /** What turning it off means, before the button for it. */
    unlinkHint: "Después de eso, nadie puede pagarte a este número.",
    /** Two payments after a change of wallets. The first one was approved before it. */
    afterMove: {
      lead: "Antes del cambio, nuestra billetera de prueba aprobó un pago para tu billetera anterior. Ese pago sale ahora. Tu número ya se movió, así que ese pago debería detenerse. Un pago nuevo a tu número debería llegar.",
      /** In its place, once the first one has been stopped. */
      why: "Ya habías movido tu número, así que la red Stellar detuvo el primer pago. Sin Mergen, ese dinero estaría ahora en tu billetera anterior.",
      old: "{{money}} para tu billetera anterior",
      fresh: "{{money}} para tu número",
      waiting: { old: "Aprobado antes del cambio", fresh: "Un pago nuevo" },
      sending: "Enviando…",
      stopped: "Detenido, como debía ser. El dinero se queda con quien paga.",
      arrived: "Ya está en tu billetera nueva.",
      failed: "No funcionó. Intenta de nuevo.",
      /** When there is no payment from before the change: only a new one, with its own title. */
      onlyNewTitle: "Recibe un pago en la billetera nueva",
      onlyNew:
        "Nuestra billetera de prueba paga otra vez a tu número. No hace falta avisarle a nadie del cambio.",
      sendNew: "Recibe {{money}} en la billetera nueva",
    },
    /** On a phone the card shows one step at a time. */
    next: "Siguiente paso",
    /** With the number off, while a step was skipped. */
    rest: "Consigue un número nuevo para el resto.",
    done: "Completaste los seis pasos.",
    again: "Repetir los pasos",
    hide: "Ocultar",
  },

  pay: {
    title: "Pagar",
    to: "Para",
    placeholder: "Teléfono",
    prefilled: { sample: "Un número de ejemplo para probar", own: "Tu propio número" },
    change: "Cambiar",
    changeNumber: "Cambiar el número",
    looking: "Comprobando…",
    invalid: "Esto no parece un número de teléfono.",
    check: {
      short: "Sigue escribiendo.",
      long: "Demasiados dígitos para {{country}}.",
      wrong: "Este no es un número de teléfono de {{country}}.",
      noCountry: "Ningún país usa este código.",
    },
    lookup: {
      none: "Nadie ha vinculado este número.",
      expired: "El vínculo de este número terminó.",
      conflict: "No se puede pagar a este número ahora.",
      rateLimited: "Demasiados intentos. Intenta de nuevo en {{remaining}}.",
      unavailable: "No se pudo comprobar este número.",
    },
    familiar: {
      same: "La misma persona que la última vez.",
      moved: "La misma persona, con una billetera nueva.",
      "someone-else": "Este número puede ser ahora de otra persona.",
    },
    /** Over the page, when the person pays their own number to see what a payer sees. */
    asPayer: "Aquí haces de quien te paga. El dinero sale de nuestra billetera de prueba.",
    review: "Continuar",
    keypad: {
      group: "Teclado numérico",
      backspace: "Borrar el último dígito",
      clearShort: "Limpiar",
    },
    country: {
      label: "País: {{country}}, {{code}}. Cambiar de país",
      title: "Elige un país",
      search: "Buscar países",
      empty: "No se encontró ningún país.",
      suggested: "Sugeridos",
      all: "Todos los países",
      current: "País actual",
    },
    amount: {
      label: "Monto",
      inc: "Sumar 1",
      dec: "Restar 1",
      most: "En esta demo, como máximo {{money}}.",
      about: "aprox. {{money}}",
    },
    currency: {
      USDC: "en dólares",
      XLM: "en XLM",
      change: {
        USDC: "Se paga en dólares. Cambiar a XLM",
        XLM: "Se paga en XLM. Cambiar a dólares",
      },
    },
  },

  note: {
    add: "Agregar nota",
    label: "Nota",
    placeholder: "¿Para qué es?",
    helper: "Cualquiera puede ver esta nota. No pongas datos privados.",
    remove: "Quitar la nota",
    left: "Espacio: {{left}}",
    full: "No queda espacio",
  },

  source: {
    from: "Desde:",
    title: "Pagar desde",
    test: "Nuestra billetera de prueba",
    testHint: "Dinero de prueba gratis. Nada que configurar.",
    passkeyHint: "La billetera que creaste aquí.",
    own: "Una billetera que ya tengo",
    ownHint: "Una billetera Stellar en este navegador.",
    another: "Usar otra billetera",
    footnote: "Todas usan la red de prueba. No se mueve dinero real.",
    walletsTitle: "Elige tu billetera",
    looking: "Buscando billeteras en este navegador…",
    approveNote: {
      pay: "Apruebas cada pago en tu billetera.",
      link: "Primero ponla en la red de prueba. Apruebas el vínculo en tu billetera.",
      move: "Primero ponla en la red de prueba. Apruebas el cambio en tu billetera.",
    },
    formerly: "Antes se llamaba Freighter",
    noneTitle: "No se encontró ninguna billetera",
    none: "En este navegador no hay ninguna billetera que funcione con Mergen.",
    noneNext: {
      pay: "Puedes pagar desde nuestra billetera de prueba.",
      link: "Puedes crear una aquí.",
      move: "Puedes cambiar a una billetera creada aquí.",
    },
    searchFailed: "No se pudieron buscar billeteras ahora.",
    useOurs: { pay: "Usar nuestra billetera", link: "Crear una aquí", move: "Atrás" },
    lookAgain: "Buscar de nuevo",
    back: "Atrás",
    asking: {
      title: "Esperando a {{wallet}}",
      pay: "En {{wallet}}, permite que Mergen pague desde ahí.",
      link: "En {{wallet}}, permite que Mergen vincule un número ahí.",
      move: "En {{wallet}}, permite que Mergen mueva tu número ahí.",
      cancel: "Cancelar",
    },
    askFailed: {
      title: "No se conectó",
      cancelled: "Dijiste que no en {{wallet}}. No cambió nada.",
      no_answer: "{{wallet}} no respondió. Ábrela e intenta de nuevo.",
      failed: "{{wallet}} no se pudo conectar. Intenta de nuevo.",
      retry: "Intentar de nuevo",
    },
  },

  activity: {
    title: "Actividad",
    received: "Recibiste {{money}}",
    sent: "Enviaste {{money}} a {{number}}",
    unconfirmed: "No se pudo confirmar el envío de {{money}} a {{number}}",
    linked: "Vinculaste {{number}}",
    kept: "Vinculaste {{number}} por más tiempo",
    moved: "Moviste {{number}} a otra billetera",
    refused: "Se detuvo un pago de {{money}} a tu billetera anterior",
    unlinked: "Desactivaste {{number}}",
    stopped: "Detuviste el pago mensual de {{money}}",
    viewLabel: "Ver en Stellar: {{what}}, {{when}}",
    empty: {
      title: "Aún no hay nada aquí.",
      body: "Aquí aparecen el dinero que envías o recibes y los números que vinculas.",
      locked: "Abre tu billetera para seguir.",
    },
    footnote: "Esta lista se borra al cerrar la página. Los pagos quedan en Stellar.",
  },

  orders: {
    title: "Cada mes",
    to: "{{money}} a {{number}}",
    toSomeone: "{{money}} a la persona de estas imágenes",
    next: "Próximo: {{date}}",
    due: "Pendiente desde el {{date}}",
    left: "{{left}} más",
    stop: "Detener",
    stopping: "Deteniendo…",
    notStopped: "Puede que siga activo. Intenta de nuevo.",
    note: "Cada pago sale a más tardar un día después de su fecha, si el número está vinculado. Sigue a la persona a su billetera nueva.",
    outlook: {
      goes: "Sale en un día como máximo, si tu billetera tiene suficiente dinero.",
      endsBefore:
        "El vínculo de este número termina el {{date}}, antes de que salga este pago. La persona puede conservarlo más tiempo en Mergen, todas las veces que haga falta.",
      mayEnd:
        "El vínculo de este número termina el {{date}}, quizá antes de que salga este pago. La persona puede conservarlo más tiempo en Mergen.",
      ended:
        "El vínculo de este número terminó. Este pago solo sale si la persona lo vincula de nuevo.",
      waits:
        "El vínculo de este número terminó. El pago espera a que la persona lo vincule de nuevo, pero no más allá del {{date}}.",
      noMoney:
        "Tu billetera no tiene suficiente dinero para este pago. El pago espera a que lo haya, pero no más allá del {{date}}.",
      off: "Este número está desactivado, así que no sale nada.",
      someoneElse: "Puede que este número ya sea de otra persona, así que no sale nada.",
      over: "Esto terminó. Ya no sale nada más.",
    },
  },

  tray: {
    close: "Cerrar",
    confirm: {
      title: "Enviar {{money}} a {{number}}",
      first: "¿Primera vez? Pídele sus tres imágenes.",
      isNew: "Este número se vinculó {{ago}}. Pregúntale a esa persona qué tres imágenes ve.",
      mine: "Quien te paga con Mergen ve estas tres, y puede preguntarte si son las tuyas.",
      moved: "Movió su número a una billetera nueva {{ago}}. Su billetera anterior lo aprobó.",
      changedTitle: "Este número puede tener otro dueño",
      changed: "Las imágenes no son las de la última vez. Pídele las suyas a quien quieres pagar.",
      sure: "Las imágenes coinciden",
      dont: "No enviar",
      rate: "Ahora equivale a {{money}}. Si el precio cambia mucho, no se envía nada.",
      hold: "Mantén presionado para enviar",
      holding: "No sueltes…",
      holdDescription: "Mantén presionado para enviar {{money}}",
      passkey: "Enviar con {{method}}",
      cancel: "Cancelar",
      fromTest: "Desde nuestra billetera de prueba.",
      fromPasskey: "Desde tu billetera.",
      fromOwn: "Desde tu billetera, {{wallet}}.",
    },
    sending: {
      title: "Enviando…",
      body: "Enviando {{money}} a {{number}}.",
      approveTitle: "Esperando a tu billetera",
      approve: "Aprueba el pago en tu billetera.",
      approvePasskey: "Confirma con {{method}}.",
      stop: "Cancelar",
    },
    receipt: {
      title: "Enviado",
      sent: "{{money}} a {{number}}",
      /** After a payment to the person's own number. */
      own: "Se envió a tu número y llegó a tu billetera.",
      view: "Ver en Stellar",
      done: "Listo",
      repeat: "Repetir cada mes",
      /** Under that button, before anybody presses it. */
      repeatHint:
        "Cada 30 días, hasta {{times}} veces más. El próximo pago es el {{date}}. Puedes detenerlo cuando quieras.",
      repeatFrom: "Una billetera que se abre con {{method}} puede repetir un pago cada mes.",
      repeating: "Programándolo…",
      repeats: "Se repite cada 30 días, hasta {{times}} veces más. Puedes detenerlo en Actividad.",
      repeatsNext:
        "El próximo pago toca el {{date}}. Sale a más tardar un día después, si para entonces el número está vinculado.",
      repeatFailed: "No funcionó. Mira en Actividad antes de intentarlo de nuevo.",
    },
    failed: {
      title: "No se envió",
      body: "El pago no se completó. No se envió nada.",
      reasons: {
        cancelled: "No lo aprobaste. No se envió nada.",
        stopped: "Cancelaste antes de que tu billetera respondiera. No se envió nada.",
        wrong_network:
          "Tu billetera está en otra red. Cámbiala a la red de prueba e intenta de nuevo. No se envió nada.",
        other_account:
          "Tu billetera respondió con otra cuenta. Vuelve a la anterior e intenta de nuevo. No se envió nada.",
        no_funds: "Tu billetera aún no tiene dinero de prueba. No se envió nada.",
        not_enough: "Tu billetera no tiene suficiente dinero de prueba. No se envió nada.",
        no_answer: "Tu billetera no respondió. Ábrela e intenta de nuevo. No se envió nada.",
        changed: "Tu billetera devolvió un pago distinto. No se envió nada.",
        wallet_failed: "Tu billetera no pudo aprobar el pago. No se envió nada.",
        no_line: "Esta persona aún no puede recibir dólares. No se envió nada.",
        no_dollars:
          "Nuestra billetera de prueba no tiene dólares de prueba ahora. No se envió nada.",
        rate_moved: "El precio de XLM acaba de cambiar. No se envió nada.",
      },
      useTest: "Pagar desde nuestra billetera",
      useXlm: "Mejor enviar XLM",
      unknownTitle: "No sabemos si se envió",
      unknown: "No pudimos confirmar este pago. Revisa antes de intentar de nuevo.",
      retry: "Intentar de nuevo",
    },
    outcome: {
      none: {
        title: "Sin vincular",
        body: "Nadie ha vinculado este número. No se envió nada.",
        afterOffTitle: "No se envió nada",
        afterOff: "Desactivaste este número, así que ya no lleva a ninguna billetera.",
        action: "Listo",
      },
      expired: {
        title: "El vínculo terminó",
        body: "El vínculo de este número terminó. No se envió nada.",
        action: "Pagar a otro número",
      },
      moved: {
        title: "Billetera nueva",
        body: "La billetera de este número cambió desde que lo comprobaste. No se envió nada.",
        action: "Comprobarlo de nuevo",
      },
      conflict: {
        title: "No se puede pagar a este número",
        body: "No se puede pagar a este número ahora. No se envió nada.",
        action: "Pagar a otro número",
      },
      rateLimited: {
        title: "Demasiados intentos",
        body: "Intenta de nuevo en {{remaining}}. No se envió nada.",
        action: "Intentar de nuevo",
      },
      unavailable: {
        title: "No se pudo comprobar",
        body: "No pudimos comprobar este número. No se envió nada.",
        action: "Intentar de nuevo",
      },
    },
  },

  command: {
    title: "Comandos",
    placeholder: "Escribe un comando…",
    empty: "Sin resultados.",
    groups: {
      actions: "Acciones",
      help: "Ayuda",
      appearance: "Apariencia",
    },
    actions: {
      start: "Conseguir un número",
      paySample: "Pagar al número de ejemplo",
      payMine: "Pagar a mi número",
      guide: "Mostrar la guía",
      startOver: "Empezar de cero",
      activity: "Ver mi actividad",
      howItWorks: "Cómo funciona",
      privacy: "Privacidad",
      themeSystem: "Igual que mi dispositivo",
      themeLight: "Modo claro",
      themeDark: "Modo oscuro",
    },
  },

  time: {
    justNow: "hace un momento",
    remainingSeconds: "{{minutes}}:{{seconds}}",
  },
};
