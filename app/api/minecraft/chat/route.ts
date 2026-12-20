// A member saying something in the game's chat from the website. It is only
// ever shown as text: nothing typed here runs as a command.
import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { getMemberByClerk } from "@/lib/checkinAuth";
import { badRequest, forbidden, HttpError } from "@/lib/httpError";
import logger from "@/lib/logger";
import { accountFor, serverAddress } from "@/lib/minecraft/accounts";
import { cleanMessage } from "@/lib/minecraft/chat";
import { isEligible } from "@/lib/minecraft/eligibility";
import { pelicanConfigured, sayInGame } from "@/lib/minecraft/pelican";
import { serverStatus } from "@/lib/minecraft/ping";
import { rateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

/// 424 rather than a 5xx so `apiErrorResponse` passes the sentence on.
const unreachable = () => new HttpError(424, "Can't reach the server right now. Your message wasn't sent.");

export async function POST(req: Request) {
  try {
    const member = await getMemberByClerk(req);
    if (!isEligible(member)) throw forbidden("Only active members and alumni can chat.");
    const message = cleanMessage((await req.json().catch(() => ({})))?.message);
    if (!message) throw badRequest("Type a message first.");
    if (message.startsWith("/")) throw badRequest("Commands don't work here.");
    if (!rateLimit(`minecraft-chat:${member._id}`, 8, 60).ok) {
      throw new HttpError(429, "Slow down a little. Try again in a minute.");
    }
    if (!pelicanConfigured()) throw unreachable();

    const account = await accountFor(member._id);
    const name = account?.username ?? (cleanMessage(member.fName) || "Member");
    await sayInGame(name, message).catch((err) => {
      logger.warn({ err }, "Website chat did not reach the game server");
      throw unreachable();
    });
    logger.info({ memberId: String(member._id), message }, "Website chat sent to Minecraft");
    const { online, players } = await serverStatus(serverAddress());
    return NextResponse.json({ name, message, players: online ? players : null });
  } catch (err: any) {
    logger.error({ err }, "Failed to send Minecraft chat");
    return apiErrorResponse(err);
  }
}
