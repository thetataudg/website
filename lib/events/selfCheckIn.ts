// lib/events/selfCheckIn.ts
// A member putting themselves on an event's roll, with no officer involved.
//
// Two routes do this: tapping an NFC tag (`/api/checkin/booth`) and checking
// in over Bluetooth at a terminal (`/api/checkin/terminal`). Whatever proved
// the member was at the door (a tag token, a terminal's rolling code) is the
// caller's business. Everything after that is the same rule and lives here
// once: the event has to be running and inside its window, the member has to
// be active, and a second attempt is "already checked in", not a second row.
//
// Failures carry a `reason` alongside the message. The iOS app shows the
// message as written (these are written for a member standing at a door) and
// can branch on the reason.
import mongoose from "mongoose";
import Event from "@/lib/models/Event";
import { AUTO_COMPLETE_GRACE_MS } from "@/lib/eventLifecycle";

/** How early a door starts working, for the queue that forms before it. */
export const EARLY_WINDOW_MS = 30 * 60 * 1000;

/**
 * How long after an event's end a check-in terminal keeps taking check-ins.
 * Tighter than the general two-hour grace, which exists for the lifecycle
 * sweep: a terminal at the door counts down and closes half an hour after the
 * event ends.
 */
export const TERMINAL_CLOSE_GRACE_MS = 30 * 60 * 1000;

export type SelfCheckInResult = {
  status: number;
  body: Record<string, unknown>;
};

/** Why an event can't take a self check-in right now, or null if it can. */
export function selfCheckInBlocker(
  event: any,
  now = Date.now(),
  graceMs = AUTO_COMPLETE_GRACE_MS
): { error: string; reason: string } | null {
  if (event.status !== "ongoing") {
    return { error: "This event isn't accepting check-ins.", reason: "not-open" };
  }
  // Belt and braces behind the status check: the sweep that auto-completes
  // stale events runs on a timer, so there is a window where a finished event
  // is still `ongoing`.
  const opensAt = new Date(event.startTime).getTime() - EARLY_WINDOW_MS;
  const closesAt = new Date(event.endTime).getTime() + graceMs;
  if (now < opensAt) {
    return {
      error: "Check-in for this event hasn't opened yet.",
      reason: "too-early",
    };
  }
  if (now > closesAt) {
    return { error: "Check-in for this event has closed.", reason: "too-late" };
  }
  return null;
}

export async function selfCheckIn(opts: {
  event: any;
  actor: any;
  source: string;
  boothToken?: string | null;
  boothLabel?: string | null;
  terminalId?: mongoose.Types.ObjectId | null;
  /** Extra fields for the success body (`booth`, `terminal`). */
  extra?: Record<string, unknown>;
  /** How long after the end check-ins are still taken. */
  graceMs?: number;
}): Promise<SelfCheckInResult> {
  const { event, actor } = opts;

  const blocker = selfCheckInBlocker(event, Date.now(), opts.graceMs);
  if (blocker) return { status: 400, body: blocker };

  if (actor.status && actor.status !== "Active") {
    return {
      status: 403,
      body: {
        error: "Your membership isn't active for check-in.",
        reason: "inactive",
      },
    };
  }

  if (event.attendees && !Array.isArray(event.attendees)) {
    await Event.collection.updateOne(
      { _id: event._id },
      { $set: { attendees: [] } }
    );
  }

  const memberId = new mongoose.Types.ObjectId(actor._id);
  const update = await Event.collection.updateOne(
    { _id: event._id, "attendees.memberId": { $ne: memberId } },
    {
      $push: {
        attendees: {
          memberId,
          checkedInAt: new Date(),
          source: opts.source,
          scannerMemberId: null,
          boothToken: opts.boothToken ?? null,
          boothLabel: opts.boothLabel ?? null,
          terminalId: opts.terminalId ?? null,
        },
      },
    } as any
  );

  const payload = {
    event: { id: event._id.toString(), name: event.name },
    ...(opts.extra || {}),
  };

  if (update.matchedCount === 0) {
    return { status: 200, body: { status: "already-checked-in", ...payload } };
  }
  return { status: 200, body: { status: "checked-in", ...payload } };
}
