// Renaming, configuring and removing one terminal. Officers only.
import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { getMemberByClerk } from "@/lib/checkinAuth";
import { connectDB } from "@/lib/db";
import { isOfficerActor } from "@/lib/events/permissions";
import logger from "@/lib/logger";
import Terminal from "@/lib/models/Terminal";
import { retireTerminalBooths, serializeTerminal } from "@/lib/terminals";

async function load(req: Request, id: string) {
  const actor = await getMemberByClerk(req);
  if (!isOfficerActor(actor)) {
    return { error: NextResponse.json({ error: "Only officers can change terminals." }, { status: 403 }) };
  }
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return { error: NextResponse.json({ error: "Terminal not found" }, { status: 404 }) };
  }
  await connectDB();
  const terminal = await Terminal.findOne({ _id: id, status: "active" }).lean<any>();
  if (!terminal) {
    return { error: NextResponse.json({ error: "Terminal not found" }, { status: 404 }) };
  }
  return { actor, terminal };
}

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  try {
    const loaded = await load(req, params.id);
    if (loaded.error) return loaded.error;

    const body = await req.json().catch(() => ({}));
    const set: Record<string, unknown> = {};
    if (typeof body?.name === "string") {
      const name = body.name.trim().slice(0, 40);
      if (!name) {
        return NextResponse.json({ error: "Give the terminal a name." }, { status: 400 });
      }
      set.name = name;
    }
    if (typeof body?.requireBluetooth === "boolean") {
      set.requireBluetooth = body.requireBluetooth;
    }
    if (Object.keys(set).length) {
      await Terminal.updateOne({ _id: loaded.terminal._id }, { $set: set });
    }

    const terminal = await Terminal.findById(loaded.terminal._id).lean<any>();
    return NextResponse.json({ terminal: serializeTerminal(terminal) }, { status: 200 });
  } catch (err: any) {
    logger.error({ err }, "Failed to update terminal");
    return apiErrorResponse(err);
  }
}

/** Removes a terminal. Its credentials stop working at once. */
export async function DELETE(req: Request, { params }: { params: { id: string } }) {
  try {
    const loaded = await load(req, params.id);
    if (loaded.error) return loaded.error;
    const { terminal, actor } = loaded as any;

    await retireTerminalBooths(terminal.assignment?.eventId, terminal._id);
    await Terminal.deleteOne({ _id: terminal._id });
    logger.info(
      { terminalId: terminal._id.toString(), by: actor._id?.toString() },
      "Terminal removed"
    );
    return NextResponse.json({ status: "removed" }, { status: 200 });
  } catch (err: any) {
    logger.error({ err }, "Failed to remove terminal");
    return apiErrorResponse(err);
  }
}
