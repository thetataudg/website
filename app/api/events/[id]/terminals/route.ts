// Pointing check-in terminals at one event.
//
// Assigning a terminal is the whole setup: within a few seconds the Pi hears
// about it, rewrites the sticker on top of it, starts its Bluetooth signal and
// puts the event on its screen. Assigning does not start the event; the
// lifecycle sweep does that at the event's start time, and taps before then
// get "hasn't opened yet". Assignments lapse on their own when the event ends.
//
// A terminal is on one event at a time, so assigning one that is already on a
// different event moves it.
import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { canManageCheckIn, getMemberByClerk, toEventId } from "@/lib/checkinAuth";
import { connectDB } from "@/lib/db";
import logger from "@/lib/logger";
import Event from "@/lib/models/Event";
import Terminal from "@/lib/models/Terminal";
import {
  assignmentHasLapsed,
  clearAssignment,
  retireTerminalBooths,
  serializeTerminal,
} from "@/lib/terminals";

async function loadForOfficer(req: Request, id: string) {
  const actor = await getMemberByClerk(req);
  const eventId = toEventId(id);
  if (!eventId) return { error: NextResponse.json({ error: "Event not found" }, { status: 404 }) };
  await connectDB();
  const event = await Event.collection.findOne({ _id: eventId });
  if (!event) return { error: NextResponse.json({ error: "Event not found" }, { status: 404 }) };
  if (!(await canManageCheckIn(actor, event))) {
    return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  return { actor, eventId, event };
}

async function listFor(event: any) {
  const terminals = await Terminal.find({ status: "active" }).sort({ name: 1 }).lean<any[]>();
  const otherIds = terminals
    .map((t) => t.assignment?.eventId)
    .filter((id) => id && id.toString() !== event._id.toString());
  const others = otherIds.length
    ? await Event.find({ _id: { $in: otherIds } }).select("name").lean<any[]>()
    : [];
  const byId = new Map<string, any>(others.map((e) => [e._id.toString(), e]));
  byId.set(event._id.toString(), event);
  return terminals.map((t) => serializeTerminal(t, byId));
}

function idsFrom(body: any): mongoose.Types.ObjectId[] | null {
  if (!Array.isArray(body?.terminalIds)) return null;
  return body.terminalIds
    .filter((id: unknown) => typeof id === "string" && mongoose.Types.ObjectId.isValid(id))
    .map((id: string) => new mongoose.Types.ObjectId(id));
}

export async function GET(req: Request, { params }: { params: { id: string } }) {
  try {
    const loaded = await loadForOfficer(req, params.id);
    if (loaded.error) return loaded.error;
    return NextResponse.json({ terminals: await listFor(loaded.event) }, { status: 200 });
  } catch (err: any) {
    logger.error({ err }, "Failed to list event terminals");
    return apiErrorResponse(err);
  }
}

/** Body: `{ terminalIds: [...] }`, or `{ all: true }` for every terminal. */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  try {
    const loaded = await loadForOfficer(req, params.id);
    if (loaded.error) return loaded.error;
    const { actor, eventId, event } = loaded as any;

    if (assignmentHasLapsed(event)) {
      return NextResponse.json(
        { error: "This event is over, so terminals can't be pointed at it." },
        { status: 400 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const ids = body?.all === true ? null : idsFrom(body);
    if (ids && ids.length === 0) {
      return NextResponse.json({ error: "Pick at least one terminal." }, { status: 400 });
    }

    const filter: any = { status: "active" };
    if (ids) filter._id = { $in: ids };
    const terminals = await Terminal.find(filter).lean<any[]>();

    const now = new Date();
    for (const terminal of terminals) {
      const previous = terminal.assignment?.eventId;
      if (previous && previous.toString() !== eventId.toString()) {
        await retireTerminalBooths(previous, terminal._id);
      }
      await Terminal.updateOne(
        { _id: terminal._id },
        {
          $set: {
            "assignment.eventId": eventId,
            "assignment.assignedAt": now,
            "assignment.assignedBy": actor._id || null,
          },
        }
      );
    }

    logger.info(
      { eventId, count: terminals.length, by: actor._id?.toString() },
      "Assigned terminals to event"
    );
    return NextResponse.json({ terminals: await listFor(event) }, { status: 200 });
  } catch (err: any) {
    logger.error({ err }, "Failed to assign terminals");
    return apiErrorResponse(err);
  }
}

/** Body: `{ terminalIds: [...] }`; none means every terminal on this event. */
export async function DELETE(req: Request, { params }: { params: { id: string } }) {
  try {
    const loaded = await loadForOfficer(req, params.id);
    if (loaded.error) return loaded.error;
    const { eventId, event } = loaded as any;

    const body = await req.json().catch(() => ({}));
    const ids = idsFrom(body);
    const filter: any = { status: "active", "assignment.eventId": eventId };
    if (ids && ids.length) filter._id = { $in: ids };

    const terminals = await Terminal.find(filter).lean<any[]>();
    for (const terminal of terminals) {
      await clearAssignment(terminal);
    }

    return NextResponse.json({ terminals: await listFor(event) }, { status: 200 });
  } catch (err: any) {
    logger.error({ err }, "Failed to unassign terminals");
    return apiErrorResponse(err);
  }
}
