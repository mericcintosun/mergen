/**
 * The words of the app, in Turkish. ../en/app.ts decides the entries and explains the rules.
 *
 * Written for a friend and not for a bank: short sentences, "sen", everyday words. Names and
 * amounts come in through {{name}}; no sentence puts an ending on them, because the right one
 * depends on what is filled in.
 */
import type { AppWords } from "../words";

export const app: AppWords = {
  shell: {
    home: "Mergen ana sayfası",
    language: "Dil",
    theme: {
      toLight: "Açık görünüme geç",
      toDark: "Koyu görünüme geç",
    },
    about: {
      title: "Bu deneme hakkında",
      body: "Bu, Stellar test ağında çalışan bir deneme. Stellar, para göndermeye yarayan, herkese açık bir ağ. Buradaki para gerçek değil, test parası. Bağlantın orada saklanır ve {{days}} gün sonra kendiliğinden biter.",
      bodyDay:
        "Bu, Stellar test ağında çalışan bir deneme. Stellar, para göndermeye yarayan, herkese açık bir ağ. Buradaki para gerçek değil, test parası. Bağlantın orada saklanır ve 1 gün sonra kendiliğinden biter.",
      real: "Gerçek numaralar da çalışır, ama şimdilik deneme aşamasında. Onları kontrol etme yöntemi yeni ve dışarıdan hiçbir uzman incelemedi. Yalnızca denemek için kullan, gerçek para için değil.",
      close: "Anladım",
    },
    stillLinked: {
      title: "Numaran hâlâ açık",
      body: "Baştan başlamak onu kapatmaz. Süresi bitene kadar cüzdanına gitmeye devam eder.",
      unlink: "Önce kapat",
      anyway: "Yine de baştan başla",
    },
    tabs: {
      label: "Mergen",
      mine: "Numaram",
      pay: "Gönder",
      activity: "Hareketler",
    },
    menu: {
      label: "Daha fazla",
      howItWorks: "Nasıl çalışır",
      privacy: "Gizlilik",
      about: "Bu deneme hakkında",
      guide: "Rehberi göster",
      startOver: "Baştan başla",
    },
  },

  method: {
    "face-id": "Face ID",
    "touch-id": "Touch ID",
    "windows-hello": "Windows Hello",
    "screen-lock": "Ekran kilidi",
    passkey: "Parmak izi ya da yüz",
  },

  wallet: {
    passkey: "Cüzdanın",
    test: "Test cüzdanın",
    second: "İkinci test cüzdanı",
  },

  setup: {
    title: "Telefon numaranla para al",
    lead: "İlk adım senin. Diğer ikisi ardından gelir.",
    leadBack: "Cüzdanın hazır. Sırada numara var.",
    leadOwn: "Üç adım. İkincisi Telegram ile.",
    leadPractice: "Üç adım. İkincisi bir prova girişi.",
    leadLost: "Önceki numaran artık bu cüzdana gitmiyor. Yeni bir numara alabilirsin.",
    steps: {
      wallet: {
        title: "Cüzdanını oluştur",
        passkey: "{{method}} ile açılır. Şifre yok.",
        test: "Hızlı bir test cüzdanı. Bu sayfayı kapatınca silinir.",
        own: "Zaten kullandığın cüzdan: {{wallet}}.",
        making: "{{method}} ile onayla. İki kez sorulabilir.",
        makingTest: "Test cüzdanı hazırlanıyor…",
        money: "Ücretsiz test parası ekleniyor…",
        makingSmart: "Cüzdanın hazırlanıyor. Bu yaklaşık 20 saniye sürer.",
        done: "Hazır.",
      },
      number: {
        title: "Numaranı al",
        titleOwn: "Kendi numaranı kullan",
        titlePractice: "Prova numarası kullan",
        idle: "Bu deneme için uydurma bir telefon numarası.",
        idleOwn: "Senin olduğunu Telegram onaylar.",
        idlePractice: "Uydurma bir numara, gerçek olmayan bir girişle.",
        finding: "Boş bir numara aranıyor…",
        prove: "Telegram’da onay verince, senin olduğunu Telegram doğrular. Numaran bize gelmez.",
        provePractice: "Aşağıdaki düğmeye bas. Telegram değil, bizim bir sayfamız açılır.",
        checking: "Telegram’ın yanıtını cihazın kontrol ediyor…",
        checkingPractice: "Yanıtı cihazın kontrol ediyor…",
        done: "Hazır.",
      },
      link: {
        title: "İkisini bağla",
        idle: "Numaraya gönderilen para cüzdanına gelir.",
        linking: "Ödeme ağı Stellar’a kaydediliyor…",
        approve: "{{wallet}} cüzdanında onayla…",
        done: "Hazır.",
      },
    },
    start: "Başla",
    own: "Zaten bir Stellar cüzdanım var",
    ownNumber: "Kendi numaramı kullan",
    quick: "Hızlı bir test cüzdanı kullan",
    payOnly: "Yalnızca para göndermek istiyorum",
    before: "Daha önce burada cüzdan oluşturdum",
    note: "Ücretsiz, test parasıyla.",
    telegram: "Telegram ile devam et",
    telegramLink: "Telegram’ı yeni sekmede aç",
    open: {
      telegram: "Telegram penceresi açık. Orada onayla.",
      practice: "Prova penceresi açık. Orada devam et.",
    },
    telegramErrors: {
      blocked: "Tarayıcın Telegram penceresini açmadı. Onu yeni bir sekmede aç.",
      no_answer:
        "Telegram henüz yanıt vermedi. Orada onayla ya da yeniden aç. Yine bir şey gelmezse bu sayfa için pencerelere izin ver ve sayfayı yeniden yükle.",
      inside_telegram: "Bu sayfayı Telegram dışında bir tarayıcıda aç, sonra tekrar dene.",
      refused: "Telegram numaranı paylaşmadı. Tekrar deneyebilirsin.",
    },
    practice: {
      offer: "Önce denemek ister misin? Prova girişini kullan",
      open: "Prova girişini aç",
      link: "Prova girişini yeni sekmede aç",
      errors: {
        blocked: "Tarayıcın pencereyi açmadı. Onu yeni bir sekmede aç.",
        no_answer:
          "Henüz bir şey gelmedi. Diğer sekmede devam et ya da yeniden aç. Yine bir şey gelmezse bu sayfa için pencerelere izin ver ve sayfayı yeniden yükle.",
        refused: "Prova girişinden çıktın. Tekrar deneyebilirsin.",
        taken:
          "O numara şu an provada kullanılıyor. Hiçbir şey bağlanmadı. Tekrar dene ve başka bir numara seç.",
        not_proven:
          "Yanıt buraya uymadı ya da süresi doldu. Hiçbir şey bağlanmadı. Tekrar dene. Yine olmazsa bu cihazın saatine bak.",
      },
    },
    madeUp: "Uydurma bir numara kullan",
    checking: {
      body: "Yeni bir dizüstü bilgisayarda 5 ila 10 saniye sürer. İlk seferde ayrıca yaklaşık 23 MB indirir. Telefonda daha uzun sürer ve tamamlanamayabilir.",
      keep: "Numaran sende kalır. Bu sayfayı açık tut.",
      elapsed: "Geçen süre",
    },
    confirm: "{{method}} ile bağla",
    stop: "Vazgeç",
    retry: "Tekrar dene",
    back: "Geri",
    picture: "Numaran ve cüzdanın birbirine bağlanıyor",
    errors: {
      passkey_cancelled: "Onaylanmadı. Hiçbir şey oluşturulmadı.",
      passkey_unfinished: "Bir kez daha basman yeterli, cüzdanın hazır olacak.",
      passkey_unsupported:
        "Bu tarayıcı cüzdan saklayamıyor. Hızlı bir test cüzdanı burada da çalışır.",
      passkey_not_found: "O cüzdan artık bu cihazda değil.",
      passkey_failed: "Cüzdan oluşturulamadı. Tekrar dene.",
      no_money: "Test parası gelmedi. Hiçbir şey bağlanmadı.",
      pool_exhausted: "Şu an bütün deneme numaraları dolu. Biraz sonra tekrar dene.",
      rate_limited: "Buradan çok fazla deneme yapıldı. Bekle: {{remaining}}.",
      taken:
        "Bu numara zaten başka bir cüzdana gidiyor. Önce orada kapat ya da o bağlantının bitmesini bekle.",
      not_proven:
        "Telegram numarayı onaylamadı ya da yanıtının süresi doldu. Hiçbir şey bağlanmadı. Tekrar dene.",
      not_a_phone:
        "Telegram yalnızca Telegram’da çalışan bir numara verdi. Ona kimse para gönderemez, bu yüzden hiçbir şey bağlanmadı. Orada telefon numarası olan bir hesapla giriş yap.",
      no_proof:
        "Bu cihaz kontrolü tamamlayamadı. Hiçbir şey bağlanmadı. Tekrar dene. Telefonun yapamadığını bir bilgisayar yapabilir.",
      no_prover:
        "Bu cihaz kontrol için gerekenleri indirirken bağlantı koptu. Hiçbir şey bağlanmadı. Tekrar dene.",
      name_too_long:
        "Telegram’daki adın bu kontrol için çok uzun. Hiçbir şey bağlanmadı. Adını orada kısalt, sonra tekrar dene.",
      bad_signature: "Bir şeyler ters gitti. Hiçbir şey bağlanmadı.",
      unavailable: "Mergen yanıt vermedi. Hiçbir şey bağlanmadı.",
      unconfirmed: "İnternet bağlantısı koptu. Olup olmadığını göremedik.",
      low_funds: "Cüzdanında yeterli test parası yok. Hiçbir şey bağlanmadı.",
      stopped: "Vazgeçtin. Hiçbir şey bağlanmadı.",
      cancelled: "Cüzdanında reddettin. Hiçbir şey bağlanmadı.",
      no_answer: "Cüzdanın yanıt vermedi. Onu aç, sonra tekrar dene. Hiçbir şey bağlanmadı.",
      wrong_network:
        "Cüzdanın başka bir ağda. Test ağına geçir, sonra tekrar dene. Hiçbir şey bağlanmadı.",
      other_account:
        "Cüzdanın başka bir hesapla yanıt verdi. Önceki hesaba geç, sonra tekrar dene. Hiçbir şey bağlanmadı.",
      changed: "Cüzdanın başka bir şey gönderdi. Hiçbir şey bağlanmadı.",
      wallet_failed: "Cüzdanın onaylayamadı. Hiçbir şey bağlanmadı.",
    },
  },

  open: {
    title: "Tekrar hoş geldin",
    body: "Cüzdanın bu cihazda. {{method}} ile açılır.",
    pick: "Cihazın burada oluşturduğun cüzdanları gösterir. Kendininkini seç.",
    action: "Cüzdanımı aç",
    opening: "Açılıyor…",
    without: "Onsuz baştan başla",
    withoutHint: "O zaman bu cihazda yerini yeni bir cüzdan alır.",
    errors: {
      cancelled: "Onaylanmadı. Tekrar dene.",
      unsupported: "Bu tarayıcı onu açamıyor.",
      not_found: "Cüzdan artık bu cihazda değil.",
      failed: "Açılmadı. İnternet bağlantını kontrol et, sonra tekrar dene.",
      none: "Bu cihazda sana ait bir cüzdan bulamadık.",
    },
  },

  recall: {
    title: "Numaran hangisi?",
    body: "Cüzdanın açık. Numaranı bir kez yaz, bu cüzdana gidiyor mu gör.",
    label: "Telefon numaran",
    action: "Devam et",
    checking: "Kontrol ediliyor…",
    skip: "Hatırlamıyorum",
    skipHint: "O zaman aynı cüzdan için yeni bir numara alırsın.",
    errors: {
      invalid: "Bu bir telefon numarasına benzemiyor.",
      elsewhere: "Bu numara bu cüzdana gitmiyor.",
      failed: "Kontrol edilemedi. Tekrar dene.",
    },
  },

  pictures: {
    mine: "Üç resmin",
    mineHint: "Sana Mergen’le para gönderen de aynı üçünü görür. Sen olduğunu böyle anlar.",
    /** The person looks at their own number, as somebody who pays it sees it. */
    mineSeen: "Sana para gönderen burada aynı üçünü görür.",
    theirs: "Onun üç resmi",
    theirsHint: "Kendi ekranında o da aynı üçünü görüyor.",
  },

  number: {
    title: "Numaram",
    ready: "Artık herkes bu numaraya para gönderebilir.",
    leadsTo: "Bu numara şuraya gidiyor: {{wallet}}",
    /** The balance names its wallet: after a change of wallets it is another amount. */
    inWallet: {
      passkey: "Cüzdanında",
      test: "Test cüzdanında",
      second: "İkinci test cüzdanında",
      own: "{{wallet}} cüzdanında",
    },
    testMoney: "test parası",
    /** In a wallet that was made here, which starts with some. */
    freeMoney: "denemen için ücretsiz test parası",
    /** In its place after a change of wallets, into one of the person's own. */
    stayed: "Daha önceki paran eski cüzdanında duruyor.",
    /** And into one that was made here: it began with free test money of its own. */
    stayedFree: "Denemen için ücretsiz test parası. Daha önceki paran eski cüzdanında duruyor.",
    receivedTitle: "Gelen para",
    nothingYet: "Henüz yok.",
    plus: "+{{money}}",
    arrived: "{{money}} geldi",
    /** Up at the card, for a while after it did. */
    arrivedHere: "{{money}} geldi. Artık cüzdanında.",
    offline: "Gelen para şu an kontrol edilemiyor.",
    ends: {
      days: "Bu numaranın bağlantısı {{days}} gün sonra biter",
      day: "Bu numaranın bağlantısı 1 gün sonra biter",
      hours: "Bu numaranın bağlantısı {{hours}} saat sonra biter",
      soon: "Bu numaranın bağlantısının bitmesine 2 saatten az kaldı",
    },
    confirmed: "Bu numarayı Telegram onayladı.",
    practice: "Bu bir prova numarası. Girişi gerçek değildi.",
    share: "Paylaş",
    shareText:
      "Bana telefon numaramla para gönderebilirsin: {{number}}. Şu sayfayı aç: {{page}} ya da Stellar test ağındaki bir cüzdandan şu adrese gönder: {{address}}",
    shareNumber: "Bana telefon numaramla para gönderebilirsin: {{number}}. Şu sayfayı aç: {{page}}",
    shared: "Kopyalandı. Sana para gönderecek kişiye yolla.",
    move: "Cüzdan değiştir",
    off: "Numarayı kapat",
  },

  keep: {
    action: "Süresini uzat",
    again: "Tekrar bağla",
    after:
      "{{ends}}. Ondan sonra, sen tekrar bağlayana kadar kimse sana bu numarayla para gönderemez.",
    passing:
      "{{ends}}. Bu test cüzdanı, sayfayı kapatınca silinir. Numaranı ondan önce kapat ya da yeniden bağlamak için sürenin bitmesini bekle.",
    renew: "{{ends}}. Süresini uzatmak için Telegram’da tekrar onay ver.",
    ended: "Bağlantının süresi doldu.",
    endedOwn: "Bağlantının süresi doldu. Numarayı tekrar bağlamak için Telegram’da onay ver.",
    nobody: "Şu an kimse bu numaraya para gönderemez.",
    working: "Tekrar bağlanıyor…",
    done: "Tamam. Numaran {{date}} tarihine kadar bağlı kalacak.",
    errors: {
      failed: "Olmadı. Hiçbir şey değişmedi. Tekrar dene.",
      unknown: "İnternet bağlantısı koptu. Süre uzamış olabilir. Emin olmak için tekrar dene.",
      no_money: "Test parası gelmedi. Hiçbir şey değişmedi. Tekrar dene.",
      low_funds: "Cüzdanında yeterli test parası yok. Hiçbir şey değişmedi.",
      stopped: "Vazgeçtin. Hiçbir şey değişmedi.",
      cancelled: "Onaylanmadı. Hiçbir şey değişmedi.",
      no_answer: "Cüzdanın yanıt vermedi. Onu aç, sonra tekrar dene. Hiçbir şey değişmedi.",
      wrong_network: "Cüzdanın başka bir ağda. Test ağına geçir, sonra tekrar dene.",
      other_account:
        "Cüzdanın başka bir hesapla yanıt verdi. Önceki hesaba geç, sonra tekrar dene.",
      changed: "Cüzdanın başka bir şey gönderdi. Hiçbir şey değişmedi.",
      wallet_failed: "Cüzdanın onaylayamadı. Hiçbir şey değişmedi.",
      other_number:
        "Telegram başka bir numarayla yanıt verdi. Hiçbir şey değişmedi. Orada bu numaranın hesabıyla giriş yap.",
      taken: "Bu numara artık başka bir cüzdana gidiyor. Yeni bir numara alabilirsin.",
      not_proven:
        "Telegram numarayı onaylamadı ya da yanıtının süresi doldu. Hiçbir şey değişmedi. Tekrar dene.",
      no_proof:
        "Bu cihaz kontrolü tamamlayamadı. Hiçbir şey değişmedi. Tekrar dene. Telefonun yapamadığını bir bilgisayar yapabilir.",
      no_prover:
        "Bu cihaz kontrol için gerekenleri indirirken bağlantı koptu. Hiçbir şey değişmedi. Tekrar dene.",
      name_too_long:
        "Telegram’daki adın bu kontrol için çok uzun. Hiçbir şey değişmedi. Adını orada kısalt, sonra tekrar dene.",
      rate_limited: "Buradan çok fazla deneme yapıldı. Bekle: {{remaining}}.",
    },
  },

  move: {
    title: "Cüzdanını değiştir, numaran kalsın",
    lead: "Numaran ve üç resmin aynı kalır. Yeni gelen para yeni cüzdana gider. Eskisindeki para orada kalır.",
    to: {
      passkey: "Burada yeni bir cüzdan",
      passkeyBack: "Mergen cüzdanın",
      passkeyHint: "{{method}} ile açılır.",
      own: "Zaten kullandığım bir cüzdan",
      ownHint: "Bu tarayıcıdaki bir Stellar cüzdanı.",
      test: "Bir test cüzdanı",
      testHint:
        "Yalnızca nasıl olduğunu görmek için. Sayfayı kapatınca yalnızca bu test cüzdanı silinir. O zaman yeni bir numara alabilirsin.",
      /** For a person's own number, which they cannot simply get anew. */
      testHintOwn:
        "Yalnızca nasıl olduğunu görmek için. Sayfayı kapatınca silinir. Numaranı ondan önce geri al, yoksa kimsenin açamayacağı bir cüzdana gider.",
      second: "İkinci bir test cüzdanı",
      first: "İlk test cüzdanı",
      alsoTestHint: "Yalnızca nasıl olduğunu görmek için. O da bu sayfayı kapatınca silinir.",
    },
    moving: "Numaran taşınıyor…",
    approve: "{{wallet}} cüzdanında onayla…",
    money: "Yeni cüzdan hazırlanıyor…",
    done: "Taşındı. Numara aynı, cüzdan yeni.",
    errors: {
      failed: "Taşınamadı. Numaran hâlâ eski cüzdana gidiyor.",
      unknown: "İnternet bağlantısı koptu. Numaran taşınmış olabilir. Birazdan tekrar bak.",
      no_money: "Test parası gelmedi. Hiçbir şey değişmedi.",
      low_funds: "Yeni cüzdanda yeterli test parası yok. Hiçbir şey değişmedi.",
      stopped: "Cüzdanın yanıt vermeden vazgeçtin. Hiçbir şey değişmedi.",
      cancelled: "Onaylanmadı. Hiçbir şey değişmedi.",
      no_answer: "Cüzdan yanıt vermedi. Onu aç, sonra tekrar dene. Hiçbir şey değişmedi.",
      wrong_network: "Cüzdan başka bir ağda. Test ağına geçir, sonra tekrar dene.",
      other_account: "Cüzdan başka bir hesapla yanıt verdi. Önceki hesaba geç, sonra tekrar dene.",
      changed: "Cüzdan başka bir şey gönderdi. Hiçbir şey değişmedi.",
      wallet_failed: "Cüzdan onaylayamadı. Hiçbir şey değişmedi.",
    },
  },

  off: {
    title: "Bu numara kapatılsın mı?",
    body: "Cüzdanına gitmeyi hemen bırakır. Sana gelmiş olan para sende kalır.",
    slide: "Kapatmak için kaydır",
    working: "Kapatılıyor…",
    stop: "Vazgeç",
    keyboard: "Kapat",
    keep: "Açık kalsın",
    errors: {
      failed: "Olmadı. Numaran hâlâ açık. Tekrar dene.",
      unknown: "İnternet bağlantısı koptu. Numaran hâlâ açık olabilir. Tekrar dene.",
      no_money: "Olmadı. Numaran hâlâ açık.",
      low_funds: "Cüzdanında yeterli test parası yok. Numaran hâlâ açık.",
      stopped: "Cüzdanın yanıt vermeden vazgeçtin. Numaran hâlâ açık.",
      cancelled: "Onaylanmadı. Numaran hâlâ açık.",
      no_answer: "Cüzdanın yanıt vermedi. Onu aç, sonra tekrar dene. Numaran hâlâ açık.",
      wrong_network: "Cüzdanın başka bir ağda. Test ağına geçir, sonra tekrar dene.",
      other_account:
        "Cüzdanın başka bir hesapla yanıt verdi. Önceki hesaba geç, sonra tekrar dene.",
      changed: "Cüzdanın başka bir şey gönderdi. Numaran hâlâ açık.",
      wallet_failed: "Cüzdanın onaylayamadı. Numaran hâlâ açık.",
    },
    doneTitle: "Numaran kapalı.",
    doneBody: "Artık hiçbir cüzdana gitmiyor.",
    checking: "Kontrol ediliyor…",
    checked: "Az önce kontrol edildi",
    stillFound: "Hâlâ açık görünüyor. Birazdan tekrar bak.",
    couldNotCheck: "Şu an kontrol edilemedi.",
    payAgain: "Para göndermeyi dene",
    again: "Yeni bir numara al",
  },

  guide: {
    title: "Neler yapabildiğini gör",
    progress: "{{done}} / {{total}} tamam",
    steps: {
      link: "Bir numarayı cüzdana bağla",
      receive: "Para al",
      move: "Cüzdan değiştir, numara kalsın",
      again: "Eski cüzdana giden ödeme durdurulur",
      unlink: "Numaranı istediğin an kapat",
      blocked: "Kapalı numaraya para göndermeyi dene",
    },
    actions: {
      receive: "Numarana {{money}} gönder",
      move: "Cüzdan değiştir",
      again: "İki ödemeyi de gönder",
      unlink: "Numarayı kapat",
      blocked: "Para göndermeyi dene",
    },
    /** What turning it off means, before the button for it. */
    unlinkHint: "Ondan sonra kimse sana bu numarayla para gönderemez.",
    /** Two payments after a change of wallets. The first one was approved before it. */
    afterMove: {
      lead: "Sen cüzdan değiştirmeden önce Mergen’in test cüzdanı, eski cüzdanına bir ödeme onayladı. O ödeme şimdi gidecek. Numaran artık taşındı, bu yüzden o ödeme durdurulmalı. Numarana giden yeni ödeme ise ulaşmalı.",
      /** In its place, once the first one has been stopped. */
      why: "Numaranı taşımıştın, bu yüzden Stellar ağı ilk ödemeyi durdurdu. Mergen olmasaydı o para şimdi eski cüzdanında olurdu.",
      old: "Eski cüzdanın için {{money}}",
      fresh: "Numaran için {{money}}",
      waiting: { old: "Değişiklikten önce onaylandı", fresh: "Yeni bir ödeme" },
      sending: "Gönderiliyor…",
      stopped: "Durduruldu, böyle olması gerekiyordu. Para gönderende kaldı.",
      arrived: "Yeni cüzdanına ulaştı.",
      failed: "Olmadı. Tekrar dene.",
      /** When there is no payment from before the change: only a new one, with its own title. */
      onlyNewTitle: "Yeni cüzdanına para al",
      onlyNew:
        "Mergen’in test cüzdanı numarana bir kez daha para gönderir. Değişikliği kimseye haber vermen gerekmez.",
      sendNew: "Yeni cüzdanına {{money}} al",
    },
    /** On a phone the card shows one step at a time. */
    next: "Sıradaki adım",
    /** With the number off, while a step was skipped. */
    rest: "Kalanlar için yeni bir numara al.",
    done: "Altı adımı da bitirdin.",
    again: "Rehberi yeniden başlat",
    hide: "Gizle",
  },

  pay: {
    title: "Gönder",
    to: "Kime",
    placeholder: "Telefon numarası",
    prefilled: { sample: "Denemek için örnek bir numara", own: "Kendi numaran" },
    change: "Değiştir",
    changeNumber: "Numarayı değiştir",
    looking: "Kontrol ediliyor…",
    invalid: "Bu bir telefon numarasına benzemiyor.",
    check: {
      short: "Yazmaya devam et.",
      long: "{{country}} için fazla rakam var.",
      wrong: "Bu numara şu ülkeye uymuyor: {{country}}.",
      noCountry: "Bu kodu kullanan bir ülke yok.",
    },
    lookup: {
      none: "Bu numarayı kimse bağlamamış.",
      expired: "Bu numaranın bağlantısı bitmiş.",
      conflict: "Bu numaraya şu an gönderilemiyor.",
      rateLimited: "Çok fazla deneme. Şu kadar bekle: {{remaining}}.",
      unavailable: "Numara kontrol edilemedi.",
    },
    familiar: {
      same: "Geçen seferki kişi.",
      moved: "Aynı kişi, yeni bir cüzdanla.",
      "someone-else": "Bu numara artık başka birinin olabilir.",
    },
    /** Over the page, when the person pays their own number to see what a payer sees. */
    asPayer:
      "Burada, sana para gönderen kişinin yerindesin. Para Mergen’in test cüzdanından çıkar.",
    review: "Devam et",
    keypad: {
      group: "Rakam tuşları",
      backspace: "Son rakamı sil",
      clearShort: "Temizle",
    },
    country: {
      label: "Ülke: {{country}}, {{code}}. Değiştir",
      title: "Ülke seç",
      search: "Ülke ara",
      empty: "Ülke bulunamadı.",
      suggested: "Önerilen",
      all: "Bütün ülkeler",
      current: "Seçili ülke",
    },
    amount: {
      label: "Tutar",
      inc: "1 artır",
      dec: "1 azalt",
      most: "Denemede en fazla {{money}}.",
      about: "yaklaşık {{money}}",
    },
    currency: {
      USDC: "dolar olarak",
      XLM: "XLM olarak",
      change: {
        USDC: "Dolar olarak gönderiliyor. XLM yap",
        XLM: "XLM olarak gönderiliyor. Dolar yap",
      },
    },
  },

  note: {
    add: "Not ekle",
    label: "Not",
    placeholder: "Ne için?",
    helper: "Bu notu herkes görebilir. Özel bilgi yazma.",
    remove: "Notu kaldır",
    left: "{{left}} kaldı",
    full: "Yer kalmadı",
  },

  source: {
    from: "Nereden:",
    title: "Hangi cüzdandan",
    test: "Mergen’in test cüzdanı",
    testHint: "Ücretsiz test parası. Kurulum yok.",
    passkeyHint: "Burada oluşturduğun cüzdan.",
    own: "Zaten kullandığım bir cüzdan",
    ownHint: "Bu tarayıcıdaki bir Stellar cüzdanı.",
    another: "Başka bir cüzdan kullan",
    footnote: "Hepsi test ağını kullanır. Gerçek para hareket etmez.",
    walletsTitle: "Cüzdanını seç",
    looking: "Bu tarayıcıdaki cüzdanlar aranıyor…",
    approveNote: {
      pay: "Her gönderimi kendi cüzdanında onaylarsın.",
      link: "Önce onu test ağına geçir. Bağlantıyı cüzdanında onaylarsın.",
      move: "Önce onu test ağına geçir. Taşımayı cüzdanında onaylarsın.",
    },
    formerly: "Eski adı Freighter",
    noneTitle: "Cüzdan bulunamadı",
    none: "Bu tarayıcıda Mergen ile çalışan bir cüzdan bulunamadı.",
    noneNext: {
      pay: "Bunun yerine Mergen’in test cüzdanından gönderebilirsin.",
      link: "Bunun yerine burada bir tane oluşturabilirsin.",
      move: "Bunun yerine burada oluşturulan bir cüzdana taşıyabilirsin.",
    },
    searchFailed: "Şu an cüzdanlar aranamadı.",
    useOurs: { pay: "Mergen’in cüzdanını kullan", link: "Burada oluştur", move: "Geri" },
    lookAgain: "Tekrar ara",
    back: "Geri",
    asking: {
      title: "{{wallet}} bekleniyor",
      pay: "Para göndermek için {{wallet}} cüzdanında Mergen için izin ver.",
      link: "Numara bağlamak için {{wallet}} cüzdanında Mergen için izin ver.",
      move: "Numaranı taşımak için {{wallet}} cüzdanında Mergen için izin ver.",
      cancel: "Vazgeç",
    },
    askFailed: {
      title: "Bağlanmadı",
      cancelled: "{{wallet}} cüzdanında reddettin. Hiçbir şey değişmedi.",
      no_answer: "{{wallet}} yanıt vermedi. Onu aç, sonra tekrar dene.",
      failed: "{{wallet}} bağlanamadı. Tekrar dene.",
      retry: "Tekrar dene",
    },
  },

  activity: {
    title: "Hareketler",
    received: "{{money}} geldi",
    sent: "{{money}} gönderildi: {{number}}",
    unconfirmed: "{{money}} için onay alınamadı: {{number}}",
    linked: "Bağlandı: {{number}}",
    kept: "Bağlantı süresi uzatıldı: {{number}}",
    moved: "Başka bir cüzdana taşındı: {{number}}",
    refused: "Eski cüzdanına giden ödeme durduruldu: {{money}}",
    unlinked: "Kapatıldı: {{number}}",
    stopped: "Aylık ödeme durduruldu: {{money}}",
    viewLabel: "Stellar’da gör: {{what}}, {{when}}",
    empty: {
      title: "Henüz bir şey yok.",
      body: "Gönderdiğin ve aldığın para, bağladığın numaralar burada görünür.",
      locked: "Devam etmek için cüzdanını aç.",
    },
    footnote: "Bu liste, sayfayı kapatınca silinir. Ödemeler Stellar’da kalır.",
  },

  orders: {
    title: "Her ay",
    to: "{{money}}, {{number}}",
    toSomeone: "{{money}}, bu üç resmin sahibine",
    next: "Sıradaki: {{date}}",
    due: "Günü geldi: {{date}}",
    left: "{{left}} kez kaldı",
    stop: "Durdur",
    stopping: "Durduruluyor…",
    notStopped: "Hâlâ sürüyor olabilir. Tekrar dene.",
    note: "Numara o gün bağlıysa her gönderim en geç bir gün içinde yapılır. Kişi cüzdan değiştirirse para onu takip eder.",
    outlook: {
      goes: "Cüzdanında yeterli para varsa en geç bir gün içinde gönderilir.",
      endsBefore:
        "Bu numaranın bağlantısı bu gönderimden önce bitiyor: {{date}}. Sahibi Mergen’de süresini gerektikçe uzatabilir.",
      mayEnd:
        "Bu numaranın bağlantısı bu gönderimden önce bitebilir: {{date}}. Sahibi Mergen’de süresini uzatabilir.",
      ended:
        "Bu numaranın bağlantı süresi doldu. Bu gönderim ancak sahibi numarayı tekrar bağlarsa yapılır.",
      waits:
        "Bu numaranın bağlantı süresi doldu. Gönderim, numara tekrar bağlanana kadar bekler, ama en geç {{date}} tarihine kadar.",
      noMoney:
        "Cüzdanında bu gönderim için yeterli para yok. Gönderim, para gelene kadar bekler, ama en geç {{date}} tarihine kadar.",
      off: "Bu numara kapalı, o yüzden para gönderilmiyor.",
      someoneElse: "Bu numara artık başka birinin olabilir, o yüzden para gönderilmiyor.",
      over: "Bitti. Artık para gönderilmeyecek.",
    },
  },

  tray: {
    // "Kapat" is what turns a number off here, so a tray is left with other words.
    close: "Geri dön",
    confirm: {
      title: "{{money}} gönder: {{number}}",
      first: "İlk kez mi? Ona üç resmini sor.",
      isNew: "Bu numara {{ago}} bağlandı. Ona hangi üç resmi gördüğünü sor.",
      mine: "Sana Mergen’le para gönderen kişi bu üçünü görür ve sana ait olup olmadıklarını sorabilir.",
      moved: "Numarasını {{ago}} yeni bir cüzdana taşıdı. Bunu eski cüzdanı onayladı.",
      changedTitle: "Bu numaranın yeni bir sahibi olabilir",
      changed: "Resimler geçen seferkiler değil. Para göndereceğin kişiye resimlerini sor.",
      sure: "Resimler aynı",
      dont: "Gönderme",
      rate: "Şu an {{money}} ediyor. Kur birden değişirse para gönderilmez.",
      hold: "Göndermek için basılı tut",
      holding: "Basılı tut…",
      holdDescription: "{{money}} göndermek için basılı tut",
      passkey: "{{method}} ile gönder",
      cancel: "Vazgeç",
      fromTest: "Mergen’in test cüzdanından.",
      fromPasskey: "Cüzdanından.",
      fromOwn: "Cüzdanından: {{wallet}}.",
    },
    sending: {
      title: "Gönderiliyor…",
      body: "{{money}} gönderiliyor: {{number}}.",
      approveTitle: "Cüzdanın bekleniyor",
      approve: "Gönderimi cüzdanında onayla.",
      approvePasskey: "{{method}} ile onayla.",
      stop: "Vazgeç",
    },
    receipt: {
      title: "Gönderildi",
      sent: "{{money}}, {{number}}",
      /** After a payment to the person's own number. */
      own: "Numarana gönderildi, cüzdanına geldi.",
      view: "Stellar’da gör",
      done: "Tamam",
      repeat: "Her ay tekrarla",
      /** Under that button, before anybody presses it. */
      repeatHint:
        "30 günde bir, en çok {{times}} kez daha. Sıradaki: {{date}}. İstediğin zaman durdurabilirsin.",
      repeatFrom:
        "{{method}} ile açılan bir cüzdandan gönderdiğin ödemeyi her ay tekrarlatabilirsin.",
      repeating: "Ayarlanıyor…",
      repeats:
        "30 günde bir tekrarlanacak, en çok {{times}} kez daha. Hareketler’den durdurabilirsin.",
      repeatsNext:
        "Sıradaki gönderimin günü: {{date}}. Numara o sırada bağlıysa en geç ertesi gün yapılır.",
      repeatFailed: "Olmadı. Tekrar denemeden önce Hareketler’e bak.",
    },
    failed: {
      title: "Gönderilmedi",
      body: "İşlem tamamlanmadı. Para gönderilmedi.",
      reasons: {
        cancelled: "Onaylamadın. Para gönderilmedi.",
        stopped: "Cüzdanın yanıt vermeden vazgeçtin. Para gönderilmedi.",
        wrong_network:
          "Cüzdanın başka bir ağda. Test ağına geçir, sonra tekrar dene. Para gönderilmedi.",
        other_account:
          "Cüzdanın başka bir hesapla yanıt verdi. Önceki hesaba geç, sonra tekrar dene. Para gönderilmedi.",
        no_funds: "Cüzdanında henüz test parası yok. Para gönderilmedi.",
        not_enough: "Cüzdanında yeterli test parası yok. Para gönderilmedi.",
        no_answer: "Cüzdanın yanıt vermedi. Onu aç, sonra tekrar dene. Para gönderilmedi.",
        changed: "Cüzdanın farklı bir işlem gönderdi. Para gönderilmedi.",
        wallet_failed: "Cüzdanın onaylayamadı. Para gönderilmedi.",
        no_line: "Bu kişi henüz dolar alamıyor. Para gönderilmedi.",
        no_dollars: "Mergen’in test cüzdanında şu an test doları yok. Para gönderilmedi.",
        rate_moved: "XLM kuru az önce değişti. Para gönderilmedi.",
      },
      useTest: "Mergen’in cüzdanından gönder",
      useXlm: "Bunun yerine XLM gönder",
      unknownTitle: "Gittiğinden emin değiliz",
      unknown: "Bu gönderimi doğrulayamadık. Tekrar denemeden önce kontrol et.",
      retry: "Tekrar dene",
    },
    outcome: {
      none: {
        title: "Bağlı değil",
        body: "Bu numarayı kimse bağlamamış. Para gönderilmedi.",
        afterOffTitle: "Para gönderilmedi",
        afterOff: "Bu numarayı kapattın, artık hiçbir cüzdana gitmiyor.",
        action: "Tamam",
      },
      expired: {
        title: "Bağlantı bitmiş",
        body: "Bu numaranın bağlantısı bitmiş. Para gönderilmedi.",
        action: "Başka bir numaraya gönder",
      },
      moved: {
        title: "Yeni cüzdan",
        body: "Bu numaranın arkasındaki cüzdan sen baktıktan sonra değişti. Para gönderilmedi.",
        action: "Tekrar kontrol et",
      },
      conflict: {
        title: "Bu numaraya gönderilemiyor",
        body: "Bu numaraya şu an gönderilemiyor. Para gönderilmedi.",
        action: "Başka bir numaraya gönder",
      },
      rateLimited: {
        title: "Çok fazla deneme",
        body: "Şu kadar bekle: {{remaining}}. Para gönderilmedi.",
        action: "Tekrar dene",
      },
      unavailable: {
        title: "Kontrol edilemedi",
        body: "Bu numarayı kontrol edemedik. Para gönderilmedi.",
        action: "Tekrar dene",
      },
    },
  },

  command: {
    title: "Komutlar",
    placeholder: "Bir komut yaz…",
    empty: "Eşleşen yok.",
    groups: {
      actions: "İşlemler",
      help: "Yardım",
      appearance: "Görünüm",
    },
    actions: {
      start: "Numara al",
      paySample: "Örnek numaraya gönder",
      payMine: "Kendi numarama gönder",
      guide: "Rehberi göster",
      startOver: "Baştan başla",
      activity: "Hareketlerimi gör",
      howItWorks: "Nasıl çalışır",
      privacy: "Gizlilik",
      themeSystem: "Cihazıma uy",
      themeLight: "Açık görünüm",
      themeDark: "Koyu görünüm",
    },
  },

  time: {
    justNow: "az önce",
    remainingSeconds: "{{minutes}}:{{seconds}}",
  },
};
