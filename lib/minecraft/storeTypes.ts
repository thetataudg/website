// What the store sells and what the page is told. No imports, so the page can
// use it too.
export type Kind = "title" | "plate";
/// A player's own words, worn as title and plate at once.
export interface Tag {
  text: string;
  color: string;
  board: string;
}
export type Page = "resources" | "gear" | "special" | "trails";

export interface ShopItem {
  n: number;
  page: Page;
  price: number;
  name: string;
  info: string;
  id: string;
  count: number;
  trail?: number;
  /// One of these a week for each player.
  weekly?: boolean;
}
export interface NameStyle {
  n: number;
  /// "custom" is the one that people write themselves.
  kind: Kind | "custom";
  price: number;
  name: string;
  /// The writing on a plate, or the color of a title.
  color?: string;
  /// What a title says.
  text?: string;
  /// The color of a plate.
  board?: string;
  /// The plate fades between its two colors.
  board2?: string;
}
export interface Shopper {
  username: string;
  gears: number;
  playing: boolean;
  /// Minutes until they may buy another special item.
  special: number;
  owned: number[];
  title: number;
  plate: number;
  tag: Tag | null;
  /// Bought, but not handed over in the game yet.
  waiting: number[];
}
export interface StoreView {
  open: boolean;
  items: ShopItem[];
  names: NameStyle[];
  /// Null for anybody without an account on the whitelist.
  you: Shopper | null;
}
