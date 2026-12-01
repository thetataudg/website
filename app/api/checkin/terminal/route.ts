// A member checking in at a terminal over Bluetooth.
//
// The phone heard the terminal's rolling code in its advert and sends it here
// with the member's session. The code is the proof they are standing at the
// terminal; the session says who they are. As with tags, the member checked in
// is always the caller, never an id from the body.
import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { getMemberByClerk } from "@/lib/checkinAuth";
import { canonicalCheckInSource } from "@/lib/checkinSource";
import { connectDB } from "@/lib/db";
import { TERMINAL_CLOSE_GRACE_MS, selfCheckIn } from "@/lib/events/selfCheckIn";
import logger from "@/lib/logger";
import Event from "@/lib/models/Event";
import Terminal from "@/lib/models/Terminal";
import { rateLimit } from "@/lib/rateLimit";
import { assignmentHasLapsed, verifyBluetoothCode } from "@/lib/terminals";

export async function POST(req: Request) {
  try {
    const actor = await getMemberByClerk(req);
    const memberKey = actor._id?.toString() || "";
    if (!rateLimit(`terminal-checkin:${memberKey}`, 10, 60).ok) {
      return NextResponse.json(
        { error: "Give it a second and try again.", reason: "throttled" },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const major = Number(body?.terminal);
    const code = typeof body?.code === "string" ? body.code.toLowerCase() : "";
    if (!Number.isInteger(major) || major < 1 || major > 65535 || !code) {
      return NextResponse.json({ error: "terminal and code are required" }, { status: 400 });
    }

    await connectDB();
    const terminal = await Terminal.findOne({ status: "active", beaconMajor: major }).lean<any>();
    if (!terminal || !verifyBluetoothCode(terminal, code)) {
      return NextResponse.json(
        {
          error: "Couldn't confirm you're at the terminal. Move closer and try again.",
          reason: "bad-code",
        },
        { status: 400 }
      );
    }

    const event = terminal.assignment?.eventId
      ? await Event.collection.findOne({ _id: terminal.assignment.eventId })
      : null;
    if (!event || assignmentHasLapsed(event)) {
      return NextResponse.json(
        {
          error: "This terminal isn't set up for an event right now.",
          reason: "unassigned",
        },
        { status: 404 }
      );
    }

    const result = await selfCheckIn({
      event,
      actor,
      source: canonicalCheckInSource("bluetooth"),
      boothLabel: terminal.name || null,
      terminalId: terminal._id,
      graceMs: TERMINAL_CLOSE_GRACE_MS,
      extra: { terminal: { name: terminal.name || "" } },
    });

    if (result.body.status === "checked-in") {
      logger.info(
        {
          eventId: event._id,
          memberId: memberKey,
          terminal: terminal.name,
        },
        "Checked in member via terminal Bluetooth"
      );
    }
    return NextResponse.json(result.body, { status: result.status });
  } catch (err: any) {
    logger.error({ err }, "Failed terminal Bluetooth check-in");
    return apiErrorResponse(err);
  }
}
