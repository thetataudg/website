// The skin of a friend the signed-in member has whitelisted, for the face
// next to their name. Only the member's own friends, so it can't be used to
// fetch skins in general.
import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { getMemberByClerk } from "@/lib/checkinAuth";
import { notFound } from "@/lib/httpError";
import logger from "@/lib/logger";
import { guestsOf } from "@/lib/minecraft/accounts";
import { fetchSkin } from "@/lib/minecraft/mojang";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: { id: string } }) {
  try {
    const member = await getMemberByClerk(req);
    const friend = (await guestsOf(member._id)).find((row) => String(row._id) === params.id);
    const skin = friend ? await fetchSkin(friend.uuid) : null;
    if (!skin) throw notFound("No skin to show.");
    return new NextResponse(skin, {
      headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=600" },
    });
  } catch (err: any) {
    logger.error({ err }, "Failed to load a friend's skin");
    return apiErrorResponse(err);
  }
}
