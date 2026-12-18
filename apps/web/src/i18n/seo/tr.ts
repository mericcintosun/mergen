/**
 * What search results, browser tabs and link previews say about each page, in Turkish.
 * ./en.ts has the same in English and explains the rules.
 */
import type { SeoWords } from "./en.ts";

export const seo: SeoWords = {
  siteName: "Mergen",
  tagline: "Stellar cüzdanından bir telefon numarasına para gönder.",
  imageAlt: "Mergen: zaten kullandığın Stellar cüzdanından bir telefon numarasına para gönder.",
  pages: {
    home: {
      title: "Mergen: Stellar cüzdanından telefon numarasına para gönder",
      description:
        "Zaten kullandığın Stellar cüzdanından bir telefon numarasına para gönder. Test parasıyla ücretsiz dene, kayıt yok.",
    },
    howItWorks: {
      title: "Nasıl çalışır · Mergen",
      description:
        "Mergen bir telefon numarasını Stellar cüzdanına nasıl bağlar? İnsanlar sana numaranla para göndersin, cüzdan değiştirsen de numaran kalsın.",
    },
    privacy: {
      title: "Gizlilik · Mergen",
      description:
        "Mergen neyi saklar, neyi asla saklamaz ve bu denemede henüz gerçek olmayan ne? Sade sözlerle gizlilik.",
    },
    app: {
      title: "Mergen",
      description: "Mergen’i uydurma bir numara ve test parasıyla dene. Kayıt yok.",
    },
    notFound: {
      title: "Sayfa bulunamadı · Mergen",
      description: "Böyle bir sayfa yok.",
    },
  },
};
