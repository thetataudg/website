// lib/minecraft/mojang.ts
// Looks a username up with Mojang, so a typo is caught here rather than
// becoming a whitelist entry nobody can use.
import { HttpError, badRequest } from "@/lib/httpError";
import logger from "@/lib/logger";
import { isUsername, normalizeUuid } from "@/lib/minecraft/username";

const LOOKUP_URL =
  "https://api.minecraftservices.com/minecraft/profile/lookup/name";

export interface MinecraftProfile {
  uuid: string;
  username: string;
}

export async function lookupProfile(input: unknown): Promise<MinecraftProfile> {
  const name = String(input ?? "").trim();
  if (!isUsername(name)) {
    throw badRequest("Enter your Minecraft Java username.");
  }

  let res: Response;
  let body: any;
  try {
    res = await fetch(`${LOOKUP_URL}/${encodeURIComponent(name)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });
    body = await res.json().catch(() => null);
  } catch (err) {
    logger.warn({ err }, "Minecraft username lookup failed");
    throw lookupDown();
  }

  if (res.status === 404) {
    throw badRequest(`There is no Minecraft Java account named ${name}.`);
  }
  const uuid = normalizeUuid(body?.id);
  // The name goes into a console command, so Mojang's spelling is checked too.
  if (!res.ok || !/^[0-9a-f]{32}$/.test(uuid) || !isUsername(body?.name)) {
    logger.warn({ status: res.status }, "Unexpected Minecraft username lookup reply");
    throw lookupDown();
  }
  return { uuid, username: body.name };
}

/// 424 rather than a 5xx so `apiErrorResponse` passes the sentence on.
function lookupDown() {
  return new HttpError(424, "Minecraft's account lookup isn't responding. Try again in a minute.");
}

/// The player's skin image, or null if Mojang has none to give.
export async function fetchSkin(uuid: string): Promise<ArrayBuffer | null> {
  const init = { cache: "no-store" as const, signal: AbortSignal.timeout(6000) };
  const profile = await fetch(
    `https://sessionserver.mojang.com/session/minecraft/profile/${encodeURIComponent(uuid)}`,
    init
  );
  if (profile.status !== 200) return null;
  const { properties } = await profile.json();
  const encoded = properties?.find((p: any) => p?.name === "textures")?.value;
  if (typeof encoded !== "string") return null;
  const url = JSON.parse(Buffer.from(encoded, "base64").toString("utf8"))?.textures?.SKIN?.url;
  if (typeof url !== "string") return null;
  const { hostname, pathname } = new URL(url);
  if (hostname !== "textures.minecraft.net") return null;
  const skin = await fetch(`https://textures.minecraft.net${pathname}`, init);
  return skin.ok ? skin.arrayBuffer() : null;
}
