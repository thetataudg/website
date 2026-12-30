// lib/models/MinecraftAccount.ts
// One Minecraft account on the chapter server's whitelist, and who owns it.
//
// This is what the whitelist *should* say. The server is brought in line by
// `lib/minecraft/sync.ts`, which is why a row has a state: the server can be
// off when a member asks, and the request must not be lost.
//
//   adding   the member asked; the server has not confirmed it yet
//   active   the server's whitelist has it
//   removing released or revoked; deleted once the server drops it.
//            `memberId` is already null, so the member can link another.
//   missing  was active, but somebody took it off on the server itself
//
// A row belongs to a member (`memberId`) or is a friend a member is vouching
// for until `expiresAt` (`guestOf`), never both.
import { Schema, model, models } from "mongoose";

const MinecraftAccountSchema = new Schema(
  {
    memberId: { type: Schema.Types.ObjectId, ref: "Member", default: null },
    /// Mojang's id, undashed lowercase. Usernames change; this does not.
    uuid: { type: String, required: true },
    username: { type: String, required: true },
    state: {
      type: String,
      enum: ["adding", "active", "removing", "missing"],
      default: "adding",
    },
    guestOf: { type: Schema.Types.ObjectId, ref: "Member", default: null },
    /// Which of the host's places this friend takes, from 0. The unique index
    /// on it is what holds a member to the limit.
    guestSlot: { type: Number, default: null },
    expiresAt: { type: Date, default: null },
    /// Whether the server has them on the Visitor team. Trails `guestOf`
    /// until the next sync.
    visitor: { type: Boolean, default: false },
    lastSyncedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

MinecraftAccountSchema.index({ uuid: 1 }, { unique: true });
// One account per member. Partial, so any number of rows can be ownerless
// while they wait to come off the server.
MinecraftAccountSchema.index(
  { memberId: 1 },
  {
    unique: true,
    partialFilterExpression: { memberId: { $type: "objectId" } },
  }
);
MinecraftAccountSchema.index(
  { guestOf: 1, guestSlot: 1 },
  {
    unique: true,
    partialFilterExpression: { guestOf: { $type: "objectId" } },
  }
);

if (process.env.NODE_ENV === "development" && models.MinecraftAccount) {
  delete models.MinecraftAccount;
}

const MinecraftAccount =
  models.MinecraftAccount || model("MinecraftAccount", MinecraftAccountSchema);
export default MinecraftAccount;
