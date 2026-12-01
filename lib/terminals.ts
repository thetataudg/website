// lib/terminals.ts
// Everything about check-in terminals that more than one route needs: their
// secrets, the rolling Bluetooth code, authenticating a Pi, and keeping the
// sticker on top of a terminal pointed at its event.
//
// The Pi side of this lives in `pi-terminal/` at the repo root. The code
// format in `bluetoothCode` has a twin in `pi-terminal/ttdg_terminal/codes.py`
// and the two must agree byte for byte; `scripts/check-terminal-codes.ts`
// checks them against the same vectors.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import mongoose from "mongoose";
import Event from "@/lib/models/Event";
import Terminal from "@/lib/models/Terminal";
import { boothUrl, generateBoothToken } from "@/lib/checkinCode";
import { TERMINAL_CLOSE_GRACE_MS } from "@/lib/events/selfCheckIn";

/** Seconds each Bluetooth code lasts. The Pi changes its advert this often. */
export const BLUETOOTH_WINDOW_SECONDS = 30;

/**
 * How often the sticker's link changes while a terminal is assigned.
 *
 * The current and the previous link both work, so a link is good for between
 * one and two of these. Long enough that a member who tapped just before a
 * rewrite still gets in; short enough that a photo of the link shared in a
 * group chat stops working before the meeting is over.
 */
export const TAG_ROTATE_MS = 5 * 60 * 1000;

/**
 * The 128-bit iBeacon UUID every chapter terminal broadcasts while assigned.
 * Fixed forever: the iOS app watches for it, and changing it strands every
 * installed copy.
 */
export const TERMINAL_BEACON_UUID = "6E1B4C2A-3D7F-4E58-9A10-54544447C001";

/**
 * The 32-bit Bluetooth service id terminals advertise their rolling code
 * under ("TTDG" in ASCII). Also fixed forever, for the same reason.
 */
export const TERMINAL_SERVICE_UUID32 = "54544447";

/** The link written to an unassigned terminal's sticker. */
export function idleTagUrl() {
  return boothUrl("idle");
}

function masterSecret() {
  return (
    process.env.TERMINAL_SECRET ||
    process.env.CHECKIN_CODE_SECRET ||
    process.env.INVITE_SECRET ||
    "default-terminal-secret"
  );
}

function base64Url(buffer: Buffer) {
  return buffer
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/**
 * A terminal's secret, derived rather than stored.
 *
 * Nothing secret sits in the database: a dump of the terminals collection
 * can't impersonate one. Bumping `secretVersion` revokes it.
 */
export function terminalSecret(terminal: { _id: any; secretVersion?: number }) {
  const hmac = createHmac("sha256", masterSecret());
  hmac.update(`terminal|${terminal._id.toString()}|${terminal.secretVersion || 1}`);
  return base64Url(hmac.digest());
}

export function bluetoothWindow(timeMs = Date.now()) {
  return Math.floor(timeMs / 1000 / BLUETOOTH_WINDOW_SECONDS);
}

/**
 * The rolling code a terminal broadcasts for one window: the first 8 bytes of
 * HMAC-SHA256(secret, "ble|<major>|<window>"), as 16 lowercase hex characters.
 */
export function bluetoothCode(secret: string, major: number, window: number) {
  const hmac = createHmac("sha256", secret);
  hmac.update(`ble|${major}|${window}`);
  return hmac.digest().subarray(0, 8).toString("hex");
}

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Whether `code` is what the terminal is broadcasting now, or was a window
 * either side of now. Either side, because a phone can hold an advert it
 * heard a few seconds ago and clocks drift.
 */
export function verifyBluetoothCode(terminal: any, code: string, now = Date.now()) {
  if (typeof code !== "string" || !/^[0-9a-f]{16}$/.test(code)) return false;
  const secret = terminalSecret(terminal);
  const window = bluetoothWindow(now);
  return [window - 1, window, window + 1].some((w) =>
    safeEqual(bluetoothCode(secret, terminal.beaconMajor, w), code)
  );
}

export function hashPollSecret(secret: string) {
  return createHash("sha256").update(secret).digest("hex");
}

/** Eight characters with nothing that reads as something else (no 0/O, 1/I). */
export function generatePairingCode() {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(8);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

export function normalizePairingCode(input: unknown) {
  if (typeof input !== "string") return "";
  return input.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** A free beacon number for a newly claimed terminal. */
export async function allocateBeaconMajor() {
  const taken = new Set(
    (await Terminal.find({ status: "active" }).select("beaconMajor").lean<any[]>()).map(
      (t) => t.beaconMajor
    )
  );
  for (let attempt = 0; attempt < 200; attempt++) {
    const candidate = 1 + (randomBytes(2).readUInt16BE(0) % 65534);
    if (!taken.has(candidate)) return candidate;
  }
  throw new Error("No beacon numbers left");
}

/**
 * The terminal behind a Pi's request, or null.
 *
 * The Pi sends `Authorization: Terminal <id>.<secret>`. The secret is
 * re-derived and compared, so there is nothing to look up but the id.
 */
export async function authenticateTerminal(req: Request) {
  const header = req.headers.get("authorization") || "";
  const match = /^Terminal\s+([0-9a-f]{24})\.([A-Za-z0-9_-]+)$/.exec(header.trim());
  if (!match) return null;
  const [, id, secret] = match;
  const terminal = await Terminal.findOne({
    _id: new mongoose.Types.ObjectId(id),
    status: "active",
  }).lean<any>();
  if (!terminal) return null;
  if (!safeEqual(terminalSecret(terminal), secret)) return null;
  return terminal;
}

/** Whether an assigned event is over, so the assignment should lapse. */
export function assignmentHasLapsed(event: any, now = Date.now()) {
  if (!event) return true;
  if (event.status === "completed" || event.status === "cancelled") return true;
  const closesAt = new Date(event.endTime).getTime() + TERMINAL_CLOSE_GRACE_MS;
  return now > closesAt;
}

/** Takes a terminal's stickers off an event. */
export async function retireTerminalBooths(eventId: any, terminalId: any) {
  if (!eventId) return;
  await Event.collection.updateOne(
    { _id: eventId },
    { $pull: { checkInBooths: { terminalId } } } as any
  );
}

export async function clearAssignment(terminal: any) {
  await retireTerminalBooths(terminal.assignment?.eventId, terminal._id);
  await Terminal.updateOne(
    { _id: terminal._id },
    {
      $set: {
        "assignment.eventId": null,
        "assignment.assignedAt": null,
        "assignment.assignedBy": null,
      },
    }
  );
}

/**
 * The link the terminal's sticker should carry right now, minting or rotating
 * the booth token behind it as needed.
 *
 * A terminal's booths on an event are kept to the newest two: the one being
 * written now, and the one before it, which a member who tapped mid-rewrite
 * may still be holding.
 */
export async function currentTagUrl(terminal: any, event: any, now = Date.now()) {
  const booths = (event.checkInBooths || [])
    .filter((b: any) => b.terminalId && b.terminalId.toString() === terminal._id.toString())
    .sort(
      (a: any, b: any) => new Date(b.armedAt).getTime() - new Date(a.armedAt).getTime()
    );
  const newest = booths[0];
  const fresh = newest && now - new Date(newest.armedAt).getTime() < TAG_ROTATE_MS;
  if (fresh) {
    return {
      url: boothUrl(newest.token),
      rotatesAt: new Date(new Date(newest.armedAt).getTime() + TAG_ROTATE_MS),
    };
  }

  const token = generateBoothToken();
  const armedAt = new Date(now);
  const keep = newest ? [newest.token] : [];
  await Event.collection.updateOne(
    { _id: event._id },
    {
      $pull: {
        checkInBooths: { terminalId: terminal._id, token: { $nin: keep } },
      },
    } as any
  );
  await Event.collection.updateOne(
    { _id: event._id },
    {
      $push: {
        checkInBooths: {
          token,
          label: terminal.name || "Terminal",
          armedAt,
          armedBy: terminal.assignment?.assignedBy || null,
          terminalId: terminal._id,
        },
      },
    } as any
  );
  return {
    url: boothUrl(token),
    rotatesAt: new Date(armedAt.getTime() + TAG_ROTATE_MS),
  };
}

/** Online means it asked for its state recently. The Pi asks every few seconds. */
export function isOnline(terminal: any, now = Date.now()) {
  return !!terminal.lastSeenAt && now - new Date(terminal.lastSeenAt).getTime() < 30_000;
}

/** What the app is shown about a terminal. Never its secret. */
export function serializeTerminal(terminal: any, eventsById?: Map<string, any>) {
  const eventId = terminal.assignment?.eventId?.toString() || null;
  const event = eventId ? eventsById?.get(eventId) : null;
  return {
    id: terminal._id.toString(),
    name: terminal.name || "Terminal",
    beaconMajor: terminal.beaconMajor,
    requireBluetooth: !!terminal.requireBluetooth,
    online: isOnline(terminal),
    lastSeenAt: terminal.lastSeenAt || null,
    softwareVersion: terminal.softwareVersion || "",
    tag: {
      state: terminal.tag?.state || "unknown",
      writtenAt: terminal.tag?.writtenAt || null,
      message: terminal.tag?.message || "",
    },
    assignment: eventId
      ? {
          eventId,
          eventName: event?.name || null,
          assignedAt: terminal.assignment.assignedAt || null,
        }
      : null,
  };
}

/**
 * How far ahead the terminal's own event picker looks. Far enough to cover
 * the rest of an evening; not so far that next week's events crowd the list.
 */
export const PICKER_LOOKAHEAD_MS = 18 * 60 * 60 * 1000;

/**
 * Events a terminal may be pointed at from its own screen: not cancelled or
 * finished, not already past their check-in window, and starting within the
 * lookahead. Officers can still assign anything else from the app.
 */
export async function pickableEvents(now = Date.now()) {
  const events = await Event.collection
    .find(
      {
        status: { $in: ["scheduled", "ongoing"] },
        startTime: { $lte: new Date(now + PICKER_LOOKAHEAD_MS) },
        endTime: { $gte: new Date(now - TERMINAL_CLOSE_GRACE_MS) },
      },
      { projection: { name: 1, startTime: 1, endTime: 1, status: 1, location: 1, locationKind: 1 } }
    )
    .sort({ startTime: 1 })
    .limit(12)
    .toArray();
  return events.filter((event: any) => !assignmentHasLapsed(event, now));
}

/** What the terminal's picker shows for one event. */
export function serializePickableEvent(event: any, blocker: { reason: string } | null) {
  return {
    id: event._id.toString(),
    name: event.name,
    startTime: event.startTime,
    endTime: event.endTime,
    status: event.status,
    location: event.locationKind === "virtual" ? "" : event.location || "",
    closesAt: new Date(new Date(event.endTime).getTime() + TERMINAL_CLOSE_GRACE_MS),
    open: !blocker,
    closedReason: blocker?.reason || null,
  };
}
