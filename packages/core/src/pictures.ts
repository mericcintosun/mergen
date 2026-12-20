// The three pictures that stand for a person.
//
// When a person first gets a number, the directory contract draws a 32-bit mark for them. An
// app shows 21 of those bits as three pictures from this list, the same three to the payer and
// to the owner. The mark stays when the owner moves the number to another wallet and changes
// when anybody else gets the number, so "same pictures" means "same person as before".
//
// Nobody chooses a mark. That is why the contract draws it, and why it is not computed from the
// wallet's address, which anyone could try at home until the pictures match. Every draw happens
// on the network, with the attester's signature, and is slow on purpose: an attester that
// cheats would need about two million of them to copy three pictures, which is days of
// everything Stellar can do.
//
// THE LIST IS FROZEN. Both people must see the same pictures whatever version of whatever app
// they use, so no entry may ever change its place, be replaced or be removed. A wrong word in a
// name may be corrected; a new language may be added.
//
// Chosen to be told apart at 32 pixels and said over the phone in one word. Left out on
// purpose: people and faces, flags, religious and political signs, weapons, alcohol, animals
// that are an insult in some language, and anything that looks like another entry.

/** One picture, with its name in each language of the product. */
export type Picture = Readonly<{
  /** Stable, lowercase, safe in a file name. */
  id: string;
  emoji: string;
  en: string;
  tr: string;
  es: string;
}>;

/** The languages a picture has a name in. */
export type PictureLanguage = "en" | "tr" | "es";

type Row = readonly [id: string, emoji: string, en: string, tr: string, es: string];

const ROWS: readonly Row[] = [
  ["fox", "🦊", "fox", "tilki", "zorro"],
  ["lion", "🦁", "lion", "aslan", "león"],
  ["cat", "🐱", "cat", "kedi", "gato"],
  ["elephant", "🐘", "elephant", "fil", "elefante"],
  ["giraffe", "🦒", "giraffe", "zürafa", "jirafa"],
  ["zebra", "🦓", "zebra", "zebra", "cebra"],
  ["camel", "🐪", "camel", "deve", "camello"],
  ["kangaroo", "🦘", "kangaroo", "kanguru", "canguro"],
  ["panda", "🐼", "panda", "panda", "panda"],
  ["koala", "🐨", "koala", "koala", "koala"],
  ["rabbit", "🐰", "rabbit", "tavşan", "conejo"],
  ["hedgehog", "🦔", "hedgehog", "kirpi", "erizo"],
  ["squirrel", "🐿️", "squirrel", "sincap", "ardilla"],
  ["horse", "🐴", "horse", "at", "caballo"],
  ["deer", "🦌", "deer", "geyik", "venado"],
  ["frog", "🐸", "frog", "kurbağa", "rana"],
  ["turtle", "🐢", "turtle", "kaplumbağa", "tortuga"],
  ["crocodile", "🐊", "crocodile", "timsah", "cocodrilo"],
  ["dolphin", "🐬", "dolphin", "yunus", "delfín"],
  ["fish", "🐠", "fish", "balık", "pez"],
  ["octopus", "🐙", "octopus", "ahtapot", "pulpo"],
  ["crab", "🦀", "crab", "yengeç", "cangrejo"],
  ["snail", "🐌", "snail", "salyangoz", "caracol"],
  ["butterfly", "🦋", "butterfly", "kelebek", "mariposa"],
  ["bee", "🐝", "bee", "arı", "abeja"],
  ["ladybug", "🐞", "ladybug", "uğurböceği", "mariquita"],
  ["caterpillar", "🐛", "caterpillar", "tırtıl", "oruga"],
  ["owl", "🦉", "owl", "baykuş", "búho"],
  ["eagle", "🦅", "eagle", "kartal", "águila"],
  ["duck", "🦆", "duck", "ördek", "pato"],
  ["swan", "🦢", "swan", "kuğu", "cisne"],
  ["flamingo", "🦩", "flamingo", "flamingo", "flamenco"],
  ["peacock", "🦚", "peacock", "tavuskuşu", "pavo real"],
  ["parrot", "🦜", "parrot", "papağan", "loro"],
  ["penguin", "🐧", "penguin", "penguen", "pingüino"],
  ["rooster", "🐓", "rooster", "horoz", "gallo"],
  ["bat", "🦇", "bat", "yarasa", "murciélago"],
  ["cactus", "🌵", "cactus", "kaktüs", "cactus"],
  ["palm", "🌴", "palm tree", "palmiye", "palmera"],
  ["pine", "🌲", "pine tree", "çam", "pino"],
  ["sunflower", "🌻", "sunflower", "ayçiçeği", "girasol"],
  ["rose", "🌹", "rose", "gül", "rosa"],
  ["clover", "🍀", "clover", "yonca", "trébol"],
  ["mushroom", "🍄", "mushroom", "mantar", "hongo"],
  ["leaf", "🍁", "leaf", "yaprak", "hoja"],
  ["wheat", "🌾", "wheat", "buğday", "trigo"],
  ["moon", "🌙", "moon", "ay", "luna"],
  ["star", "⭐", "star", "yıldız", "estrella"],
  ["sun", "☀️", "sun", "güneş", "sol"],
  ["cloud", "☁️", "cloud", "bulut", "nube"],
  ["lightning", "⚡", "lightning", "şimşek", "rayo"],
  ["snowman", "⛄", "snowman", "kardan adam", "muñeco de nieve"],
  ["fire", "🔥", "fire", "ateş", "fuego"],
  ["drop", "💧", "drop", "damla", "gota"],
  ["wave", "🌊", "wave", "dalga", "ola"],
  ["mountain", "🏔️", "mountain", "dağ", "montaña"],
  ["umbrella", "☂️", "umbrella", "şemsiye", "paraguas"],
  ["globe", "🌍", "globe", "dünya", "mundo"],
  ["planet", "🪐", "planet", "gezegen", "planeta"],
  ["apple", "🍎", "apple", "elma", "manzana"],
  ["orange", "🍊", "orange", "portakal", "naranja"],
  ["lemon", "🍋", "lemon", "limon", "limón"],
  ["pear", "🍐", "pear", "armut", "pera"],
  ["grapes", "🍇", "grapes", "üzüm", "uvas"],
  ["strawberry", "🍓", "strawberry", "çilek", "fresa"],
  ["cherry", "🍒", "cherry", "kiraz", "cereza"],
  ["watermelon", "🍉", "watermelon", "karpuz", "sandía"],
  ["pineapple", "🍍", "pineapple", "ananas", "piña"],
  ["avocado", "🥑", "avocado", "avokado", "aguacate"],
  ["carrot", "🥕", "carrot", "havuç", "zanahoria"],
  ["corn", "🌽", "corn", "mısır", "maíz"],
  ["broccoli", "🥦", "broccoli", "brokoli", "brócoli"],
  ["bread", "🍞", "bread", "ekmek", "pan"],
  ["croissant", "🥐", "croissant", "kruvasan", "croissant"],
  ["cheese", "🧀", "cheese", "peynir", "queso"],
  ["egg", "🥚", "egg", "yumurta", "huevo"],
  ["pizza", "🍕", "pizza", "pizza", "pizza"],
  ["burger", "🍔", "burger", "hamburger", "hamburguesa"],
  ["taco", "🌮", "taco", "tako", "taco"],
  ["donut", "🍩", "donut", "donut", "dona"],
  ["cookie", "🍪", "cookie", "kurabiye", "galleta"],
  ["cake", "🎂", "cake", "pasta", "pastel"],
  ["ice-cream", "🍦", "ice cream", "dondurma", "helado"],
  ["chocolate", "🍫", "chocolate", "çikolata", "chocolate"],
  ["lollipop", "🍭", "lollipop", "lolipop", "caramelo"],
  ["honey", "🍯", "honey", "bal", "miel"],
  ["coffee", "☕", "coffee", "kahve", "café"],
  ["bell", "🔔", "bell", "zil", "campana"],
  ["balloon", "🎈", "balloon", "balon", "globo"],
  ["gift", "🎁", "gift", "hediye", "regalo"],
  ["guitar", "🎸", "guitar", "gitar", "guitarra"],
  ["trumpet", "🎺", "trumpet", "trompet", "trompeta"],
  ["drum", "🥁", "drum", "davul", "tambor"],
  ["piano", "🎹", "piano", "piyano", "piano"],
  ["headphones", "🎧", "headphones", "kulaklık", "audífonos"],
  ["camera", "📷", "camera", "kamera", "cámara"],
  ["hammer", "🔨", "hammer", "çekiç", "martillo"],
  ["magnet", "🧲", "magnet", "mıknatıs", "imán"],
  ["scissors", "✂️", "scissors", "makas", "tijeras"],
  ["pencil", "✏️", "pencil", "kalem", "lápiz"],
  ["book", "📖", "book", "kitap", "libro"],
  ["clock", "⏰", "clock", "saat", "reloj"],
  ["compass", "🧭", "compass", "pusula", "brújula"],
  ["anchor", "⚓", "anchor", "çapa", "ancla"],
  ["rocket", "🚀", "rocket", "roket", "cohete"],
  ["plane", "✈️", "plane", "uçak", "avión"],
  ["helicopter", "🚁", "helicopter", "helikopter", "helicóptero"],
  ["train", "🚂", "train", "tren", "tren"],
  ["car", "🚗", "car", "araba", "auto"],
  ["bus", "🚌", "bus", "otobüs", "autobús"],
  ["tractor", "🚜", "tractor", "traktör", "tractor"],
  ["bicycle", "🚲", "bicycle", "bisiklet", "bicicleta"],
  ["sailboat", "⛵", "sailboat", "yelkenli", "velero"],
  ["ship", "🚢", "ship", "gemi", "barco"],
  ["castle", "🏰", "castle", "kale", "castillo"],
  ["tent", "⛺", "tent", "çadır", "carpa"],
  ["house", "🏠", "house", "ev", "casa"],
  ["crown", "👑", "crown", "taç", "corona"],
  ["ring", "💍", "ring", "yüzük", "anillo"],
  ["glasses", "👓", "glasses", "gözlük", "lentes"],
  ["backpack", "🎒", "backpack", "çanta", "mochila"],
  ["shoe", "👟", "shoe", "ayakkabı", "zapato"],
  ["hat", "🎩", "hat", "şapka", "sombrero"],
  ["football", "⚽", "football", "futbol", "balón"],
  ["puzzle", "🧩", "puzzle", "yapboz", "rompecabezas"],
  ["kite", "🪁", "kite", "uçurtma", "cometa"],
  ["trophy", "🏆", "trophy", "kupa", "trofeo"],
  ["telescope", "🔭", "telescope", "teleskop", "telescopio"],
];

/** The 128 pictures, in their frozen order: 7 bits of a mark pick one. */
export const PICTURES: readonly Picture[] = Object.freeze(
  ROWS.map(([id, emoji, en, tr, es]) => Object.freeze({ id, emoji, en, tr, es })),
);

const BITS = 7;
const MASK = (1 << BITS) - 1;

/** True for a mark as the contract stores it: a whole number from 0 to 4,294,967,295. */
export function isMark(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 0xffff_ffff;
}

/**
 * The three pictures of a mark, in the order to show them: the lowest 7 bits pick the first,
 * the next 7 the second, the next 7 the third. Throws TypeError for anything that is not a
 * mark, because wrong pictures would be worse than none.
 */
export function picturesOf(mark: number): [Picture, Picture, Picture] {
  if (!isMark(mark)) throw new TypeError("A mark is a whole number from 0 to 4294967295");
  const at = (place: number) => PICTURES[(mark >>> (place * BITS)) & MASK]!;
  return [at(0), at(1), at(2)];
}

/** The pictures of a mark in words, to read aloud or for a screen reader: "fox, moon, lemon". */
export function picturesInWords(mark: number, language: PictureLanguage = "en"): string {
  return picturesOf(mark)
    .map((picture) => picture[language])
    .join(", ");
}

/**
 * Whether two marks show the same pictures. Apps compare the whole marks, because the pictures
 * carry only 21 of the 32 bits; this is for checking what a person would see.
 */
export function samePictures(a: number, b: number): boolean {
  return picturesOf(a).every((picture, place) => picture === picturesOf(b)[place]);
}
