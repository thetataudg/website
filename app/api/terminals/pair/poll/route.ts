// The Pi waiting for an officer to claim it. Returns its credentials exactly
// once, then forgets the pairing.
import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { connectDB } from "@/lib/db";
import logger from "@/lib/logger";
import Terminal from "@/lib/models/Terminal";
import {
  TERMINAL_BEACON_UUID,
  TERMINAL_SERVICE_UUID32,
  hashPollSecret,
  normalizePairingCode,
  terminalSecret,
} from "@/lib/terminals";

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const code = normalizePairingCode(body?.code);
    const pollSecret = typeof body?.pollSecret === "string" ? body.pollSecret : "";
    if (!code || !pollSecret) {
      return NextResponse.json({ error: "code and pollSecret are required" }, { status: 400 });
    }

    await connectDB();
    const terminal = await Terminal.findOne({
      "pairing.code": code,
      "pairing.pollSecretHash": hashPollSecret(pollSecret),
    }).lean<any>();

    if (!terminal) {
      return NextResponse.json({ status: "expired" }, { status: 404 });
    }
    if (terminal.status === "pending") {
      if (new Date(terminal.pairing.expiresAt).getTime() < Date.now()) {
        await Terminal.deleteOne({ _id: terminal._id });
        return NextResponse.json({ status: "expired" }, { status: 404 });
      }
      return NextResponse.json({ status: "waiting" }, { status: 200 });
    }

    // Claimed. Hand over the credentials and drop the pairing so the poll
    // secret can't collect them a second time.
    const cleared = await Terminal.updateOne(
      { _id: terminal._id, "pairing.delivered": false },
      { $set: { pairing: { code: null, pollSecretHash: null, expiresAt: null, delivered: true, deviceName: "" } } }
    );
    if (cleared.modifiedCount === 0) {
      return NextResponse.json({ status: "expired" }, { status: 404 });
    }

    logger.info({ terminalId: terminal._id.toString() }, "Terminal collected its credentials");
    return NextResponse.json(
      {
        status: "paired",
        terminal: {
          id: terminal._id.toString(),
          name: terminal.name,
          secret: terminalSecret(terminal),
          beaconMajor: terminal.beaconMajor,
          beaconUuid: TERMINAL_BEACON_UUID,
          serviceUuid32: TERMINAL_SERVICE_UUID32,
        },
      },
      { status: 200 }
    );
  } catch (err: any) {
    logger.error({ err }, "Failed terminal pairing poll");
    return apiErrorResponse(err);
  }
}
