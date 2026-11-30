// lib/models/Terminal.ts
// A check-in terminal: a Raspberry Pi with a screen, a PN532 under an NFC
// sticker, and a Bluetooth radio.
//
// A terminal has a permanent identity, which is the whole point of it. The
// sticker on top of it is rewritten by the Pi itself whenever an officer
// assigns the terminal to an event, so nobody programs a tag by hand, and the
// event a tap lands on is decided here rather than by what was last written.
//
// Lifecycle:
//   pending  — a Pi has asked to be paired and is showing `pairing.code` on
//              its screen. Nobody has claimed it yet. Expires.
//   active   — an officer typed the code into the app and named it. The Pi
//              has (or is about to) collect its secret.
//
// Removing a terminal deletes the document. Its secret is derived from the
// id, so a deleted terminal's credentials stop resolving the moment it goes.
import { Schema, model, models } from "mongoose";

const TerminalSchema = new Schema(
  {
    status: {
      type: String,
      enum: ["pending", "active"],
      default: "pending",
    },
    name: { type: String, default: "" },
    /// The 16-bit number the terminal broadcasts in both its Bluetooth
    /// adverts and its iBeacon. Unique among active terminals; assigned on
    /// claim. Zero while pending.
    beaconMajor: { type: Number, default: 0 },
    /// Bumped to revoke a terminal's credentials without deleting it (a Pi
    /// that walked off). Part of the secret's derivation.
    secretVersion: { type: Number, default: 1 },
    /// When on, a sticker tap is only accepted alongside proof the phone can
    /// hear this terminal over Bluetooth. Off by default so members with
    /// Bluetooth off can still tap.
    requireBluetooth: { type: Boolean, default: false },

    pairing: {
      code: { type: String, default: null },
      /// SHA-256 of the secret the Pi polls with, so a leaked code alone
      /// cannot collect the terminal's credentials.
      pollSecretHash: { type: String, default: null },
      expiresAt: { type: Date, default: null },
      /// Whether the Pi has collected its secret yet. Cleared with the rest
      /// of `pairing` once it has.
      delivered: { type: Boolean, default: false },
      deviceName: { type: String, default: "" },
    },
    pairedAt: { type: Date, default: null },
    pairedBy: { type: Schema.Types.ObjectId, ref: "Member", default: null },

    assignment: {
      eventId: { type: Schema.Types.ObjectId, ref: "Event", default: null },
      assignedAt: { type: Date, default: null },
      assignedBy: { type: Schema.Types.ObjectId, ref: "Member", default: null },
    },

    /// What the Pi last said about itself.
    lastSeenAt: { type: Date, default: null },
    softwareVersion: { type: String, default: "" },
    tag: {
      /// ok: written and read back. missing: no sticker over the reader.
      /// error: the write failed. idle: written with the idle link.
      state: {
        type: String,
        enum: ["unknown", "ok", "missing", "error", "idle"],
        default: "unknown",
      },
      url: { type: String, default: "" },
      writtenAt: { type: Date, default: null },
      message: { type: String, default: "" },
    },
  },
  { timestamps: true }
);

TerminalSchema.index({ "pairing.code": 1 }, { sparse: true });
TerminalSchema.index({ beaconMajor: 1 });
TerminalSchema.index({ "assignment.eventId": 1 });

if (process.env.NODE_ENV === "development" && models.Terminal) {
  delete models.Terminal;
}

const Terminal = models.Terminal || model("Terminal", TerminalSchema);
export default Terminal;
