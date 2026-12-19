/** The words around every site page, in Spanish. See ../../en/site/shell.ts. */
import type { SiteWords } from "../../words";

export const shell: SiteWords["shell"] = {
  skipLink: "Saltar al contenido",
  homeLabel: "Inicio de Mergen",
  nav: {
    label: "Principal",
    howItWorks: "Cómo funciona",
    privacy: "Privacidad",
    tryDemo: "Probar la demo",
  },
  menu: {
    open: "Abrir el menú",
    close: "Cerrar el menú",
    title: "Menú",
    description: "Páginas de este sitio",
  },
  footer: {
    label: "Pie de página",
    line: "Una demo en la red de prueba de Stellar",
    x: "Mergen en X",
  },
  error: {
    title: "Algo salió mal",
    body: "Esta página no cargó. Vuelve a cargarla para intentar de nuevo.",
    reload: "Volver a cargar",
    home: "Ir al inicio",
  },
  notFound: {
    title: "No hay nada vinculado a esta página.",
    body: "Puede que la página se haya movido o que el enlace tenga un error.",
    home: "Volver al inicio",
    demo: "Probar la demo",
  },
};
