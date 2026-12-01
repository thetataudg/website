// A terminal stopping check-in from its own screen.
import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { connectDB } from "@/lib/db";
import logger from "@/lib/logger";
import { authenticateTerminal, clearAssignment } from "@/lib/terminals";

export async function POST(req: Request) {
  try {
    await connectDB();
    const terminal = await authenticateTerminal(req);
    if (!terminal) {
      return NextResponse.json({ error: "Unknown terminal" }, { status: 401 });
    }
    if (terminal.assignment?.eventId) {
      await clearAssignment(terminal);
      logger.info({ terminalId: terminal._id.toString() }, "Terminal unassigned from its screen");
    }
    return NextResponse.json({ status: "unassigned" }, { status: 200 });
  } catch (err: any) {
    logger.error({ err }, "Failed terminal self-unassign");
    return apiErrorResponse(err);
  }
}
