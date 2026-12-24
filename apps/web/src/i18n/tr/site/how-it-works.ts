/** The words of /tr/how-it-works. See ../../en/site/how-it-works.ts for the rules. */
import type { SiteWords } from "../../words";

export const howItWorks: SiteWords["howItWorks"] = {
  title: "Mergen nasıl çalışır",
  lead: "Telefon numaran, para almanın bir yoluna dönüşür. Mergen, herkese açık bir ödeme ağı olan Stellar’da çalışır. Dört adım, uzun adresler yok.",

  steps: [
    {
      id: "wallet",
      title: "Bir cüzdanla başla",
      body: "Parmak izin ya da yüzünle burada bir tane oluştur. Ya da Mergen’le çalışıyorsa, zaten kullandığın Stellar cüzdanını bağla.",
      note: "Bir yere yazman gereken bir şey yok. Cüzdanı cihazın açar.",
    },
    {
      id: "number",
      title: "Bir numara al",
      body: "Cüzdanına bir telefon numarası bağla. Uydurma bir numara al ya da kendininkini kullan.",
      note: "Uydurma numara 7 gün bağlı kalır. Kendi numaran, Telegram senin olduğunu onaylayınca 30 gün kalır. İkisini de uzatabilirsin. Prova numarası 1 gün kalır, hızlı test cüzdanındaki kendi numaran da.",
    },
    {
      id: "paid",
      title: "Para al",
      body: "İnsanlar numaraya gönderir. Birçoğu bunu zaten kullandığı cüzdandan yapabilir. Para senin cüzdanına gelir.",
    },
    {
      id: "change",
      title: "Cüzdan değiştir ya da numaranı kapat",
      body: "Numaranı yeni bir cüzdana taşı, insanlar aynı numaraya göndermeye devam etsin. Ya da tek bir kaydırmayla kapat.",
    },
  ],

  figures: {
    replay: "Tekrar oynat",
    yourWallet: "Cüzdanın",
    firstWallet: "İlk cüzdan",
    newWallet: "Yeni cüzdan",
    makeWallet: "Cüzdan oluştur",
    touch: "Parmak izi ya da yüz",
    ready: "Cüzdanın hazır",
    received: "Gelen",
    justNow: "az önce",
    choose: "Ne yapmak istersin?",
    change: "Cüzdan değiştir",
    off: "Numarayı kapat",
    moved: "Numara aynı, cüzdan yeni.",
    unlinked: "Kapatıldı. Bu numara artık hiçbir cüzdana gitmiyor.",
  },

  faqTitle: "Sorular",

  faq: [
    {
      q: "Bu gerçek para mı?",
      a: "Hayır. Denemede hiçbir değeri olmayan test parası kullanılır. Burada yaptığın hiçbir şey ücretli değil.",
    },
    {
      q: "Yeni bir cüzdana ihtiyacım var mı?",
      a: "Bu tarayıcıda Varial, Rabet, Hana ya da OneKey varsa hayır, onu bağlayabilirsin. Yoksa burada parmak izin ya da yüzünle bir cüzdan oluştur.",
    },
    {
      q: "Parayı bankama aktarabilir miyim?",
      a: "Bu denemede hayır. Para test parası, bankaya aktarmanın da bir yolu yok. Sana gönderilen para Mergen’de değil, kendi cüzdanında durur.",
    },
    {
      q: "Üç resim ne işe yarıyor?",
      a: "Bir numaranın arkasındaki kişiyi temsil ederler. Sen de sana Mergen’le para gönderen kişi de aynı üçünü görürsünüz. Cüzdan değiştirince aynı kalırlar. Numara başkasına geçince değişirler.",
    },
    {
      q: "Bunun para bağlantısından ya da kullanıcı adından farkı ne?",
      a: "Bağlantı tek bir gönderim taşır, cüzdanı olmayan birine bile. Kullanıcı adı tek bir uygulamanın içinde çalışır. Numara ise insanların zaten kullandığı birçok cüzdandan çalışır. Sen cüzdan değiştirince de aynı kalır. dani.xlm gibi bir ad da yeni cüzdana yönlendirilebilir. Ama daha önce onaylanan bir gönderim yine eskisine gider.",
    },
    {
      q: "Çok kişiye ödeme yapıyorum. Kullanabilir miyim?",
      a: "Uygulama her seferinde tek bir kişiye gönderir. Liste için geliştiricilere bir örnek var, test parasıyla çalışır. Listeyi okur ve her numaraya para gönderir. Bir numara son gönderimden beri başkasına geçmişse ona göndermez.",
    },
    {
      q: "Telefonumu kaybedersem ya da cüzdanı silersem ne olur?",
      a: "Cüzdanını cihazın bir geçiş kaydı (passkey) olarak saklar. Birçok cihaz bunları yeni telefonuna kendiliğinden taşır. Kaydı silersen cüzdan gider ve kimse geri getiremez. Numaranın bağlantısı da kendiliğinden biter. Bu en çok 7 gün sürer, kendi numaransa 30 gün. O zamana kadar numarana gönderilen para yine kaybolan cüzdana gider.",
    },
    {
      q: "Gerçek numaramı kullanabilir miyim?",
      a: "Evet, test ağında ve deneme olarak. Telegram ile giriş yaparsın, numaranın senin olduğunu o onaylar. Sonra cihazın bunun doğru olduğunu Stellar’a kanıtlar, numarayı göstermeden. Bağlantı 30 gün sürer, hızlı test cüzdanında 1 gün, çünkü numaralar el değiştirir. Süreyi uzatmak için yeniden giriş yaparsın. Önce denemek ister misin? Uygulamada uydurma bir numarayla prova girişi de var.",
    },
    {
      q: "Mergen’e güvenmem gerekiyor mu?",
      a: "Kısmen. Kendi numaranın senin olduğunu Telegram onaylar. Bunu Stellar’daki bir program kontrol eder ve biz onun kararını değiştiremeyiz. Bağlandıktan sonra onu sen olmadan kimse taşıyamaz. Ama numaranı bizim sayfamızda bağlarsın ve o sayfanın dürüst olması gerekir. Bu kontrol yeni ve dışarıdan hiçbir uzman incelemedi. Aralık 2026’da uzmanlar, bu kontrolün dayandığı matematiğin artık güvensiz sayılması gerektiği konusunda uyardı. Bu yüzden şimdilik deneme aşamasında, gerçek para için değil. Uydurma numaralarda bizim sözümüze güvenirsin.",
    },
    {
      q: "Kendi numaramı bağlarken cihazımdan ne çıkar?",
      a: "Telegram, Mergen kullandığını öğrenir. Numaran onda zaten var. Numaran bizim sunucularımıza gelmez. Stellar’da cüzdanını, Telegram’ın onayını ve numaranın karıştırılmış hâlini herkes görebilir. Telegram bunlara bakıp hangi cüzdanın senin olduğunu bulabilir. Mergen de bulabilir: olası bütün numaraları deneyerek ya da başka bir cüzdan bize numaranın nereye gittiğini sorunca.",
    },
    {
      q: "Numaramı başkası alabilir mi?",
      a: "Cüzdanına bağlı olduğu sürece hayır. Bağlantı bittikten sonra numara başkasına geçebilir. O zaman resimler değişir, gönderen bunu görebilir ve sana her ay gelen para durur.",
    },
    {
      q: "Numaramı kim görebilir?",
      a: "Mergen numaraları hiçbir yerde listelemez, Stellar’ın herkese açık kaydı da göstermez. O kayıt cüzdanları, tutarları ve notları herkese gösterir. Numaranı bilen biri cüzdanını bulabilir.",
    },
    {
      q: "Kapatınca ne olur?",
      a: "Numara hiçbir cüzdana gitmez. Mergen ile göndermeye çalışan kişiye bu söylenir ve para gönderilmez. Sana gelmiş olan para cüzdanında kalır.",
    },
    {
      q: "Bu denemede henüz gerçek olmayan ne var?",
      a: "Para test parası, deneme numaraları uydurma. Bağlantın Stellar’ın gerçek ağında değil, test ağında saklanır. Kendi numaran da orada yalnızca deneme olarak çalışır.",
    },
  ],

  closing: {
    title: "Kendin gör",
    body: "Bir numara al, para al, sonra cüzdan değiştir ya da numaranı kapat.",
    cta: "Dene",
  },
};
