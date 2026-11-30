// The beacons the app should ask iOS to watch for, so walking up to any
// chapter terminal can wake it. iOS limits an app to 20 watched regions, which
// is far more terminals than a chapter will own.
import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { getMemberByClerk } from "@/lib/checkinAuth";
import { connectDB } from "@/lib/db";
import logger from "@/lib/logger";
import Terminal from "@/lib/models/Terminal";
import { TERMINAL_BEACON_UUID, TERMINAL_SERVICE_UUID32 } from "@/lib/terminals";

export async function GET(req: Request) {
  try {
    await getMemberByClerk(req);
    await connectDB();
    const terminals = await Terminal.find({ status: "active" })
      .select("beaconMajor")
      .sort({ createdAt: 1 })
      .limit(20)
      .lean<any[]>();
    return NextResponse.json(
      {
        uuid: TERMINAL_BEACON_UUID,
        serviceUuid32: TERMINAL_SERVICE_UUID32,
        majors: terminals.map((t) => t.beaconMajor),
      },
      { status: 200 }
    );
  } catch (err: any) {
    logger.error({ err }, "Failed to list terminal beacons");
    return apiErrorResponse(err);
  }
}
