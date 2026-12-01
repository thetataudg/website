// What the terminals a phone can hear are doing, for the member.
//
// The app calls this when it hears a terminal (in the foreground) or when iOS
// wakes it on walking into range (in the background), and only offers a
// check-in, or posts the notification, when a terminal is on an open event the
// member isn't already checked in to. So an idle terminal never nags anyone.
//
// `?major=12,345` names the terminals heard. Nothing here is a secret: event
// names are already on the member calendar.
import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { getMemberByClerk } from "@/lib/checkinAuth";
import { connectDB } from "@/lib/db";
import { TERMINAL_CLOSE_GRACE_MS, selfCheckInBlocker } from "@/lib/events/selfCheckIn";
import logger from "@/lib/logger";
import Event from "@/lib/models/Event";
import Terminal from "@/lib/models/Terminal";

export async function GET(req: Request) {
  try {
    const actor = await getMemberByClerk(req);
    const majors = (new URL(req.url).searchParams.get("major") || "")
      .split(",")
      .map((value) => Number(value))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 65535)
      .slice(0, 20);
    if (!majors.length) {
      return NextResponse.json({ terminals: [] }, { status: 200 });
    }

    await connectDB();
    const terminals = await Terminal.find({
      status: "active",
      beaconMajor: { $in: majors },
    }).lean<any[]>();
    const eventIds = terminals.map((t) => t.assignment?.eventId).filter(Boolean);
    const events = eventIds.length
      ? await Event.collection
          .find(
            { _id: { $in: eventIds } },
            { projection: { name: 1, status: 1, startTime: 1, endTime: 1, "attendees.memberId": 1 } }
          )
          .toArray()
      : [];
    const byId = new Map(events.map((e: any) => [e._id.toString(), e]));
    const me = actor._id?.toString();

    return NextResponse.json(
      {
        terminals: terminals.map((t) => {
          const event = t.assignment?.eventId ? byId.get(t.assignment.eventId.toString()) : null;
          const open = !!event && !selfCheckInBlocker(event, Date.now(), TERMINAL_CLOSE_GRACE_MS);
          const checkedIn =
            !!event &&
            Array.isArray(event.attendees) &&
            event.attendees.some((a: any) => a.memberId?.toString() === me);
          return {
            major: t.beaconMajor,
            name: t.name || "Terminal",
            event: event ? { id: event._id.toString(), name: event.name } : null,
            open,
            checkedIn,
          };
        }),
      },
      { status: 200 }
    );
  } catch (err: any) {
    logger.error({ err }, "Failed nearby terminal lookup");
    return apiErrorResponse(err);
  }
}
