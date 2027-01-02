// What people may write on their own name tag. No imports, so the page can
// check while they type. The server checks again, and so does the game.
import type { Tag } from "./storeTypes";

export const TAG_MIN = 2;
export const TAG_MAX = 16;
/// The colors to pick from, and what to call them out loud.
export const TAG_COLORS: Record<string, string> = {
  "#ffffff": "White", "#b8c4cc": "Silver", "#ffd24a": "Gold", "#ff9d3c": "Orange", "#ff6b5e": "Red",
  "#ff8ad8": "Pink", "#c9a4ff": "Violet", "#7fb2ff": "Blue", "#6fd0e8": "Aqua", "#8fd46a": "Green",
};
export const TAG_BOARDS: Record<string, string> = {
  "#33383f": "Slate", "#8a6a3c": "Oak", "#b4593a": "Copper", "#7d1420": "Garnet", "#a83a78": "Magenta",
  "#5b3a91": "Amethyst", "#2b3f8f": "Navy", "#14506b": "Deep sea", "#2f6b3a": "Forest", "#17181c": "Black",
};

/// Nobody gets to look like they run the server.
const RESERVED = ["admin", "administrator", "owner", "mod", "moderator", "staff", "server", "console", "operator", "op", "regent", "scribe", "treasurer", "viceregent"];
/// Found anywhere, also inside a longer word.
const ANYWHERE = ["fuck", "shit", "bitch", "cunt", "nigg", "fagg", "retard", "whore", "slut", "penis", "vagina", "porn", "hitler", "pussy", "asshole", "rapist", "kkk"];
/// Only as a whole word, because they are part of harmless ones.
const WORDS = ["ass", "fag", "dick", "cock", "cum", "rape", "nazi", "tit", "tits", "spic", "chink", "kike", "dyke", "tranny", "coon"];

const SWAPS: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "!": "i", "+": "t" };

/// Why this can't be on a name tag, or null if it can.
export function tagProblem(text: unknown): string | null {
  if (typeof text !== "string" || text.length < TAG_MIN) return `Use at least ${TAG_MIN} characters.`;
  if (text.length > TAG_MAX) return `Use at most ${TAG_MAX} characters.`;
  if (!/^[A-Za-z0-9 .!?&'+-]+$/.test(text)) return "Use letters, numbers, spaces and . ! ? & ' + -";
  if (text !== text.trim() || text.includes("  ")) return "Take out the extra spaces.";
  if (!/[A-Za-z0-9]/.test(text)) return "Use at least one letter or number.";
  const plain = text.toLowerCase().replace(/[0-9!+]/g, (c) => SWAPS[c] ?? c);
  const words = plain.split(/[^a-z]+/).filter(Boolean);
  const joined = words.join("");
  if ([...words, joined].some((word) => RESERVED.includes(word))) return "That one is taken by the people who run things.";
  // Repeated letters count once too, so "fuuuck" doesn't get through.
  const squeezed = joined.replace(/(.)\1+/g, "$1");
  if (ANYWHERE.some((bad) => joined.includes(bad) || squeezed.includes(bad)) || [...words, joined].some((word) => WORDS.includes(word))) {
    return "Pick something nicer.";
  }
  return null;
}

export function isTag(tag: any): tag is Tag {
  return !!tag && tagProblem(tag.text) === null && Object.hasOwn(TAG_COLORS, tag.color) && Object.hasOwn(TAG_BOARDS, tag.board);
}
