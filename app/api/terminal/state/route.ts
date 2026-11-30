// What a terminal should be doing right now. The Pi asks every few seconds.
//
// One call carries everything the Pi acts on: which event it is on, the link
// its sticker should hold (rotated here, see `currentTagUrl`), whether its
// iBeacon should be on, and who checked in through it since it last asked, so
// the screen can greet them. Asking also counts as the terminal's heartbeat.
import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { connectDB } from "@/lib/db";
import { selfCheckInBlocker } from "@/lib/events/selfCheckIn";
import logger from "@/lib/logger";
import Event from "@/lib/models/Event";
import Member from "@/lib/models/Member";
import Terminal from "@/lib/models/Terminal";
import {
  BLUETOOTH_WINDOW_SECONDS,
  TERMINAL_BEACON_UUID,
  TERMINAL_SERVICE_UUID32,
  assignmentHasLapsed,
  authenticateTerminal,
  clearAssignment,
  currentTagUrl,
  idleTagUrl,
} from "@/lib/terminals";

const POLL_SECONDS = 3;

export async function GET(req: Request) {
  try {
    await connectDB();
    const terminal = await authenticateTerminal(req);
    if (!terminal) {
      return NextResponse.json({ error: "Unknown terminal" }, { status: 401 });
    }

    const now = Date.now();
    await Terminal.updateOne({ _id: terminal._id }, { $set: { lastSeenAt: new Date(now) } });

    const base = {
      serverTime: new Date(now),
      pollSeconds: POLL_SECONDS,
      terminal: {
        id: terminal._id.toString(),
        name: terminal.name,
        beaconMajor: terminal.beaconMajor,
        beaconUuid: TERMINAL_BEACON_UUID,
        serviceUuid32: TERMINAL_SERVICE_UUID32,
        bluetoothWindowSeconds: BLUETOOTH_WINDOW_SECONDS,
      },
    };

    let event: any = null;
    const eventId = terminal.assignment?.eventId;
    if (eventId) {
      event = await Event.collection.findOne({ _id: eventId });
      if (assignmentHasLapsed(event, now)) {
        await clearAssignment(terminal);
        event = null;
      }
    }

    if (!event) {
      return NextResponse.json(
        {
          ...base,
          event: null,
          tag: { url: idleTagUrl(), rotatesAt: null },
          beacon: { active: false },
          welcomes: [],
        },
        { status: 200 }
      );
    }

    const tag = await currentTagUrl({ ...terminal, assignment: terminal.assignment }, event, now);
    const blocker = selfCheckInBlocker(event, now);

    // Who came in through this terminal since the Pi last asked. Capped at a
    // minute back so a Pi that was offline doesn't replay a whole meeting.
    const sinceParam = new URL(req.url).searchParams.get("since");
    const sinceMs = Math.max(
      sinceParam ? new Date(sinceParam).getTime() || 0 : 0,
      now - 60_000
    );
    const recent = (Array.isArray(event.attendees) ? event.attendees : [])
      .filter(
        (a: any) =>
          a.terminalId &&
          a.terminalId.toString() === terminal._id.toString() &&
          new Date(a.checkedInAt).getTime() > sinceMs
      )
      .sort(
        (a: any, b: any) =>
          new Date(a.checkedInAt).getTime() - new Date(b.checkedInAt).getTime()
      );
    const members = recent.length
      ? await Member.find({ _id: { $in: recent.map((a: any) => a.memberId) } })
          .select("fName")
          .lean<any[]>()
      : [];
    const names = new Map(members.map((m) => [m._id.toString(), m.fName]));

    const attendeeCount = Array.isArray(event.attendees) ? event.attendees.length : 0;

    return NextResponse.json(
      {
        ...base,
        event: {
          id: event._id.toString(),
          name: event.name,
          startTime: event.startTime,
          endTime: event.endTime,
          status: event.status,
          open: !blocker,
          closedReason: blocker?.reason || null,
          attendeeCount,
        },
        tag,
        // The iBeacon is what wakes members' phones for the "check in"
        // notification, so it is only on while a check-in would succeed.
        beacon: { active: !blocker },
        welcomes: recent.map((a: any) => ({
          name: names.get(a.memberId.toString()) || "Brother",
          at: a.checkedInAt,
        })),
      },
      { status: 200 }
    );
  } catch (err: any) {
    logger.error({ err }, "Failed to serve terminal state");
    return apiErrorResponse(err);
  }
}
