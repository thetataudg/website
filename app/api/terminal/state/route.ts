// What a terminal should be doing right now. The Pi asks every few seconds.
//
// One call carries everything the Pi acts on: which event it is on, the link
// its sticker should hold (rotated here, see `currentTagUrl`), whether its
// iBeacon should be on, and who checked in through it since it last asked, so
// the screen can greet them. Asking also counts as the terminal's heartbeat.
import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { connectDB } from "@/lib/db";
import { TERMINAL_CLOSE_GRACE_MS, selfCheckInBlocker } from "@/lib/events/selfCheckIn";
import { maybePresignUrl } from "@/lib/garage";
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
  pickableEvents,
  serializePickableEvent,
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

    // Today's events, so someone at the terminal can start check-in for one
    // from its own screen (`/api/terminal/assign`).
    const events = (await pickableEvents(now)).map((candidate: any) =>
      serializePickableEvent(candidate, selfCheckInBlocker(candidate, now, TERMINAL_CLOSE_GRACE_MS))
    );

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
          events,
          event: null,
          tag: { url: idleTagUrl(), rotatesAt: null },
          beacon: { active: false },
          welcomes: [],
        },
        { status: 200 }
      );
    }

    const tag = await currentTagUrl({ ...terminal, assignment: terminal.assignment }, event, now);
    const blocker = selfCheckInBlocker(event, now, TERMINAL_CLOSE_GRACE_MS);

    // Who came in through this terminal since the Pi last asked. Capped at a
    // minute back so a Pi that was offline doesn't replay a whole meeting.
    const sinceParam = new URL(req.url).searchParams.get("since");
    const sinceMs = Math.max(
      sinceParam ? new Date(sinceParam).getTime() || 0 : 0,
      now - 60_000
    );
    const terminalAttendees = (Array.isArray(event.attendees) ? event.attendees : [])
      .filter(
        (a: any) =>
          a.terminalId &&
          a.terminalId.toString() === terminal._id.toString() &&
          Number.isFinite(new Date(a.checkedInAt).getTime())
      )
      .sort(
        (a: any, b: any) =>
          new Date(a.checkedInAt).getTime() - new Date(b.checkedInAt).getTime()
      );
    const welcomes = terminalAttendees.filter(
      (a: any) => new Date(a.checkedInAt).getTime() > sinceMs
    );
    const recentArrivals = terminalAttendees.slice(-6).reverse();
    // The screen shows only four recent faces in its quiet default view, but
    // its attendance drawer can show everyone checked in through this
    // terminal. Resolve the whole terminal-scoped list in this same poll.
    const memberIds = Array.from(
      new Set(terminalAttendees.map((attendee: any) => attendee.memberId.toString()))
    );
    const members = memberIds.length
      ? await Member.find({ _id: { $in: memberIds } })
          .select("fName lName profilePicUrl")
          .lean<any[]>()
      : [];
    const people = new Map(
      await Promise.all(
        members.map(async (member) => [
          member._id.toString(),
          {
            firstName: member.fName,
            name: [member.fName, member.lName].filter(Boolean).join(" "),
            avatarUrl: (await maybePresignUrl(member.profilePicUrl)) || "",
          },
        ] as const)
      )
    );

    const attendeeCount = Array.isArray(event.attendees) ? event.attendees.length : 0;

    return NextResponse.json(
      {
        ...base,
        events,
        event: {
          id: event._id.toString(),
          name: event.name,
          startTime: event.startTime,
          endTime: event.endTime,
          status: event.status,
          location: event.locationKind === "virtual" ? "" : event.location || "",
          // When check-in stops: the screen counts down to this once the
          // event's end time has passed.
          closesAt: new Date(new Date(event.endTime).getTime() + TERMINAL_CLOSE_GRACE_MS),
          open: !blocker,
          closedReason: blocker?.reason || null,
          attendeeCount,
        },
        tag,
        // The iBeacon is what wakes members' phones for the "check in"
        // notification, so it is only on while a check-in would succeed.
        beacon: { active: !blocker },
        welcomes: welcomes.map((a: any) => {
          const person = people.get(a.memberId.toString());
          return {
            name: person?.name || "Brother",
            firstName: person?.firstName || "Brother",
            avatarUrl: person?.avatarUrl || "",
            at: a.checkedInAt,
          };
        }),
        recentArrivals: recentArrivals.map((a: any) => {
          const person = people.get(a.memberId.toString());
          return {
            name: person?.name || "Brother",
            firstName: person?.firstName || "Brother",
            avatarUrl: person?.avatarUrl || "",
            at: a.checkedInAt,
          };
        }),
        attendees: terminalAttendees.slice().reverse().map((a: any) => {
          const person = people.get(a.memberId.toString());
          return {
            name: person?.name || "Brother",
            firstName: person?.firstName || "Brother",
            avatarUrl: person?.avatarUrl || "",
            at: a.checkedInAt,
          };
        }),
      },
      { status: 200 }
    );
  } catch (err: any) {
    logger.error({ err }, "Failed to serve terminal state");
    return apiErrorResponse(err);
  }
}
