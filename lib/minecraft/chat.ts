// lib/minecraft/chat.ts
// Turning what a member typed into something safe to show in the game.
export const MAX_MESSAGE = 200;

/// One line, no control characters, and no section signs, which the game
/// reads as colour codes.
export function cleanMessage(input: unknown): string {
  return String(input ?? "")
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}§]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_MESSAGE)
    // The cut can land in the middle of an emoji.
    .replace(/[\uD800-\uDBFF]$/, "");
}
