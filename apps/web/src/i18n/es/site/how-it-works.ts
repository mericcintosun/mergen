/** The words of /es/how-it-works. See ../../en/site/how-it-works.ts for the rules. */
import type { SiteWords } from "../../words";

export const howItWorks: SiteWords["howItWorks"] = {
  title: "Cómo funciona Mergen",
  lead: "Tu número de teléfono se vuelve una forma de cobrar en Stellar, una red pública de pagos. Cuatro pasos, sin direcciones largas.",

  steps: [
    {
      id: "wallet",
      title: "Empieza con una billetera",
      body: "Crea una aquí con tu huella o tu rostro. O vincula la billetera Stellar que ya tienes, si funciona con Mergen.",
      note: "No hay nada que anotar. Tu dispositivo abre la billetera por ti.",
    },
    {
      id: "number",
      title: "Consigue un número",
      body: "Vincula un número de teléfono a tu billetera. Usa uno inventado o el tuyo.",
      note: "Un número inventado queda vinculado 7 días, y el tuyo, 30, cuando Telegram confirma que es tuyo. Puedes conservar los dos más tiempo. Un número de práctica dura 1 día, igual que el tuyo en una billetera de prueba rápida.",
    },
    {
      id: "paid",
      title: "Recibe pagos",
      body: "La gente paga al número. Muchos pueden hacerlo desde la billetera que ya usan. El dinero llega a la tuya.",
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
      a: "No, si tienes Varial, Rabet, Hana u OneKey en este navegador: puedes vincular esa. Si no, crea una aquí con tu huella o tu rostro.",
    },
    {
      q: "¿Puedo pasar el dinero a mi banco?",
      a: "No en esta demo. El dinero es de prueba y no hay forma de pasarlo a un banco. Lo que te envían está en tu propia billetera. Mergen no lo guarda.",
    },
    {
      q: "¿Qué son las tres imágenes?",
      a: "Representan a la persona detrás de un número. Tú y quien te paga con Mergen ven las mismas tres. Se quedan cuando cambias de billetera. Cambian cuando otra persona recibe el número.",
    },
    {
      q: "¿En qué se diferencia de un enlace de pago o un nombre de usuario?",
      a: "Un enlace lleva un solo pago, incluso a alguien sin billetera. Un nombre de usuario funciona dentro de una app. Un número funciona desde muchas de las billeteras que la gente ya tiene. Sigue igual cuando cambias la tuya. Un nombre como dani.xlm también puede llevar a una billetera nueva. Pero un pago aprobado antes sigue llegando a la anterior.",
    },
    {
      q: "Le pago a mucha gente. ¿Me sirve?",
      a: "La app paga a una persona a la vez. Para una lista hay un ejemplo para desarrolladores, con dinero de prueba. Lee la lista y paga a cada número. Si un número pasó a otra persona desde la última vez, a ese no le paga.",
    },
    {
      q: "¿Qué pasa si pierdo mi teléfono o borro la billetera?",
      a: "Tu dispositivo guarda la billetera. Muchos dispositivos la copian solos a tu próximo teléfono. Si la borras del dispositivo, la billetera desaparece. Nadie puede recuperarla. Después, el vínculo con tu número termina por sí solo. Tarda hasta 7 días, o 30 si es tu propio número. Hasta entonces, el dinero enviado a tu número sigue llegando a la billetera perdida.",
    },
    {
      q: "¿Puedo usar mi número real?",
      a: "Sí, como ensayo en la red de prueba. Entras con Telegram, que confirma que el número es tuyo. Luego tu dispositivo le demuestra a Stellar que es cierto, sin mostrar el número. El vínculo dura 30 días, o 1 en una billetera de prueba rápida, porque los números cambian de dueño. Para conservar tu número más tiempo, entras de nuevo. ¿Solo estás mirando? La app tiene un acceso de práctica, con un número inventado.",
    },
    {
      q: "¿Tengo que confiar en Mergen?",
      a: "En parte. Que tu propio número es tuyo lo confirma Telegram. Un programa en Stellar lo comprueba, y nosotros no podemos cambiar lo que decide. Una vez vinculado, nadie puede moverlo sin ti. Pero lo vinculas en nuestra página, y esa página tiene que ser honesta. La comprobación es nueva y ningún experto externo la ha revisado. En diciembre de 2026, expertos advirtieron que las matemáticas detrás de ella ya deben considerarse inseguras. Por eso es un ensayo, no es para dinero real. Con los números inventados confías en nuestra palabra.",
    },
    {
      q: "¿Qué sale de mi dispositivo cuando vinculo mi propio número?",
      a: "Telegram se entera de que usas Mergen. Tu número ya lo tiene. Nuestros servidores no reciben el número. En Stellar, cualquiera puede ver tu billetera, la confirmación de Telegram y tu número en forma ilegible. Con eso, Telegram podría descubrir cuál es tu billetera. Mergen también podría, probando todos los números posibles, o cuando otra billetera nos pregunta adónde lleva el tuyo.",
    },
    {
      q: "¿Otra persona puede quedarse con mi número?",
      a: "No mientras esté vinculado a tu billetera. Cuando un vínculo termina, el número puede pasar a otra persona. Entonces las imágenes cambian, quien paga lo nota, y los pagos mensuales para ti se detienen.",
    },
    {
      q: "¿Quién puede ver mi número?",
      a: "Mergen nunca publica listas de números, y el historial público de Stellar no los muestra. Sí muestra billeteras, montos y notas, a cualquiera. Quien sabe tu número puede encontrar tu billetera.",
    },
    {
      q: "¿Qué pasa cuando lo desactivo?",
      a: "El número no lleva a ninguna billetera. Quien le pague con Mergen recibe ese aviso, y no se envía nada. El dinero que ya recibiste se queda en tu billetera.",
    },
    {
      q: "¿Qué no es real todavía en esta demo?",
      a: "El dinero es de prueba y los números de la demo son inventados. Tu vínculo se guarda en la red de prueba de Stellar, no en la real. Tu propio número funciona ahí solo como ensayo.",
    },
  ],

  closing: {
    title: "Pruébalo por tu cuenta",
    body: "Consigue un número, recibe un pago y luego cambia de billetera o desactívalo.",
    cta: "Probar la demo",
  },
};
