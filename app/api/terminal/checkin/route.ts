// Checking a member in by name on the terminal's screen.
//
// The terminal only ever stands at the door, so someone typing a name into it
// is there in person; that is what stands in for a tag tap or a Bluetooth
// code. The same rules as every other self check-in apply (event open,
// member active, once per member), and the row is marked as a name search so
// the roster can tell it apart.
import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { canonicalCheckInSource } from "@/lib/checkinSource";
import { connectDB } from "@/lib/db";
import { TERMINAL_CLOSE_GRACE_MS, selfCheckIn } from "@/lib/events/selfCheckIn";
import logger from "@/lib/logger";
import Event from "@/lib/models/Event";
import Member from "@/lib/models/Member";
import { rateLimit } from "@/lib/rateLimit";
import { assignmentHasLapsed, authenticateTerminal } from "@/lib/terminals";

export async function POST(req: Request) {
  try {
    await connectDB();
    const terminal = await authenticateTerminal(req);
    if (!terminal) {
      return NextResponse.json({ error: "Unknown terminal" }, { status: 401 });
    }
    if (!rateLimit(`terminal-manual:${terminal._id}`, 30, 60).ok) {
      return NextResponse.json({ error: "Slow down a little." }, { status: 429 });
    }

    const body = await req.json().catch(() => ({}));
    const memberId = typeof body?.memberId === "string" ? body.memberId : "";
    if (!mongoose.Types.ObjectId.isValid(memberId)) {
      return NextResponse.json({ error: "memberId is required" }, { status: 400 });
    }

    const event = terminal.assignment?.eventId
      ? await Event.collection.findOne({ _id: terminal.assignment.eventId })
      : null;
    if (!event || assignmentHasLapsed(event)) {
      return NextResponse.json(
        { error: "This terminal isn't set up for an event right now.", reason: "unassigned" },
        { status: 400 }
      );
    }

    const member = await Member.findById(memberId).lean<any>();
    if (!member) {
      return NextResponse.json({ error: "Member not found" }, { status: 404 });
    }

    const result = await selfCheckIn({
      event,
      actor: member,
      source: canonicalCheckInSource("terminal"),
      boothLabel: terminal.name || null,
      terminalId: terminal._id,
      graceMs: TERMINAL_CLOSE_GRACE_MS,
      extra: { member: { name: [member.fName, member.lName].filter(Boolean).join(" ") } },
    });

    if (result.body.status === "checked-in") {
      logger.info(
        { eventId: event._id, memberId, terminal: terminal.name },
        "Checked in member by name at terminal"
      );
    }
    return NextResponse.json(result.body, { status: result.status });
  } catch (err: any) {
    logger.error({ err }, "Failed terminal name check-in");
    return apiErrorResponse(err);
  }
}
