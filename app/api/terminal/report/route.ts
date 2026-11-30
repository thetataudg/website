// A terminal telling the server how its sticker write went, so the officer
// screens can say "ready" or "sticker not found" before anyone reaches the
// door.
import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { connectDB } from "@/lib/db";
import logger from "@/lib/logger";
import Terminal from "@/lib/models/Terminal";
import { authenticateTerminal } from "@/lib/terminals";

const TAG_STATES = new Set(["unknown", "ok", "missing", "error", "idle"]);

export async function POST(req: Request) {
  try {
    await connectDB();
    const terminal = await authenticateTerminal(req);
    if (!terminal) {
      return NextResponse.json({ error: "Unknown terminal" }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const set: Record<string, unknown> = { lastSeenAt: new Date() };
    if (typeof body?.version === "string") set.softwareVersion = body.version.slice(0, 40);
    if (body?.tag && TAG_STATES.has(body.tag.state)) {
      set["tag.state"] = body.tag.state;
      set["tag.url"] = typeof body.tag.url === "string" ? body.tag.url.slice(0, 200) : "";
      set["tag.message"] =
        typeof body.tag.message === "string" ? body.tag.message.slice(0, 200) : "";
      set["tag.writtenAt"] = new Date();
    }
    await Terminal.updateOne({ _id: terminal._id }, { $set: set });

    if (body?.tag?.state === "error" || body?.tag?.state === "missing") {
      logger.warn(
        { terminalId: terminal._id.toString(), tag: body.tag },
        "Terminal could not write its sticker"
      );
    }
    return NextResponse.json({ status: "ok" }, { status: 200 });
  } catch (err: any) {
    logger.error({ err }, "Failed terminal report");
    return apiErrorResponse(err);
  }
}
