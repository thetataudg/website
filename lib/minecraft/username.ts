// lib/minecraft/username.ts
// Minecraft names and ids. No imports, so the page can use it too.

/// What Mojang allows. Also what keeps a name safe to put in a console
/// command: no spaces, slashes or line breaks can get through.
const USERNAME = /^[A-Za-z0-9_]{2,16}$/;

export function isUsername(value: unknown): value is string {
  return typeof value === "string" && USERNAME.test(value);
}

/// Mojang sends ids without dashes and whitelist.json has them with.
export function normalizeUuid(value: unknown): string {
  return String(value ?? "").replace(/-/g, "").toLowerCase();
}
