/** The words of the landing page, in Spanish. See ../../en/site/landing.ts for the rules. */
import type { SiteWords } from "../../words";

type Landing = SiteWords["landing"];

export const hero: Landing["hero"] = {
  title: "Cobra con tu número de teléfono, aunque cambies de billetera.",
  lead: "Dale a la gente tu número, no una dirección. Cuando lo mueves, ningún pago con Mergen puede llegar a tu billetera anterior.",
  primary: "Probar la demo",
  secondary: "Cómo funciona",
  note: "Una demo gratis con dinero de prueba. Sin registrarte.",
};

export const heroDemo: Landing["heroDemo"] = {
  label: "Ilustración",
  replay: "Repetir",
  region: "Ilustración: un número de teléfono llega a una billetera Stellar",
  keypad: { group: "Teclado", backspace: "Borrar dígito", clear: "Limpiar" },
  prompt: "Escribe los últimos tres dígitos.",
  linked: "Vinculado a una billetera",
  wallet: "Billetera Stellar",
  walletShort: "Billetera",
};

export const film: Landing["film"] = {
  label: "Un video corto de la app en uso",
  play: "Reproducir el video",
  pause: "Pausar el video",
  caption: "La app en uso, con un número inventado y dinero de prueba.",
  longer: "Mira la historia completa (2:48, en inglés)",
};

export const wallets: Landing["wallets"] = {
  title: "Cambia de billetera. Conserva tu número.",
  lead: "Una dirección siempre lleva a la misma billetera. Tu número puede pasar a la siguiente.",
  note: "Quienes te pagan no tienen que actualizar nada.",
  figure: {
    label: "Ilustración",
    first: "Billetera 1",
    next: "Billetera 2",
    received: "Recibido",
    lastMonth: "el mes pasado",
    justNow: "ahora mismo",
    change: "Cambiar de billetera",
    back: "Volver a cambiar",
    before: "Los pagos llegan a la billetera 1.",
    after: "Mismo número. Ahora los pagos llegan a la billetera 2.",
  },
};

export const pictures: Landing["pictures"] = {
  title: "Misma persona, mismas imágenes.",
  lead: "Tres imágenes pequeñas te representan. Quien te paga con Mergen ve las mismas tres.",
  body: "Si cambias de billetera, se quedan. Si otra persona recibe el número, cambian. Mergen puede avisar entonces a quien ya te pagó.",
  note: "Stellar, la red de pagos, las saca al azar. Nadie las elige, ni siquiera nosotros.",
  figure: {
    label: "Ilustración",
    question: "¿Quién tiene el número?",
    you: "Tú tienes el número",
    other: "Otra persona recibe el número",
    payerPhone: "El teléfono de quien paga",
    yourPhone: "Tu teléfono",
    otherPhone: "El teléfono de otra persona",
    to: "Para",
    lastTime: "La última vez",
    now: "Ahora",
    same: "La misma persona",
    different: "No es la misma persona",
    sent: "Enviado",
    received: "Recibido",
    nothingSent: "No se envió nada.",
    nothingArrived: "No llegó nada.",
  },
};

export const ownNumber: Landing["ownNumber"] = {
  title: "Usa tu propio número.",
  lead: "Telegram dice que es tuyo. Lo comprueba un programa en Stellar que nadie puede cambiar.",
  body: "Así no tienes que creernos a nosotros.",
  note: "Es nuevo, y un ensayo en la red de prueba. Aún confías en Telegram, y en nuestra página mientras vinculas. Ningún experto externo lo ha revisado todavía.",
  figure: {
    title: "¿Quién recibe tu número al vincularlo?",
    yours: "Tu número",
    parties: {
      telegram: {
        name: "Telegram",
        does: "Dice que el número es tuyo.",
        number: "Ya lo tiene",
      },
      device: {
        name: "Tu dispositivo",
        does: "Le muestra a Stellar que es cierto.",
        number: "Lo guarda",
      },
      stellar: {
        name: "Stellar",
        does: "Lo comprueba y vincula el número a tu billetera.",
        number: "No lo recibe",
      },
      mergen: {
        name: "Mergen",
        does: "Nadie le pregunta de quién es el número.",
        number: "No lo recibe",
      },
    },
  },
};

export const monthly: Landing["monthly"] = {
  title: "Prográmalo una vez.",
  lead: "Envía el mismo monto cada mes, hasta cinco veces más. El pago sigue a la persona a su billetera nueva.",
  body: "Iniciamos cada pago a más tardar un día después de su fecha. Si el número no está vinculado entonces, espera hasta un mes. Si la persona lo desactiva, se detiene.",
  note: "El dinero se queda en tu billetera hasta cada pago.",
  figure: {
    title: "Cada mes",
    month: "Mes",
    first: "Billetera 1",
    next: "Billetera 2",
    months: ["Enero", "Febrero", "Marzo", "Abril", "Mayo"],
    moved: "Cambia de billetera",
    off: "Desactiva el número",
    nothingSent: "No se envía nada",
  },
};

export const compare: Landing["compare"] = {
  title: "En qué es distinto.",
  lead: "Cada forma de cobrar es buena para algo.",
  choose: "Comparar con",
  ways: [
    { id: "address", name: "Una dirección de billetera" },
    { id: "username", name: "Un nombre de usuario en una app" },
    { id: "link", name: "Un enlace de pago" },
  ],
  mergen: "Un número con Mergen",
  rows: [
    {
      id: "payer",
      question: "Quién puede pagarle",
      address: "Cualquier billetera Stellar",
      username: "Personas en la misma app",
      link: "Una sola persona, desde la app que lo creó",
      mergen: "Muchas billeteras Stellar",
    },
    {
      id: "change",
      question: "Si cambias de billetera",
      address: "Pueden seguir pagando a la anterior",
      username: "Se queda en esa app",
      link: "Cada enlace es un solo pago",
      mergen: "Sigue igual",
    },
    {
      id: "approved",
      question: "Un pago aprobado antes del cambio",
      address: "Va a la billetera anterior",
      username: "Depende de la app",
      link: "Lo abres con la billetera nueva",
      mergen: "Un pago con Mergen se detiene, si ya moviste el número",
    },
    {
      id: "off",
      question: "¿Puedes desactivarlo?",
      address: "No",
      username: "Depende de la app",
      link: "Solo hasta que se abre",
      mergen: "Sí, en cualquier momento",
    },
    {
      id: "needs",
      question: "Qué necesitas para cobrar",
      address: "Una billetera",
      username: "La misma app que quien paga",
      link: "Solo un navegador",
      mergen: "Una billetera Stellar",
    },
    {
      id: "best",
      question: "Ideal para",
      address: "Mover tu propio dinero",
      username: "Amigos que usan la misma app",
      link: "Un pago a alguien sin billetera",
      mergen: "Cobrar una y otra vez",
    },
  ],
};

export const mainnet: Landing["mainnet"] = {
  heroLink: "También en la red principal de Stellar",
  title: "En la red principal de Stellar, con dinero real.",
  lead: "Allí vinculamos un número inventado y le pagamos. Con otro, Stellar rechazó un pago a la billetera anterior. Todo lo de arriba está en la red de prueba, con dinero de prueba.",
  note: "El número no es de nadie. Cualquiera puede revisar cada paso en Stellar.",
  figure: {
    label: "Un vínculo real en la red principal de Stellar",
    linkedSince: "Vinculado",
    pictures: "Sus tres imágenes",
    picturesHint: "Stellar las sacó al azar para su dueño. Quien paga ve las mismas tres.",
  },
  steps: {
    title: "Lo que pasó allí",
    linked: "El número se vinculó a una billetera.",
    paid: "Una billetera Stellar común le pagó.",
    moved: "Un segundo número inventado pasó a otra billetera.",
    refusedAfterMove: "Un pago aprobado antes del cambio intentó pasar.",
    turnedOff: "Luego ese número se desactivó.",
    refusedAfterTurnOff: "Un pago aprobado antes de eso intentó pasar.",
    refused: "Stellar lo rechazó. No se envió nada.",
    view: "Ver en Stellar",
  },
};

export const partners: Landing["partners"] = {
  title: "Adónde puede llegar Mergen.",
  lead: "Tres ejemplos para quienes crean apps. Dos de ellos usan el servicio de otra empresa.",
  approvals: {
    title: "Un pago que aprueban dos personas",
    body: "Una persona aprueba un pago el lunes, y otra, el miércoles. El martes el proveedor cambia de billetera y se lleva su número. Un pago común iría a la billetera anterior. Este se detiene, y la empresa conserva su dinero.",
    status:
      "Ya funciona en la red de prueba de Stellar, con dinero de prueba. En el ejemplo, los días pasan de una vez. Aún no está en la app.",
    figure: {
      title: "Un pago, tres días",
      monday: "Lunes",
      tuesday: "Martes",
      wednesday: "Miércoles",
      first: "Una persona lo aprueba.",
      moved: "El proveedor cambia de billetera.",
      second: "Una segunda persona lo aprueba.",
      stopped: "Se detiene. La empresa conserva su dinero.",
    },
  },
  gaian: {
    title: "Paga con el código QR de una tienda",
    body: "Con lo que cobras puedes pagar con QR en una tienda de Brasil. Gaian confirma quién eres y paga a la tienda en moneda local.",
    status:
      "Ya funciona en el entorno de pruebas de Gaian. El dinero y la tienda no son reales. Aún no está en la app.",
  },
  fystack: {
    title: "Paga a tu equipo desde la billetera de la empresa",
    body: "Una empresa guarda su dinero en Fystack, donde una persona aprueba cada pago. Mergen encuentra la billetera de cada número y Fystack le envía un pago común. Después de la aprobación, nadie vuelve a consultar el número.",
    status:
      "Ya funciona en el entorno de pruebas de Fystack, con dinero de prueba. Aún no está en la app.",
  },
  example: "Ver el ejemplo",
  view: "Ver en Stellar",
};

export const privacy: Landing["privacy"] = {
  title: "Privado, y lo desactivas cuando quieras.",
  points: [
    "El historial público de Stellar muestra montos y notas, pero nunca tu número.",
    "Cuando vinculas tu propio número, lo confirma Telegram. Nuestros servidores no lo reciben.",
    "Con tu billetera puedes desactivar el vínculo en cualquier momento.",
  ],
  more: "Mira qué guarda Mergen",
  image: {
    src: "/assets/landing/privacy.webp",
    alt: "Una tarjeta de número en blanco, unida a una billetera por un hilo fino.",
  },
};

export const developers: Landing["developers"] = {
  line: "¿Estás creando una app? También puede pagar a números de teléfono.",
  link: "Lee la guía",
};

export const closing: Landing["closing"] = {
  title: "Consigue un número y cobra con él.",
  primary: "Probar la demo",
  image: {
    src: "/assets/landing/closing.webp",
    alt: "Un hilo fino que une un número de teléfono con una billetera.",
  },
};
