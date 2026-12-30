// scripts/check-minecraft-db.ts
// Whitelist checks against a real database and a stand-in for Pelican.
//
//   npm run check:minecraft
//
// The stand-in is a local HTTP server that behaves like the panel: commands
// answer 204 with no result, and whitelist.json is the only evidence. Rows
// use made-up ids tagged `feed...` and are deleted in a finally. Refuses to
// run if real rows exist, since a sync reads the whole collection.
import http from "http";
import net from "net";
import mongoose from "mongoose";
import { accountFor, addGuest, guestsOf, linkAccount, removeGuest, unlinkMember } from "@/lib/minecraft/accounts";
import { cleanMessage } from "@/lib/minecraft/chat";
import { sayInGame, whitelistAdd } from "@/lib/minecraft/pelican";
import { pingServer } from "@/lib/minecraft/ping";
import { revokeIneligible, syncQuietly, syncWhitelist } from "@/lib/minecraft/sync";
import { isUsername, normalizeUuid } from "@/lib/minecraft/username";
import Member from "@/lib/models/Member";
import MinecraftAccount from "@/lib/models/MinecraftAccount";

const uuid = (n: number) => "feed" + String(n).padStart(28, "0");
const dashed = (id: string) => id.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
const NAMES: Record<string, string> = {
  Alpha: uuid(1), Bravo: uuid(2), Charlie: uuid(3), Delta: uuid(4), Echo: uuid(5), Manual: uuid(9),
};
const profile = (name: string) => ({ username: name, uuid: NAMES[name] });

let pass = 0, fail = 0;
function check(name: string, actual: any, expected: any) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "  ok  " : "  FAIL"}  ${name}${ok ? "" : `\n          got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`}`);
  ok ? pass++ : fail++;
}
async function refuses(name: string, fn: () => Promise<any>, status: number) {
  try {
    await fn();
    check(name, "allowed", status);
  } catch (err: any) {
    check(name, err?.statusCode, status);
  }
}

/// Answers one status ping in two pieces, as a slow network would.
async function pingStandIn(body: string) {
  const text = Buffer.from(body);
  const varint = (n: number) => (n < 128 ? [n] : [(n & 127) | 128, n >> 7]);
  const inner = Buffer.concat([Buffer.from([0, ...varint(text.length)]), text]);
  const reply = Buffer.concat([Buffer.from(varint(inner.length)), inner]);
  const game = net.createServer((socket) => {
    socket.on("error", () => {});
    socket.once("data", () => {
      socket.write(reply.subarray(0, 9));
      setTimeout(() => socket.write(reply.subarray(9)), 30);
    });
  });
  await new Promise<void>((done) => game.listen(0, "127.0.0.1", done));
  const { port } = game.address() as net.AddressInfo;
  const status = await pingServer(`127.0.0.1:${port}`);
  await new Promise((done) => game.close(done));
  return { status, after: await pingServer(`127.0.0.1:${port}`) };
}

let online = true;
let list = [{ uuid: dashed(NAMES.Manual), name: "Manual" }];
let commands: string[] = [];
const panel = http.createServer((req, res) => {
  const end = (code: number, body = "") => res.writeHead(code).end(body);
  if (req.headers.authorization !== "Bearer test-key") return end(401);
  if (req.url?.startsWith("/api/client/servers/abc/files/contents?file=whitelist.json")) {
    return end(200, JSON.stringify(list));
  }
  if (req.url !== "/api/client/servers/abc/command" || req.method !== "POST") return end(404);
  let raw = "";
  req.on("data", (c) => (raw += c)).on("end", () => {
    if (!online) return end(502);
    const text = JSON.parse(raw).command as string;
    commands.push(text);
    const [verb, action, name] = text.split(" ");
    if (verb === "whitelist" && action === "add") list.push({ uuid: dashed(NAMES[name]), name });
    if (verb === "whitelist" && action === "remove") list = list.filter((e) => e.name !== name);
    end(204);
  });
});

const names = () => list.map((e) => e.name).sort();
const mine = { $regex: "^feed" };

async function main() {
  console.log("\nserver status");
  const offline = { online: false, players: 0, max: 0, version: null, who: [] };
  const sample = [{ id: dashed(uuid(1)), name: "Alpha" }, { id: "0", name: "Anonymous Player" }];
  const good = await pingStandIn(
    JSON.stringify({ version: { name: "26.3" }, players: { online: 3, max: 20, sample }, pad: "x".repeat(200) })
  );
  check("reads a reply that arrives in pieces", good.status, { online: true, players: 3, max: 20, version: "26.3", who: [{ uuid: uuid(1), name: "Alpha" }] });
  check("a closed port is offline", good.after, offline);
  check("nonsense is offline", (await pingStandIn("not json")).status, offline);

  await new Promise<void>((resolve) => panel.listen(0, "127.0.0.1", resolve));
  process.env.PELICAN_URL = `http://127.0.0.1:${(panel.address() as any).port}`;
  process.env.PELICAN_SERVER_ID = "abc";
  process.env.PELICAN_API_KEY = "test-key";

  await mongoose.connect(process.env.MONGODB_URI as string, { serverSelectionTimeoutMS: 8000 });
  if (await MinecraftAccount.countDocuments({ uuid: { $not: /^feed/ } })) {
    throw new Error("This database has real Minecraft accounts. Not touching it.");
  }
  const members = await Member.find({ status: { $in: ["Active", "Alumni"] } })
    .select("_id status").limit(2).lean<any[]>();
  if (members.length < 2) throw new Error("Need two active members in this database.");
  const [a, b] = members;

  try {
    await MinecraftAccount.deleteMany({ uuid: mine });

    console.log("\nnames");
    check("ordinary name", isUsername("Some_Name1"), true);
    check("line break", isUsername("a\nop me"), false);
    check("trailing line break", isUsername("abc\n"), false);
    check("space", isUsername("a b"), false);
    check("too long", isUsername("a".repeat(17)), false);
    check("dashed id", normalizeUuid(dashed(uuid(1))), uuid(1));
    let refused = false;
    await whitelistAdd("x\nstop").catch(() => (refused = true));
    check("a bad name never reaches the console", [refused, commands.length], [true, 0]);

    console.log("\nchat");
    const nasty = cleanMessage('hi\nop Alpha "}] \u00a7c\\ \u2028stop');
    check("a message is one plain line", nasty, 'hi op Alpha "}] c\\ stop');
    check("half an emoji is dropped", cleanMessage("a".repeat(199) + "\u{1F600}"), "a".repeat(199));
    await sayInGame("Alpha", nasty);
    const said = commands.pop()!;
    check("goes out as one tellraw", [said.startsWith("tellraw @a ["), said.includes("\n")], [true, false]);
    check("and reads back as typed", JSON.parse(said.slice(11)).map((p: any) => p.text ?? p), ["", "[Website] ", "<Alpha> ", nasty]);

    console.log("\nlinking");
    await refuses("a removed member", () => linkAccount({ _id: a._id, status: "Removed" }, profile("Alpha")), 403);
    await linkAccount(a, profile("Alpha"));
    await syncWhitelist();
    check("is added and confirmed", [(await accountFor(a._id)).state, names()], ["active", ["Alpha", "Manual"]]);
    await refuses("somebody else's account", () => linkAccount(b, profile("Alpha")), 409);
    commands = [];
    await syncWhitelist();
    check("a settled list sends nothing", commands, []);

    console.log("\nchanging");
    await linkAccount(a, profile("Bravo"));
    await syncWhitelist();
    check("swaps old for new", [names(), (await accountFor(a._id)).username], [["Bravo", "Manual"], "Bravo"]);
    check("old row is gone", await MinecraftAccount.countDocuments({ uuid: NAMES.Alpha }), 0);

    console.log("\nserver off");
    online = false;
    await linkAccount(b, profile("Charlie"));
    await syncQuietly();
    check("waits", (await accountFor(b._id)).state, "adding");
    online = true;
    await syncWhitelist();
    check("is added once it is back", [(await accountFor(b._id)).state, names()], ["active", ["Bravo", "Charlie", "Manual"]]);

    console.log("\ntwo members, one account, same moment");
    await unlinkMember(a._id);
    await unlinkMember(b._id);
    await syncWhitelist();
    const race = await Promise.allSettled([linkAccount(a, profile("Alpha")), linkAccount(b, profile("Alpha"))]);
    check("one wins", race.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
    const holder = await MinecraftAccount.findOne({ uuid: NAMES.Alpha }).lean<any>();
    const winner = race[0].status === "fulfilled" ? a : b;
    check("the winner holds it", String(holder.memberId), String(winner._id));
    await syncWhitelist();

    console.log("\nremoving");
    list = list.filter((e) => e.name !== "Alpha");
    await syncWhitelist();
    check("taken off on the server is noticed", (await accountFor(winner._id)).state, "missing");
    await linkAccount(winner, profile("Alpha"));
    await syncWhitelist();
    check("and can be put back", (await accountFor(winner._id)).state, "active");
    list = list.filter((e) => e.name !== "Alpha");
    await syncWhitelist();
    const other = winner === a ? b : a;
    await linkAccount(other, profile("Alpha"));
    await syncWhitelist();
    check("its real owner can claim it then", [await accountFor(winner._id), (await accountFor(other._id)).state], [null, "active"]);
    commands = [];
    await unlinkMember(other._id);
    await syncWhitelist();
    check("coming off also kicks", commands, ["whitelist remove Alpha", "kick Alpha"]);
    check("hand-added player is untouched", names(), ["Manual"]);

    console.log("\nrevoking");
    await MinecraftAccount.create({ memberId: new mongoose.Types.ObjectId(), uuid: NAMES.Bravo, username: "Bravo" });
    await linkAccount(a, profile("Alpha"));
    check("only the ineligible one", await revokeIneligible(), 1);
    await syncWhitelist();
    check("is off the list", names(), ["Alpha", "Manual"]);

    console.log("\nfriends");
    await MinecraftAccount.deleteMany({ uuid: mine });
    list = list.filter((e) => e.name === "Manual");
    await refuses("a removed member can't add one", () => addGuest({ _id: a._id, status: "Removed" }, profile("Bravo"), 24), 403);
    for (const hours of [0, 169, 1.5, "24", undefined, NaN]) {
      await refuses(`${String(hours)} hours`, () => addGuest(a, profile("Bravo"), hours), 400);
    }
    await refuses("somebody added by hand", () => addGuest(a, profile("Manual"), 24), 409);
    await linkAccount(b, profile("Alpha"));
    await syncWhitelist();
    await refuses("a member's account", () => addGuest(a, profile("Alpha"), 24), 409);
    commands = [];
    await addGuest(a, profile("Bravo"), 168);
    await syncWhitelist();
    const [bravo] = await guestsOf(a._id);
    check("is whitelisted", [bravo.state, names()], ["active", ["Alpha", "Bravo", "Manual"]]);
    check("for a week", Math.round((bravo.expiresAt - Date.now()) / 36e5), 168);
    check("pink before being let in", commands, [
      "scoreboard players set Bravo ttdg_rank 1", "team join visitor Bravo", "whitelist add Bravo",
    ]);
    commands = [];
    await syncWhitelist();
    check("then nothing more is sent", commands, []);
    check("host has no account of their own", await accountFor(a._id), null);
    await refuses("the same friend twice", () => addGuest(b, profile("Bravo"), 24), 409);

    const extra = await Promise.allSettled(["Charlie", "Delta"].map((n) => addGuest(a, profile(n), 1)));
    check("two at once can't pass the limit", extra.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
    await refuses("a third", () => addGuest(a, profile("Echo"), 1), 409);
    await syncWhitelist();

    await refuses("somebody else's friend", () => removeGuest(b._id, String(bravo._id)), 404);
    await refuses("a made-up id", () => removeGuest(a._id, "nope"), 404);
    commands = [];
    await MinecraftAccount.updateOne({ uuid: NAMES.Bravo }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    check("an expired one is not listed", (await guestsOf(a._id)).length, 1);
    await syncWhitelist();
    check("time up: off and kicked", commands, ["scoreboard players reset Bravo ttdg_rank", "team leave Bravo", "whitelist remove Bravo", "kick Bravo"]);
    check("and the row is gone", await MinecraftAccount.countDocuments({ uuid: NAMES.Bravo }), 0);
    await addGuest(a, profile("Bravo"), 24);
    await syncWhitelist();
    check("can be whitelisted again", (await guestsOf(a._id)).map((g) => g.state), ["active", "active"]);

    commands = [];
    await unlinkMember(b._id);
    await linkAccount(b, profile("Bravo"));
    await syncWhitelist();
    check("a friend who joins the chapter keeps playing", [(await accountFor(b._id)).state, names().includes("Bravo")], ["active", true]);
    check("and stops being a visitor", [commands.includes("team leave Bravo"), commands.includes("whitelist remove Bravo")], [true, false]);
    check("which frees the place", (await guestsOf(a._id)).length, 1);

    await MinecraftAccount.updateOne({ guestOf: a._id }, { $set: { guestOf: new mongoose.Types.ObjectId() } });
    check("a friend goes when their host does", await revokeIneligible(), 1);
    await syncWhitelist();
    check("leaving the members", names(), ["Bravo", "Manual"]);
  } finally {
    await MinecraftAccount.deleteMany({ uuid: mine });
    await mongoose.disconnect();
    panel.close();
  }
  console.log(`\n${pass} passed, ${fail} failed\n`);
  process.exit(fail ? 1 : 0);
}

main().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
