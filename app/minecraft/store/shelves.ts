// What stands at each stall, and how to draw it.
import { ITEMS, NAMES } from "@/lib/minecraft/storeCatalogue";
import type { NameStyle, ShopItem, Shopper, StoreView, Tag } from "@/lib/minecraft/storeTypes";
import { texture } from "../ui";
import type { Stall, Ware } from "../world/market";

export type StallId = "resources" | "gear" | "names" | "special" | "trails";
export const STALLS: { id: StallId; name: string; icon: string }[] = [
  { id: "resources", name: "Resources", icon: "item_iron_ingot" },
  { id: "gear", name: "Gear", icon: "item_diamond_sword" },
  { id: "names", name: "Names", icon: "item_name_tag" },
  { id: "special", name: "Special", icon: "item_theta_tau_chestplate" },
  { id: "trails", name: "Trails", icon: "item_golden_helmet" },
];

export type Product = ShopItem | NameStyle;
export const isName = (product: Product): product is NameStyle => "kind" in product;
export const isBook = (product: Product): product is ShopItem => !isName(product) && product.id === "minecraft:enchanted_book";
/// "Feather Falling 4" is the whole point of a book, so its slot says it.
export const shortName = (book: ShopItem) => book.name.replace(/ book$/, "");
export const stallOf = (product: Product): StallId => (isName(product) ? "names" : product.page);

/// Pictures that are not simply named after the item.
const PICTURES: Record<number, string> = {
  301: "item_theta_tau_helmet",
  302: "item_theta_tau_chestplate",
  303: "item_theta_tau_leggings",
  304: "item_theta_tau_boots",
  306: "item_golden_apple",
};
const KNOWN = new Set(ITEMS.map((item) => item.id));

/// The picture's texture name. Something new in the game's list that has no
/// picture here yet gets a plain barrel.
export const pictureOf = (item: ShopItem) =>
  PICTURES[item.n] ?? (KNOWN.has(item.id) ? item.id.replace("minecraft:", "item_") : "barrel_top");
export const pictureUrl = (item: ShopItem) => texture(pictureOf(item));

/// What's on the counters in the square. The panel lists everything.
const ON_SHOW: Record<StallId, number[]> = {
  resources: [101, 102, 103, 104, 105, 106, 107, 108],
  gear: [212, 215, 216, 211, 202, 205, 232, 214],
  names: [507, 700, 510, 606, 604, 609],
  special: [301, 302, 303, 304, 305, 306],
  trails: [407, 402, 408, 403, 405, 406, 404],
};
export const SCENE_STALLS: Stall[] = STALLS.map(({ id, name }) => ({
  id,
  name,
  wares: ON_SHOW[id].flatMap((n): Ware[] => {
    const item = ITEMS.find((i) => i.n === n);
    if (item) return [{ n, image: pictureOf(item) }];
    const style = NAMES.find((s) => s.n === n);
    if (!style) return [];
    if (style.kind === "custom") return [{ n, text: "Your own", color: "#ffd24a", board: "#14506b" }];
    return style.kind === "title"
      ? [{ n, text: style.text ?? style.name, color: style.color ?? "#ffd24a", board: "#241f1b" }]
      : [{ n, text: "ΘΤ", color: style.color ?? "#ffd24a", board: style.board ?? "#241f1b" }];
  }),
}));

/// The game's own list, or ours while it can't be asked.
export function shelvesOf(view: StoreView | null): Product[] {
  const live = view && view.items.length ? [...view.items, ...view.names] : [...ITEMS, ...NAMES];
  return [...live].sort((a, b) => stallOf(a).localeCompare(stallOf(b)) || a.price - b.price || a.n - b.n);
}

/// What a stall has, under the headings of its panel.
export function sectionsOf(stall: StallId, products: Product[]): { heading: string | null; products: Product[] }[] {
  const kind = (wanted: NameStyle["kind"]) => products.filter((p) => isName(p) && p.kind === wanted);
  const sections =
    stall === "names" ? [
      { heading: "Your own", products: kind("custom") },
      { heading: "Titles", products: kind("title") },
      { heading: "Name plates", products: kind("plate") },
    ]
    : [
      { heading: null, products: products.filter((p) => !isBook(p)) },
      { heading: "Enchanted books", products: products.filter(isBook) },
    ];
  return sections.filter((section) => section.products.length);
}

/// The blank tag with somebody's words on it.
export const written = (style: NameStyle, tag: Tag): NameStyle => ({ ...style, ...tag });
export const isWorn = (you: Shopper | null, product: Product) =>
  !!you && isName(product) &&
  (product.kind === "custom" ? you.title === product.n || you.plate === product.n : you[product.kind] === product.n);
