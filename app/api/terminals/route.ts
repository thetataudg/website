// The chapter's check-in terminals, for the officer screens in the app.
//
// Listing is open to anyone who can run a door (officers and committee
// heads), since they are the ones assigning terminals to their events.
// Adding, renaming and removing terminals is officers only.
import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { getMemberByClerk } from "@/lib/checkinAuth";
import { connectDB } from "@/lib/db";
import { headCommitteeIdsFor, isOfficerActor } from "@/lib/events/permissions";
import logger from "@/lib/logger";
import Event from "@/lib/models/Event";
import Terminal from "@/lib/models/Terminal";
import { serializeTerminal } from "@/lib/terminals";

export async function GET(req: Request) {
  try {
    const actor = await getMemberByClerk(req);
    const officer = isOfficerActor(actor);
    if (!officer && (await headCommitteeIdsFor(actor)).size === 0) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    await connectDB();
    const terminals = await Terminal.find({ status: "active" })
      .sort({ name: 1 })
      .lean<any[]>();
    const eventIds = terminals
      .map((t) => t.assignment?.eventId)
      .filter(Boolean);
    const events = eventIds.length
      ? await Event.find({ _id: { $in: eventIds } }).select("name").lean<any[]>()
      : [];
    const byId = new Map(events.map((e) => [e._id.toString(), e]));

    return NextResponse.json(
      {
        terminals: terminals.map((t) => serializeTerminal(t, byId)),
        canManageTerminals: officer,
      },
      { status: 200 }
    );
  } catch (err: any) {
    logger.error({ err }, "Failed to list terminals");
    return apiErrorResponse(err);
  }
}
