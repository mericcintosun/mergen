/** The words of the landing page, in Turkish. See ../../en/site/landing.ts for the rules. */
import type { SiteWords } from "../../words";

type Landing = SiteWords["landing"];

export const hero: Landing["hero"] = {
  title: "Telefon numaranla para al, cüzdan değiştirsen bile.",
  lead: "Adres değil, numaranı ver. Onu yeni cüzdanına taşıdığında, Mergen’le gönderilen para eskisine gidemez.",
  primary: "Dene",
  secondary: "Nasıl çalışır",
  note: "Test parasıyla ücretsiz bir deneme. Kayıt yok.",
};

export const heroDemo: Landing["heroDemo"] = {
  label: "Örnek",
  replay: "Tekrar oynat",
  region: "Örnek: bir telefon numarası bir Stellar cüzdanına ulaşıyor",
  keypad: { group: "Tuşlar", backspace: "Rakam sil", clear: "Temizle" },
  prompt: "Son üç rakamı yaz.",
  linked: "Bir cüzdana bağlı",
  wallet: "Stellar cüzdanı",
  walletShort: "Cüzdan",
};

export const film: Landing["film"] = {
  label: "Uygulamanın kullanımını gösteren kısa bir film",
  play: "Filmi oynat",
  pause: "Filmi durdur",
  caption: "Uygulama, uydurma bir numara ve test parasıyla kullanılırken.",
  longer: "Hikâyenin tamamını izle (2:38, İngilizce)",
};

export const wallets: Landing["wallets"] = {
  title: "Cüzdanını değiştir. Numaran kalsın.",
  lead: "Bir adres hep aynı cüzdana gider. Numaran ise yeni cüzdanına taşınabilir.",
  note: "Sana para gönderenlerin hiçbir şeyi güncellemesi gerekmez.",
  figure: {
    label: "Örnek",
    first: "İlk cüzdan",
    next: "Yeni cüzdan",
    received: "Gelen",
    lastMonth: "geçen ay",
    justNow: "az önce",
    change: "Cüzdanı değiştir",
    back: "Geri al",
    before: "Para ilk cüzdana geliyor.",
    after: "Numara aynı. Para artık yeni cüzdana geliyor.",
  },
};

export const pictures: Landing["pictures"] = {
  title: "Aynı kişi, aynı resimler.",
  lead: "Üç küçük resim seni temsil eder. Sana Mergen’le para gönderen de aynı üçünü görür.",
  body: "Cüzdan değiştirirsen aynı kalırlar. Numara başkasına geçerse değişirler. Mergen o zaman, daha önce sana para gönderen birini uyarabilir.",
  note: "Resimleri ödeme ağı Stellar kurayla belirler. Kimse seçemez, biz bile.",
  figure: {
    label: "Örnek",
    question: "Numara kimde?",
    you: "Numara sende",
    other: "Numara başkasına geçti",
    payerPhone: "Gönderenin telefonu",
    yourPhone: "Senin telefonun",
    otherPhone: "Başkasının telefonu",
    to: "Kime",
    lastTime: "Geçen sefer",
    now: "Şimdi",
    same: "Aynı kişi",
    different: "Aynı kişi değil",
    sent: "Gönderildi",
    received: "Geldi",
    nothingSent: "Para gönderilmedi.",
    nothingArrived: "Para gelmedi.",
  },
};

export const ownNumber: Landing["ownNumber"] = {
  title: "Kendi numaranı kullan.",
  lead: "Senin olduğunu Telegram söyler. Bunu Stellar’da, kimsenin değiştiremediği bir program kontrol eder.",
  body: "Yani bizim sözümüze güvenmen gerekmez.",
  note: "Yeni bir özellik ve test ağında bir deneme. Telegram’a, bağlarken de bizim sayfamıza güvenirsin. Dışarıdan hiçbir uzman henüz incelemedi.",
  figure: {
    title: "Bağlarken numaran kime gider?",
    yours: "Senin numaran",
    parties: {
      telegram: {
        name: "Telegram",
        does: "Numaranın senin olduğunu söyler.",
        number: "Zaten biliyor",
      },
      device: {
        name: "Cihazın",
        does: "Bunun doğru olduğunu Stellar’a gösterir.",
        number: "Onda kalır",
      },
      stellar: {
        name: "Stellar",
        does: "Kontrol eder ve numarayı cüzdanına bağlar.",
        number: "Numara gitmez",
      },
      mergen: {
        name: "Mergen",
        does: "Numaranın kime ait olduğu ona sorulmaz.",
        number: "Numara gitmez",
      },
    },
  },
};

export const monthly: Landing["monthly"] = {
  title: "Bir kez ayarla.",
  lead: "Aynı tutarı her ay gönder, en çok beş kez daha. Kişi cüzdan değiştirirse para onu takip eder.",
  body: "Her gönderimi, günü gelince en geç bir gün içinde biz başlatırız. Numara o sırada bağlı değilse bir aya kadar bekler. Kişi numarasını kapatırsa durur.",
  note: "Para, her gönderime kadar senin cüzdanında kalır.",
  figure: {
    title: "Her ay",
    month: "Ay",
    first: "İlk cüzdan",
    next: "Yeni cüzdan",
    months: ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs"],
    moved: "Cüzdanını değiştiriyor",
    off: "Numarasını kapatıyor",
    nothingSent: "Para gönderilmiyor",
  },
};

export const compare: Landing["compare"] = {
  title: "Farkı ne?",
  lead: "Para almanın her yolu bir şeyde iyidir.",
  choose: "Şununla karşılaştır",
  ways: [
    { id: "address", name: "Cüzdan adresi" },
    { id: "username", name: "Tek uygulamada kullanıcı adı" },
    { id: "link", name: "Para bağlantısı" },
  ],
  mergen: "Mergen ile numara",
  rows: [
    {
      id: "payer",
      question: "Kim gönderebilir",
      address: "Her Stellar cüzdanı",
      username: "Aynı uygulamayı kullananlar",
      link: "Onu hazırlayan uygulamadan tek bir kişi",
      mergen: "Birçok Stellar cüzdanı",
    },
    {
      id: "change",
      question: "Cüzdan değiştirince",
      address: "İnsanlar eskisine göndermeye devam edebilir",
      username: "O uygulamada kalır",
      link: "Her bağlantı tek bir gönderimdir",
      mergen: "Aynı kalır",
    },
    {
      id: "approved",
      question: "Değişiklikten önce onaylanan ödeme",
      address: "Eski cüzdana gider",
      username: "Uygulamaya bağlı",
      link: "Yeni cüzdanla açarsın",
      mergen: "Mergen ile yapılan ödeme, numaranı taşıdıysan durdurulur",
    },
    {
      id: "off",
      question: "Kapatabilir misin?",
      address: "Hayır",
      username: "Uygulamaya bağlı",
      link: "Yalnızca açılana kadar",
      mergen: "Evet, istediğin an",
    },
    {
      id: "needs",
      question: "Para almak için gereken",
      address: "Bir cüzdan",
      username: "Gönderenle aynı uygulama",
      link: "Yalnızca bir tarayıcı",
      mergen: "Bir Stellar cüzdanı",
    },
    {
      id: "best",
      question: "En iyi olduğu yer",
      address: "Kendi paranı taşımak",
      username: "Aynı uygulamadaki arkadaşlar",
      link: "Cüzdanı olmayan birine tek bir gönderim",
      mergen: "Tekrar tekrar para almak",
    },
  ],
};

export const mainnet: Landing["mainnet"] = {
  heroLink: "Stellar’ın ana ağında da çalışıyor",
  title: "Stellar’ın ana ağında, gerçek parayla.",
  lead: "Orada uydurma bir numara bağladık ve ona para gönderdik. İkinci bir numarayla denedik: Stellar, eski cüzdana giden ödemeyi reddetti. Yukarıdakilerin hepsi test ağında, test parasıyla.",
  note: "Numara uydurma, kimseye ait değil. Her adımı Stellar’da herkes görebilir.",
  figure: {
    label: "Stellar’ın ana ağında gerçek bir bağlantı",
    linkedSince: "Bağlandığı gün",
    pictures: "Üç resmi",
    picturesHint: "Stellar bunları kurayla belirledi. Gönderen de aynı üçünü görür.",
  },
  steps: {
    title: "Orada neler oldu",
    linked: "Numara bir cüzdana bağlandı.",
    paid: "Sıradan bir Stellar cüzdanı bu numaraya para gönderdi.",
    moved: "İkinci bir uydurma numara başka bir cüzdana taşındı.",
    refusedAfterMove: "Taşımadan önce onaylanan bir gönderim geçmeye çalıştı.",
    turnedOff: "Sonra o numara kapatıldı.",
    refusedAfterTurnOff: "Kapatmadan önce onaylanan bir gönderim geçmeye çalıştı.",
    refused: "Stellar reddetti. Para gönderilmedi.",
    view: "Stellar’da gör",
  },
};

export const partners: Landing["partners"] = {
  title: "Mergen’le daha neler yapılabilir?",
  lead: "Uygulama geliştirenler için üç örnek. İkisi başka bir şirketin hizmetini kullanıyor.",
  approvals: {
    title: "İki kişinin onayladığı ödeme",
    body: "Bir ödemeyi pazartesi bir kişi, çarşamba başka biri onaylar. Tedarikçi salı günü cüzdan değiştirir ve numarasını da taşır. Sıradan bir ödeme eski cüzdana giderdi. Bu ödeme ise durdurulur, para şirkette kalır.",
    status:
      "Şimdilik Stellar’ın test ağında, test parasıyla çalışıyor. Örnekte günler bir anda geçer. Uygulamada henüz yok.",
    figure: {
      title: "Tek ödeme, üç gün",
      monday: "Pazartesi",
      tuesday: "Salı",
      wednesday: "Çarşamba",
      first: "Bir kişi onaylar.",
      moved: "Tedarikçi cüzdan değiştirir.",
      second: "İkinci kişi de onaylar.",
      stopped: "Durduruldu. Para şirkette kaldı.",
    },
  },
  gaian: {
    title: "Dükkânda QR kodla öde",
    body: "Numarana gelen parayla Brezilya’daki bir dükkânda QR kodla ödeme yapabilirsin. Gaian kimliğini doğrular ve dükkâna yerel parayla öder.",
    status:
      "Şimdilik yalnızca Gaian’ın test ortamında çalışıyor. Para da dükkân da gerçek değil. Uygulamada henüz yok.",
  },
  fystack: {
    title: "Şirket cüzdanından ekibine para gönder",
    body: "Bir şirket, parasını Fystack’te tutar. Her gönderimi bir yetkili onaylar. Mergen her numaranın arkasındaki cüzdanı bulur, Fystack de oraya sıradan bir gönderim yapar. Onaydan sonra numaraya bir daha bakılmaz.",
    status:
      "Şimdilik yalnızca Fystack’in test ortamında, test parasıyla çalışıyor. Uygulamada henüz yok.",
  },
  example: "Örneği incele",
  view: "Stellar’da gör",
};

export const privacy: Landing["privacy"] = {
  title: "Gizli. Kapatmak da senin elinde.",
  points: [
    "Stellar’ın herkese açık kaydı tutarları ve notları gösterir, numaranı hiç göstermez.",
    "Kendi numaranı bağlarken onu Telegram onaylar. Numaran bizim sunucularımıza gelmez.",
    "Cüzdanınla bağlantıyı istediğin an kapatabilirsin.",
  ],
  more: "Mergen neyi saklıyor, gör",
  image: {
    src: "/assets/landing/privacy.webp",
    alt: "İnce bir iple bir cüzdana bağlı, boş bir numara kartı.",
  },
};

export const developers: Landing["developers"] = {
  line: "Bir uygulama mı geliştiriyorsun? O da telefon numaralarına para gönderebilir.",
  link: "Rehberi oku",
};

export const closing: Landing["closing"] = {
  title: "Bir numara al, onunla para al.",
  primary: "Dene",
  image: {
    src: "/assets/landing/closing.webp",
    alt: "Bir telefon numarasını bir cüzdana bağlayan ince bir ip.",
  },
};
