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
}>;

/** The languages a picture has a name in. */
export type PictureLanguage = "en" | "tr";

type Row = readonly [id: string, emoji: string, en: string, tr: string];

const ROWS: readonly Row[] = [
  ["fox", "🦊", "fox", "tilki"],
  ["lion", "🦁", "lion", "aslan"],
  ["cat", "🐱", "cat", "kedi"],
  ["elephant", "🐘", "elephant", "fil"],
  ["giraffe", "🦒", "giraffe", "zürafa"],
  ["zebra", "🦓", "zebra", "zebra"],
  ["camel", "🐪", "camel", "deve"],
  ["kangaroo", "🦘", "kangaroo", "kanguru"],
  ["panda", "🐼", "panda", "panda"],
  ["koala", "🐨", "koala", "koala"],
  ["rabbit", "🐰", "rabbit", "tavşan"],
  ["hedgehog", "🦔", "hedgehog", "kirpi"],
  ["squirrel", "🐿️", "squirrel", "sincap"],
  ["horse", "🐴", "horse", "at"],
  ["deer", "🦌", "deer", "geyik"],
  ["frog", "🐸", "frog", "kurbağa"],
  ["turtle", "🐢", "turtle", "kaplumbağa"],
  ["crocodile", "🐊", "crocodile", "timsah"],
  ["dolphin", "🐬", "dolphin", "yunus"],
  ["fish", "🐠", "fish", "balık"],
  ["octopus", "🐙", "octopus", "ahtapot"],
  ["crab", "🦀", "crab", "yengeç"],
  ["snail", "🐌", "snail", "salyangoz"],
  ["butterfly", "🦋", "butterfly", "kelebek"],
  ["bee", "🐝", "bee", "arı"],
  ["ladybug", "🐞", "ladybug", "uğurböceği"],
  ["caterpillar", "🐛", "caterpillar", "tırtıl"],
  ["owl", "🦉", "owl", "baykuş"],
  ["eagle", "🦅", "eagle", "kartal"],
  ["duck", "🦆", "duck", "ördek"],
  ["swan", "🦢", "swan", "kuğu"],
  ["flamingo", "🦩", "flamingo", "flamingo"],
  ["peacock", "🦚", "peacock", "tavuskuşu"],
  ["parrot", "🦜", "parrot", "papağan"],
  ["penguin", "🐧", "penguin", "penguen"],
  ["rooster", "🐓", "rooster", "horoz"],
  ["bat", "🦇", "bat", "yarasa"],
  ["cactus", "🌵", "cactus", "kaktüs"],
  ["palm", "🌴", "palm tree", "palmiye"],
  ["pine", "🌲", "pine tree", "çam"],
  ["sunflower", "🌻", "sunflower", "ayçiçeği"],
  ["rose", "🌹", "rose", "gül"],
  ["clover", "🍀", "clover", "yonca"],
  ["mushroom", "🍄", "mushroom", "mantar"],
  ["leaf", "🍁", "leaf", "yaprak"],
  ["wheat", "🌾", "wheat", "buğday"],
  ["moon", "🌙", "moon", "ay"],
  ["star", "⭐", "star", "yıldız"],
  ["sun", "☀️", "sun", "güneş"],
  ["cloud", "☁️", "cloud", "bulut"],
  ["lightning", "⚡", "lightning", "şimşek"],
  ["snowman", "⛄", "snowman", "kardan adam"],
  ["fire", "🔥", "fire", "ateş"],
  ["drop", "💧", "drop", "damla"],
  ["wave", "🌊", "wave", "dalga"],
  ["mountain", "🏔️", "mountain", "dağ"],
  ["umbrella", "☂️", "umbrella", "şemsiye"],
  ["globe", "🌍", "globe", "dünya"],
  ["planet", "🪐", "planet", "gezegen"],
  ["apple", "🍎", "apple", "elma"],
  ["orange", "🍊", "orange", "portakal"],
  ["lemon", "🍋", "lemon", "limon"],
  ["pear", "🍐", "pear", "armut"],
  ["grapes", "🍇", "grapes", "üzüm"],
  ["strawberry", "🍓", "strawberry", "çilek"],
  ["cherry", "🍒", "cherry", "kiraz"],
  ["watermelon", "🍉", "watermelon", "karpuz"],
  ["pineapple", "🍍", "pineapple", "ananas"],
  ["avocado", "🥑", "avocado", "avokado"],
  ["carrot", "🥕", "carrot", "havuç"],
  ["corn", "🌽", "corn", "mısır"],
  ["broccoli", "🥦", "broccoli", "brokoli"],
  ["bread", "🍞", "bread", "ekmek"],
  ["croissant", "🥐", "croissant", "kruvasan"],
  ["cheese", "🧀", "cheese", "peynir"],
  ["egg", "🥚", "egg", "yumurta"],
  ["pizza", "🍕", "pizza", "pizza"],
  ["burger", "🍔", "burger", "hamburger"],
  ["taco", "🌮", "taco", "tako"],
  ["donut", "🍩", "donut", "donut"],
  ["cookie", "🍪", "cookie", "kurabiye"],
  ["cake", "🎂", "cake", "pasta"],
  ["ice-cream", "🍦", "ice cream", "dondurma"],
  ["chocolate", "🍫", "chocolate", "çikolata"],
  ["lollipop", "🍭", "lollipop", "lolipop"],
  ["honey", "🍯", "honey", "bal"],
  ["coffee", "☕", "coffee", "kahve"],
  ["bell", "🔔", "bell", "zil"],
  ["balloon", "🎈", "balloon", "balon"],
  ["gift", "🎁", "gift", "hediye"],
  ["guitar", "🎸", "guitar", "gitar"],
  ["trumpet", "🎺", "trumpet", "trompet"],
  ["drum", "🥁", "drum", "davul"],
  ["piano", "🎹", "piano", "piyano"],
  ["headphones", "🎧", "headphones", "kulaklık"],
  ["camera", "📷", "camera", "kamera"],
  ["hammer", "🔨", "hammer", "çekiç"],
  ["magnet", "🧲", "magnet", "mıknatıs"],
  ["scissors", "✂️", "scissors", "makas"],
  ["pencil", "✏️", "pencil", "kalem"],
  ["book", "📖", "book", "kitap"],
  ["clock", "⏰", "clock", "saat"],
  ["compass", "🧭", "compass", "pusula"],
  ["anchor", "⚓", "anchor", "çapa"],
  ["rocket", "🚀", "rocket", "roket"],
  ["plane", "✈️", "plane", "uçak"],
  ["helicopter", "🚁", "helicopter", "helikopter"],
  ["train", "🚂", "train", "tren"],
  ["car", "🚗", "car", "araba"],
  ["bus", "🚌", "bus", "otobüs"],
  ["tractor", "🚜", "tractor", "traktör"],
  ["bicycle", "🚲", "bicycle", "bisiklet"],
  ["sailboat", "⛵", "sailboat", "yelkenli"],
  ["ship", "🚢", "ship", "gemi"],
  ["castle", "🏰", "castle", "kale"],
  ["tent", "⛺", "tent", "çadır"],
  ["house", "🏠", "house", "ev"],
  ["crown", "👑", "crown", "taç"],
  ["ring", "💍", "ring", "yüzük"],
  ["glasses", "👓", "glasses", "gözlük"],
  ["backpack", "🎒", "backpack", "çanta"],
  ["shoe", "👟", "shoe", "ayakkabı"],
  ["hat", "🎩", "hat", "şapka"],
  ["football", "⚽", "football", "futbol"],
  ["puzzle", "🧩", "puzzle", "yapboz"],
  ["kite", "🪁", "kite", "uçurtma"],
  ["trophy", "🏆", "trophy", "kupa"],
  ["telescope", "🔭", "telescope", "teleskop"],
];

/** The 128 pictures, in their frozen order: 7 bits of a mark pick one. */
export const PICTURES: readonly Picture[] = Object.freeze(
  ROWS.map(([id, emoji, en, tr]) => Object.freeze({ id, emoji, en, tr })),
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
