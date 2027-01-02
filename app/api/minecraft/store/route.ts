// The Minecraft store, paid in gears earned in the game. GET shows it to
// anybody, with their own gears if they are signed in. POST buys one thing.
// PUT puts on a title or name plate they own, or writes their own name tag. See lib/minecraft/store.ts.
import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { getMemberByClerk } from "@/lib/checkinAuth";
import logger from "@/lib/logger";
import { buy, storeFor, wear, writeTag } from "@/lib/minecraft/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    // Looking around needs no account.
    const member = await getMemberByClerk(req).catch(() => null);
    return NextResponse.json(await storeFor(member));
  } catch (err: any) {
    logger.error({ err }, "Failed to load the Minecraft store");
    return apiErrorResponse(err);
  }
}

export async function POST(req: Request) {
  try {
    const member = await getMemberByClerk(req);
    const body = await req.json().catch(() => ({}));
    const result = await buy(member, { key: body?.key, item: body?.item, price: body?.price });
    logger.info({ memberId: String(member._id), item: body?.item, state: result.state }, "Minecraft store order");
    return NextResponse.json(result);
  } catch (err: any) {
    logger.error({ err }, "Failed to buy in the Minecraft store");
    return apiErrorResponse(err);
  }
}

export async function PUT(req: Request) {
  try {
    const member = await getMemberByClerk(req);
    const body = await req.json().catch(() => ({}));
    return NextResponse.json(body?.tag ? await writeTag(member, body.tag) : await wear(member, body?.kind, body?.item));
  } catch (err: any) {
    logger.error({ err }, "Failed to change a Minecraft name style");
    return apiErrorResponse(err);
  }
}
