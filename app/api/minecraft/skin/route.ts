// The signed-in member's own Minecraft skin, so the page can draw them.
// Passed through rather than linked: browsers can't read pixels from Mojang's
// image host, and this way it never sees who is visiting.
import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { getMemberByClerk } from "@/lib/checkinAuth";
import { notFound } from "@/lib/httpError";
import logger from "@/lib/logger";
import { accountFor } from "@/lib/minecraft/accounts";
import { fetchSkin } from "@/lib/minecraft/mojang";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const member = await getMemberByClerk(req);
    const account = await accountFor(member._id);
    const skin = account ? await fetchSkin(account.uuid) : null;
    if (!skin) throw notFound("No skin to show.");
    return new NextResponse(skin, {
      headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=600" },
    });
  } catch (err: any) {
    logger.error({ err }, "Failed to load Minecraft skin");
    return apiErrorResponse(err);
  }
}
