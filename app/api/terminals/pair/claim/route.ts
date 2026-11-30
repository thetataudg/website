// An officer adopting a Pi: they read the code off its screen, type it into
// the app, and name it.
import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { getMemberByClerk } from "@/lib/checkinAuth";
import { connectDB } from "@/lib/db";
import { isOfficerActor } from "@/lib/events/permissions";
import logger from "@/lib/logger";
import Terminal from "@/lib/models/Terminal";
import {
  allocateBeaconMajor,
  normalizePairingCode,
  serializeTerminal,
} from "@/lib/terminals";

export async function POST(req: Request) {
  try {
    const actor = await getMemberByClerk(req);
    if (!isOfficerActor(actor)) {
      return NextResponse.json({ error: "Only officers can add terminals." }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const code = normalizePairingCode(body?.code);
    const name = typeof body?.name === "string" ? body.name.trim().slice(0, 40) : "";
    if (!code) {
      return NextResponse.json({ error: "Enter the code shown on the terminal." }, { status: 400 });
    }
    if (!name) {
      return NextResponse.json({ error: "Give the terminal a name." }, { status: 400 });
    }

    await connectDB();
    const pending = await Terminal.findOne({
      status: "pending",
      "pairing.code": code,
      "pairing.expiresAt": { $gt: new Date() },
    }).lean<any>();
    if (!pending) {
      return NextResponse.json(
        { error: "That code didn't match a terminal. Check the screen and try again." },
        { status: 404 }
      );
    }

    const beaconMajor = await allocateBeaconMajor();
    const now = new Date();
    await Terminal.updateOne(
      { _id: pending._id, status: "pending" },
      {
        $set: {
          status: "active",
          name,
          beaconMajor,
          pairedAt: now,
          pairedBy: actor._id,
        },
      }
    );

    const terminal = await Terminal.findById(pending._id).lean<any>();
    logger.info(
      { terminalId: pending._id.toString(), by: actor._id?.toString(), name },
      "Terminal paired"
    );
    return NextResponse.json({ terminal: serializeTerminal(terminal) }, { status: 200 });
  } catch (err: any) {
    logger.error({ err }, "Failed to claim terminal");
    return apiErrorResponse(err);
  }
}
