/** The words of /tr/privacy. See ../../en/site/privacy.ts for the rules. */
import type { SiteWords } from "../../words";

export const privacy: SiteWords["privacy"] = {
  title: "Sade sözlerle gizlilik",
  lead: "Mergen neyi saklar, neyi asla saklamaz ve henüz gerçek olmayan ne.",

  keeps: {
    title: "Mergen neyi saklar",
    body: "Numaranla cüzdanın arasındaki tek bir bağlantıyı. Numaran saklanmadan önce karıştırılır. Uydurma numara 7 gün bağlı kalır, kendi numaran 30 gün. Prova numarası ve hızlı test cüzdanındaki kendi numaran 1 gün kalır.",
    card: {
      label: "1, 7 ya da 30 gün sürer",
      number: "Numaran, karıştırılmış hâlde",
      wallet: "Hangi cüzdana gittiği",
    },
  },

  never: {
    title: "Mergen neyi asla saklamaz",
    body: "Mergen adını ya da rehberini sormaz. Numaran adres çubuğunda hiç görünmez. Kendi numaranı bağladığında, numaran sunucularımıza gelmez.",
    card: {
      label: "Asla saklanmaz",
      items: ["Adın", "Rehberin", "Numaraların listesi"],
    },
  },

  device: {
    title: "Cihazında ne kalır",
    body: "Burada oluşturduğun cüzdan parmak izin ya da yüzünle açılır. Numaran ve kimlere para gönderdiğin de onunla birlikte, aynı şekilde kilitli durur. Sayfayı kapatınca kilitlenir, tekrar açınca geri gelir.",
    note: "Az sayıda cihaz bunu henüz yapamıyor. Onlara tek ziyaretlik bir cüzdan verilir, sayfa kapanınca silinir.",
    figure: {
      tab: "Mergen",
      wallet: "Cüzdanın",
      closed: "Sekme kapandı",
      close: "Bu sekmeyi kapat",
      locked: "Kilitli, silinmedi.",
      reopen: "Tekrar aç",
      caption: "Dene: sekmeyi kapat.",
    },
  },

  everyone: {
    title: "Herkes neyi görebilir",
    body: "Stellar’ın test ağı herkese açıktır. Hangi cüzdanın hangisine, ne kadar ve hangi notla gönderdiğini herkes görebilir. Telefon numaraları orada hiç görünmez. Yine de seninkini bilen biri cüzdanını bulabilir.",
    note: "Bu kayıt, bağlantı bittikten sonra da kalır. Stellar test ağını sıfırlayınca silinir. Kendi numaranı bağlarsan Telegram’ın onayı da orada durur, numaran durmaz. Telegram buna bakıp hangi cüzdanın senin olduğunu bulabilir. Mergen de bulabilir: olası bütün numaraları deneyerek ya da başka bir cüzdan bize numaranın nereye gittiğini sorunca.",
  },

  notReal: {
    title: "Henüz gerçek olmayan ne",
    items: [
      "Para test parasıdır. Değeri yoktur.",
      "Deneme numaraları uydurmadır.",
      "Bağlantı Stellar’ın gerçek ağında değil, test ağında saklanır.",
      "Numaranı gizleme ve senin olduğunu kanıtlama yöntemi yeni. Dışarıdan bir uzman henüz incelemedi. Şimdilik deneme aşamasında, gerçek para için değil.",
      "Aralık 2026’da uzmanlar, bu kontrolün dayandığı matematiğin artık güvensiz sayılması gerektiği konusunda uyardı. Şimdiye kadar onu kırdığını açıkça gösteren olmadı. Onu kıran biri, henüz bağlı olmayan ve kendisine ait olmayan bir numarayı bağlayabilir.",
    ],
  },

  questions: {
    title: "Sorular",
    body: "Cihazından ne çıkar? Kime güvenmen gerekir? Cevapları Nasıl çalışır sayfasında.",
    link: "Cevapları oku",
  },
};
