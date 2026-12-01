// A terminal pointing itself at an event, from someone tapping it on the
// terminal's own screen.
//
// Limited to the events the screen's picker offers (`pickableEvents`): today,
// not cancelled, not over. Anything else is still the app's job, where an
// officer's permissions apply. Like assigning from the app, this does not
// start the event; the lifecycle sweep does that at its start time.
import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { connectDB } from "@/lib/db";
import logger from "@/lib/logger";
import Terminal from "@/lib/models/Terminal";
import { authenticateTerminal, pickableEvents, retireTerminalBooths } from "@/lib/terminals";

export async function POST(req: Request) {
  try {
    await connectDB();
    const terminal = await authenticateTerminal(req);
    if (!terminal) {
      return NextResponse.json({ error: "Unknown terminal" }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const eventId = typeof body?.eventId === "string" ? body.eventId : "";
    if (!mongoose.Types.ObjectId.isValid(eventId)) {
      return NextResponse.json({ error: "eventId is required" }, { status: 400 });
    }

    const allowed = (await pickableEvents()).find((e: any) => e._id.toString() === eventId);
    if (!allowed) {
      return NextResponse.json(
        { error: "That event can't be started from the terminal." },
        { status: 400 }
      );
    }

    const previous = terminal.assignment?.eventId;
    if (previous && previous.toString() !== eventId) {
      await retireTerminalBooths(previous, terminal._id);
    }
    await Terminal.updateOne(
      { _id: terminal._id },
      {
        $set: {
          "assignment.eventId": allowed._id,
          "assignment.assignedAt": new Date(),
          "assignment.assignedBy": null,
        },
      }
    );

    logger.info(
      { terminalId: terminal._id.toString(), eventId },
      "Terminal assigned itself from its screen"
    );
    return NextResponse.json({ status: "assigned" }, { status: 200 });
  } catch (err: any) {
    logger.error({ err }, "Failed terminal self-assign");
    return apiErrorResponse(err);
  }
}
