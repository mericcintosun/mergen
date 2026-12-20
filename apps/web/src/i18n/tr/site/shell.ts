/** The words around every site page, in Turkish. See ../../en/site/shell.ts. */
import type { SiteWords } from "../../words";

export const shell: SiteWords["shell"] = {
  skipLink: "İçeriğe geç",
  homeLabel: "Mergen ana sayfası",
  nav: {
    label: "Ana menü",
    howItWorks: "Nasıl çalışır",
    privacy: "Gizlilik",
    tryDemo: "Dene",
  },
  menu: {
    open: "Menüyü aç",
    close: "Menüyü kapat",
    title: "Menü",
    description: "Bu sitenin sayfaları",
  },
  footer: {
    label: "Alt menü",
    line: "Stellar test ağında bir deneme",
    x: "X’te Mergen",
  },
  error: {
    title: "Bir şeyler ters gitti",
    body: "Bu sayfa yüklenmedi. Yeniden yükleyip tekrar dene.",
    reload: "Yeniden yükle",
    home: "Ana sayfaya git",
  },
  notFound: {
    title: "Bu sayfaya bağlı bir şey yok.",
    body: "Sayfa taşınmış olabilir ya da bağlantıda bir yazım hatası var.",
    home: "Ana sayfaya dön",
    demo: "Dene",
  },
};
