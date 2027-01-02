// lib/models/MinecraftOrder.ts
// One purchase in the Minecraft store, paid in gears.
//
// The game server does the selling (see lib/minecraft/store.ts). This row is
// what makes a purchase happen once: its id goes along with the command, and
// the game never acts on the same id twice.
//
//   sent     the game has not answered yet
//   done     gears taken, item handed over or waiting in the game
//   refused  nothing was charged; `note` says why
import { Schema, model, models } from "mongoose";

const MinecraftOrderSchema = new Schema(
  {
    memberId: { type: Schema.Types.ObjectId, ref: "Member", required: true },
    /// Made up by the page for each click on Buy. Sending the same request
    /// again carries the same key, which the unique index turns away.
    key: { type: String, required: true },
    uuid: { type: String, required: true },
    username: { type: String, required: true },
    item: { type: Number, required: true },
    price: { type: Number, required: true },
    state: { type: String, enum: ["sent", "done", "refused"], default: "sent" },
    note: { type: String, default: "" },
  },
  { timestamps: true }
);

MinecraftOrderSchema.index({ memberId: 1, key: 1 }, { unique: true });
MinecraftOrderSchema.index({ createdAt: 1 }, { partialFilterExpression: { state: "sent" } });

if (process.env.NODE_ENV === "development" && models.MinecraftOrder) {
  delete models.MinecraftOrder;
}

const MinecraftOrder = models.MinecraftOrder || model("MinecraftOrder", MinecraftOrderSchema);
export default MinecraftOrder;
