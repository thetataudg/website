// The skin of somebody who is playing right now, for the who's online list.
// Public, like the list itself. Only answers for players on the server, so it
// can't be used to fetch skins in general.
import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { notFound } from "@/lib/httpError";
import logger from "@/lib/logger";
import { serverAddress } from "@/lib/minecraft/accounts";
import { fetchSkin } from "@/lib/minecraft/mojang";
import { serverStatus } from "@/lib/minecraft/ping";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: { uuid: string } }) {
  try {
    const { who } = await serverStatus(serverAddress());
    const skin = who.some((p) => p.uuid === params.uuid) ? await fetchSkin(params.uuid) : null;
    if (!skin) throw notFound("No skin to show.");
    return new NextResponse(skin, {
      headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=3600" },
    });
  } catch (err: any) {
    logger.error({ err }, "Failed to load an online player's skin");
    return apiErrorResponse(err);
  }
}
