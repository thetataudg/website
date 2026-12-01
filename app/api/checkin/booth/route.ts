// A member checking themselves in by tapping an NFC tag.
//
// Every other check-in path is officer-driven: somebody with a role scans a
// member's code, or adds them by hand. This is the first one where a member
// writes their own attendance row, and the booth token is what stands in for
// the officer's judgement — so the token is the *only* thing read from the
// request. The member being checked in is always the caller, never an id in
// the body, because a body-supplied id would let anyone with a valid tag check
// in the whole chapter.
import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { connectDB } from "@/lib/db";
import Event from "@/lib/models/Event";
import logger from "@/lib/logger";
import { getMemberByClerk } from "@/lib/checkinAuth";
import Terminal from "@/lib/models/Terminal";
import { canonicalCheckInSource } from "@/lib/checkinSource";
import { TERMINAL_CLOSE_GRACE_MS, selfCheckIn } from "@/lib/events/selfCheckIn";
import { verifyBluetoothCode } from "@/lib/terminals";

/**
 * Crude per-member throttle.
 *
 * There is no rate-limit helper anywhere in this codebase because until now
 * every write endpoint needed a role. This one doesn't, so a member holding
 * their phone against a tag — which fires a scan per second — shouldn't turn
 * into a write per second. Per-instance and in-memory, which is enough for
 * what it defends against; it is not a security boundary.
 */
const lastAttempt = new Map<string, number>();
const THROTTLE_MS = 2000;

function throttled(memberId: string) {
  const now = Date.now();
  const previous = lastAttempt.get(memberId);
  if (previous && now - previous < THROTTLE_MS) return true;
  lastAttempt.set(memberId, now);

  // The map is only ever as big as the people who checked in recently.
  if (lastAttempt.size > 500) {
    for (const [key, at] of lastAttempt) {
      if (now - at > 60_000) lastAttempt.delete(key);
    }
  }
  return false;
}

/**
 * Failures carry a `reason` alongside the message.
 *
 * The iOS client never shows server text — `APIError` deliberately swallows it
 * so an internal message can't leak into the UI — but "the tag is stale" and
 * "you're too early" need different words in front of a member standing at a
 * door. The code is what the app maps to its own copy; the string is what the
 * web page shows, which has no such rule.
 */
export async function POST(req: Request) {
  try {
    const actor = await getMemberByClerk(req);

    const { token, proximity } = await req.json();
    if (!token || typeof token !== "string") {
      return NextResponse.json({ error: "token is required" }, { status: 400 });
    }

    if (throttled(actor._id?.toString() || "")) {
      return NextResponse.json(
        { error: "Give it a second and tap again.", reason: "throttled" },
        { status: 429 }
      );
    }

    await connectDB();
    const event = await Event.collection.findOne({
      "checkInBooths.token": token,
    });
    if (!event) {
      return NextResponse.json(
        {
          error: "This check-in tag isn't set up for an event right now.",
          reason: "unknown-tag",
        },
        { status: 404 }
      );
    }

    const booth = (event.checkInBooths || []).find(
      (entry: any) => entry.token === token
    );

    // The sticker on a check-in terminal. When the terminal is set to need
    // Bluetooth, the tap only counts alongside the code the terminal is
    // broadcasting, so a photo of the link is no use away from the door.
    let terminal: any = null;
    if (booth?.terminalId) {
      terminal = await Terminal.findOne({ _id: booth.terminalId }).lean<any>();
      if (terminal?.requireBluetooth) {
        const proof = typeof proximity?.code === "string" ? proximity.code : "";
        const sameTerminal = Number(proximity?.terminal) === terminal.beaconMajor;
        if (!sameTerminal || !verifyBluetoothCode(terminal, proof)) {
          return NextResponse.json(
            {
              error: "Turn on Bluetooth for Theta Tau and tap again.",
              reason: "needs-bluetooth",
            },
            { status: 400 }
          );
        }
      }
    }

    const result = await selfCheckIn({
      event,
      actor,
      source: canonicalCheckInSource("nfc"),
      boothToken: token,
      boothLabel: booth?.label || null,
      terminalId: terminal?._id || null,
      // A terminal's sticker closes with the terminal, 30 minutes after the
      // end; ordinary tags keep the general grace.
      graceMs: terminal ? TERMINAL_CLOSE_GRACE_MS : undefined,
      extra: { booth: { label: booth?.label || "" } },
    });

    if (result.body.status === "checked-in") {
      logger.info(
        {
          eventId: event._id,
          memberId: actor._id?.toString(),
          booth: booth?.label,
        },
        "Checked in member via NFC booth"
      );
    }
    return NextResponse.json(result.body, { status: result.status });
  } catch (err: any) {
    logger.error({ err }, "Failed NFC booth check-in");
    return apiErrorResponse(err);
  }
}
