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

if (process.env.NODE_ENV === "development" && models.MinecraftAccount) {
  delete models.MinecraftAccount;
}

const MinecraftAccount =
  models.MinecraftAccount || model("MinecraftAccount", MinecraftAccountSchema);
export default MinecraftAccount;
