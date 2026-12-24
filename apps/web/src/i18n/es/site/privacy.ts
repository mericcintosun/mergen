/** The words of /es/privacy. See ../../en/site/privacy.ts for the rules. */
import type { SiteWords } from "../../words";

export const privacy: SiteWords["privacy"] = {
  title: "Privacidad, en palabras simples",
  lead: "Qué guarda Mergen, qué nunca guarda y qué no es real todavía.",

  keeps: {
    title: "Qué guarda Mergen",
    body: "Un solo vínculo entre tu número y tu billetera. Tu número se vuelve ilegible antes de guardarse. Un número inventado queda vinculado 7 días; el tuyo, 30. Uno de práctica, o el tuyo en una billetera de prueba rápida, 1.",
    card: {
      label: "Dura 1, 7 o 30 días",
      number: "Tu número, ilegible",
      wallet: "A qué billetera paga",
    },
  },

  never: {
    title: "Qué nunca guarda Mergen",
    body: "Mergen no te pide tu nombre ni tus contactos. Tu número nunca aparece en la barra de direcciones. Cuando vinculas tu propio número, nuestros servidores no lo reciben.",
    card: {
      label: "Nunca se guarda",
      items: ["Tu nombre", "Tus contactos", "Una lista de números"],
    },
  },

  device: {
    title: "Qué se queda en tu dispositivo",
    body: "Una billetera creada aquí se abre con tu huella o tu rostro. Tu número y a quién le pagaste se guardan con ella, bloqueados igual. Al cerrar la página se bloquea, y al abrirla de nuevo vuelve.",
    note: "Algunos dispositivos aún no pueden hacer esto. Reciben una billetera para una sola visita, que desaparece al cerrar la página.",
    figure: {
      tab: "Mergen",
      wallet: "Tu billetera",
      closed: "Pestaña cerrada",
      close: "Cerrar esta pestaña",
      locked: "Bloqueada, no perdida.",
      reopen: "Abrirla de nuevo",
      caption: "Pruébalo: cierra la pestaña.",
    },
  },

  everyone: {
    title: "Qué puede ver cualquiera",
    body: "La red de prueba de Stellar es pública. Cualquiera puede ver qué billetera le pagó a cuál, cuánto y la nota. Los números de teléfono nunca se muestran ahí. Aun así, quien sabe el tuyo puede encontrar tu billetera.",
    note: "Ese historial queda también después de que un vínculo termina, hasta que Stellar reinicia su red de prueba. Si vinculas tu propio número, ahí queda la confirmación de Telegram, sin el número. Con ella, Telegram podría descubrir cuál es tu billetera. Mergen también podría, probando todos los números posibles, o cuando otra billetera nos pregunta adónde lleva el tuyo.",
  },

  notReal: {
    title: "Qué no es real todavía",
    items: [
      "El dinero es de prueba. No tiene valor.",
      "Los números de la demo son inventados.",
      "El vínculo se guarda en la red de prueba de Stellar, no en la real.",
      "Ocultar tu número y demostrar que es tuyo es un trabajo nuevo. Ningún experto externo lo ha revisado todavía. Es un ensayo, no es para dinero real.",
      "En diciembre de 2026, expertos advirtieron que las matemáticas detrás de esta comprobación ya deben considerarse inseguras. Hasta ahora nadie ha mostrado en público cómo romperlas. Quien las rompa podría vincular un número que no es suyo, si todavía no está vinculado.",
    ],
  },

  questions: {
    title: "Preguntas",
    body: "¿Qué sale de tu dispositivo? ¿En quién tienes que confiar? Las respuestas están en la página Cómo funciona.",
    link: "Lee las respuestas",
  },
};
