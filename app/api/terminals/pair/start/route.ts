// A new Raspberry Pi asking to become a check-in terminal.
//
// Unauthenticated by necessity: the Pi has no credentials yet. All it gets is
// a code to put on its screen and a secret to poll with. Nothing happens to
// the chapter until an officer types that code into the app (`claim`), so a
// stranger calling this only creates a pending row that expires.
import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { connectDB } from "@/lib/db";
import logger from "@/lib/logger";
import Terminal from "@/lib/models/Terminal";
import { clientKey, rateLimit } from "@/lib/rateLimit";
import { generatePairingCode, hashPollSecret } from "@/lib/terminals";

const PAIRING_LIFETIME_MS = 15 * 60 * 1000;

export async function POST(req: Request) {
  try {
    const limit = rateLimit(`terminal-pair:${clientKey(req)}`, 10, 600);
    if (!limit.ok) {
      return NextResponse.json(
        { error: "Too many pairing attempts. Try again shortly." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
      );
    }

    let deviceName = "";
    try {
      const body = await req.json();
      if (typeof body?.deviceName === "string") deviceName = body.deviceName.slice(0, 60);
    } catch {
      // Optional.
    }

    await connectDB();
    // Sweep abandoned attempts while we're here.
    await Terminal.deleteMany({
      status: "pending",
      "pairing.expiresAt": { $lt: new Date() },
    });

    const code = generatePairingCode();
    const pollSecret = randomBytes(24).toString("hex");
    const expiresAt = new Date(Date.now() + PAIRING_LIFETIME_MS);

    await Terminal.create({
      status: "pending",
      pairing: {
        code,
        pollSecretHash: hashPollSecret(pollSecret),
        expiresAt,
        delivered: false,
        deviceName,
      },
    });

    logger.info({ deviceName }, "Terminal pairing started");
    return NextResponse.json({ code, pollSecret, expiresAt }, { status: 200 });
  } catch (err: any) {
    logger.error({ err }, "Failed to start terminal pairing");
    return apiErrorResponse(err);
  }
}
