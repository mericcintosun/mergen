/** The words of /es/how-it-works. See ../../en/site/how-it-works.ts for the rules. */
import type { SiteWords } from "../../words";

export const howItWorks: SiteWords["howItWorks"] = {
  title: "Cómo funciona Mergen",
  lead: "Tu número de teléfono se vuelve una forma de cobrar. Cuatro pasos, sin direcciones largas.",

  steps: [
    {
      id: "wallet",
      title: "Empieza con una billetera",
      body: "Crea una aquí con tu huella o tu rostro. O usa la billetera Stellar que ya tienes.",
      note: "No hay nada que anotar. Tu dispositivo abre la billetera por ti.",
    },
    {
      id: "number",
      title: "Consigue un número",
      body: "Mergen vincula un número de teléfono a tu billetera.",
      note: "En la demo el número es inventado y el vínculo dura 7 días.",
    },
    {
      id: "paid",
      title: "Recibe pagos",
      body: "La gente paga al número desde la billetera que ya usa. El dinero llega a la tuya.",
    },
    {
      id: "change",
      title: "Cambia de billetera o desactívalo",
      body: "Mueve el número a una billetera nueva y la gente sigue pagando al mismo número. O desactívalo con solo deslizar.",
    },
  ],

  figures: {
    replay: "Reproducir de nuevo",
    yourWallet: "Tu billetera",
    firstWallet: "Billetera 1",
    newWallet: "Billetera 2",
    makeWallet: "Crear una billetera",
    touch: "Huella o rostro",
    ready: "Tu billetera está lista",
    received: "Recibido",
    justNow: "ahora mismo",
    choose: "¿Qué quieres hacer?",
    change: "Cambiar",
    off: "Desactivar",
    moved: "Mismo número, billetera nueva.",
    unlinked: "Desactivado. Este número ya no lleva a ninguna billetera.",
  },

  faqTitle: "Preguntas",

  faq: [
    {
      q: "¿Es dinero real?",
      a: "No. La demo usa dinero de prueba, que no tiene valor. Nada de lo que hagas aquí cuesta dinero.",
    },
    {
      q: "¿Necesito una billetera nueva?",
      a: "No. Puedes vincular la billetera Stellar que ya tienes. Si no tienes una, crea una aquí con tu huella o tu rostro.",
    },
    {
      q: "¿Qué son las tres imágenes?",
      a: "Representan a la persona detrás de un número. Tú y quien te paga ven las mismas tres. Se quedan cuando cambias de billetera. Cambian cuando otra persona recibe el número.",
    },
    {
      q: "¿En qué se diferencia de un enlace de pago o un nombre de usuario?",
      a: "Un enlace lleva un solo pago, incluso a alguien sin billetera. Un nombre de usuario funciona dentro de una app. Un número funciona desde las billeteras que la gente ya tiene. Sigue igual cuando cambias la tuya.",
    },
    {
      q: "¿Qué pasa si pierdo mi teléfono o borro la billetera?",
      a: "Tu dispositivo guarda la billetera como una passkey. Muchos dispositivos copian las passkeys a tu próximo teléfono por sí solos. Si borras la passkey, la billetera desaparece. Nadie puede recuperarla. El vínculo con tu número termina solo después de 7 días.",
    },
    {
      q: "¿Puedo usar mi número real?",
      a: "La demo te da un número inventado. Donde está activado, puedes confirmar uno real con Telegram. Mergen comprueba tu número y no lo guarda.",
    },
    {
      q: "¿Otra persona puede quedarse con mi número?",
      a: "No mientras esté vinculado a tu billetera. Cuando un vínculo termina, el número puede pasar a otra persona. Entonces las imágenes cambian y los pagos para ti se detienen.",
    },
    {
      q: "¿Quién puede ver mi número?",
      a: "Mergen nunca publica listas de números, y el historial público de Stellar no los muestra. Sí muestra billeteras, montos y notas, a cualquiera.",
    },
    {
      q: "¿Qué pasa cuando lo desactivo?",
      a: "El número no lleva a ninguna billetera. Quien le pague con Mergen recibe ese aviso, y no se envía nada. El dinero que ya recibiste se queda en tu billetera.",
    },
    {
      q: "¿Qué no es real todavía en esta demo?",
      a: "El dinero es de prueba y los números de la demo son inventados. Tu vínculo se guarda en la red de prueba de Stellar, no en la real.",
    },
  ],

  closing: {
    title: "Pruébalo por tu cuenta",
    body: "Consigue un número, recibe un pago y luego cambia de billetera o desactívalo.",
    cta: "Probar la demo",
  },
};
