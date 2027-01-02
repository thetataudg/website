// scripts/check-minecraft-store.ts
// Buying with gears, against a real database and a stand-in for the panel.
//
//   npm run check:minecraft-store
//
// The stand-in sells the way the menu mod does: an order id counts once. Set
// STORE_PANEL to the address of a real game server behind the same two calls
// (tests/store in the minecraft-packs folder, with STORE_SERVE) to check the
// commands against the actual mod. Rows use made-up ids and are deleted in a
// finally.
import http from "http";
import net from "net";
import mongoose from "mongoose";
import { buy, settleOrders, storeFor, wear, writeTag } from "@/lib/minecraft/store";
import { tagProblem } from "@/lib/minecraft/nameTag";
import MinecraftAccount from "@/lib/models/MinecraftAccount";
import MinecraftOrder from "@/lib/models/MinecraftOrder";

/// New players every run: a real game remembers what the last ones bought.
const RUN = Date.now().toString(16).padStart(12, "0");
const uuid = (n: number) => `feed${RUN}${String(n).padStart(16, "0")}`;
const member = (status = "Active") => ({ _id: new mongoose.Types.ObjectId(), status });
const a = member(), b = member("Alumni"), c = member(), removed = member("Removed");
/// Two who only send nonsense, so the limit per minute is not in the way.
const d = member(), e = member();
let keys = 0;
const key = () => "abc" + String(++keys).padStart(29, "0");

let pass = 0, fail = 0;
function check(name: string, actual: any, expected: any) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  console.log(`${ok ? "  ok  " : "  FAIL"}  ${name}${ok ? "" : `\n          got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`}`);
  ok ? pass++ : fail++;
}
async function refuses(name: string, fn: () => Promise<any>, status: number) {
  try {
    const result = await fn();
    check(name, result, status);
  } catch (err: any) {
    check(name, err?.statusCode, status);
  }
}

// The stand-in panel and game
const ITEMS = [
  { n: 101, page: "resources", price: 3, name: "32 iron ingots", info: "", id: "minecraft:iron_ingot", count: 32 },
  { n: 404, page: "trails", price: 180, name: "Gold halo", info: "", id: "minecraft:golden_helmet", count: 1, trail: 4 },
];
const NAMES = [
  { n: 507, kind: "title", price: 75, name: "Gearhead", text: "Gearhead", color: "#ffd24a" },
  { n: 510, kind: "title", price: 240, name: "Legend", text: "Legend", color: "#ff8ad8" },
  { n: 606, kind: "plate", price: 150, name: "Theta Tau", board: "#7d1420", color: "#ffd24a" },
  { n: 700, kind: "custom", price: 1000, name: "Your own name tag" },
];
const game = { open: true, scores: {} as Record<string, number>, players: {} as Record<string, any>, items: ITEMS, names: NAMES };
/// "off" the panel says no, "deaf" it runs the command but never answers, "lost" neither.
let panelIs: "on" | "off" | "deaf" | "lost" = "on";
/// The line goes dead once the command is on its way, not before.
let cut = false;
const panelGoes = (to: typeof panelIs) => {
  panelIs = to;
  cut = false;
};
let commands: string[] = [];

function run(text: string) {
  const [verb, action, ...rest] = text.split(" ");
  if (verb === "scoreboard") game.scores[rest[1]] = Number(rest[3]);
  if (verb !== "ttdgstore") return;
  const id = action === "buy" ? rest[1] : rest[0];
  const player = (game.players[id] ??= { name: rest[2], online: false, special: 0, trails: [], owned: [], title: 0, plate: 0, waiting: [], orders: {} });
  if (action === "wear") player[rest[1]] = Number(rest[2]);
  else if (action === "tag") {
    const [, hex, color, board] = rest;
    player.tag = { text: Buffer.from(hex, "hex").toString("latin1"), color: `#${color}`, board: `#${board}` };
    player.title = player.plate = 700;
  } else if (!player.orders[rest[0]]) {
    const [order, , name, n, price, at] = rest;
    const item = [...ITEMS, ...NAMES].find((i) => i.n === Number(n))!;
    const late = Date.now() / 1000 - Number(at) > 600;
    const has = player.owned.includes(item.n) || ("trail" in item && player.waiting.includes(item.n));
    const note = late ? "That took too long. Nothing was charged." : has ? "You already have this." : (game.scores[name] ?? 0) < Number(price) ? "You don't have enough gears." : "";
    player.orders[order] = { ok: !note, note };
    if (!note) {
      game.scores[name] -= Number(price);
      if ("kind" in item) { player.owned.push(item.n); if (item.kind !== "custom") player[item.kind as "title"] = item.n; }
      else player.waiting.push(item.n);
    }
  }
  for (const p of Object.values(game.players)) p.gears = game.scores[p.name] ?? 0;
}

const real = process.env.STORE_PANEL;
/// Sits in front of the stand-in, or of the real game, so both can be cut off.
const panel = http.createServer(async (req, res) => {
  if (panelIs === "off") return void res.writeHead(502).end();
  let raw = "";
  for await (const chunk of req) raw += chunk;
  if (req.url?.endsWith("/command")) {
    const text = JSON.parse(raw).command as string;
    commands.push(text);
    cut = panelIs !== "on";
    if (panelIs === "lost") return void req.socket.destroy();
    if (real) await fetch(real + req.url, { method: "POST", body: raw });
    else run(text);
    if (panelIs === "deaf") return void req.socket.destroy();
    return void res.writeHead(204).end();
  }
  if (cut && panelIs !== "on") return void req.socket.destroy();
  res.writeHead(200).end(real ? await (await fetch(real + req.url)).text() : JSON.stringify(game));
});
const gears = async (name: string, n: number) => {
  await fetch(`${process.env.PELICAN_URL}/command`, { method: "POST", body: JSON.stringify({ command: `scoreboard players set ${name} ttdg_gears ${n}` }) });
  // The game writes its file every five seconds.
  if (real) await new Promise((done) => setTimeout(done, 5500));
  commands = [];
};
const bought = () => commands.filter((text) => text.startsWith("ttdgstore buy")).length;

async function main() {
  await mongoose.connect(process.env.MONGODB_URI!);
  await new Promise<void>((done) => panel.listen(0, "127.0.0.1", done));
  process.env.PELICAN_URL = `http://127.0.0.1:${(panel.address() as net.AddressInfo).port}`;
  process.env.PELICAN_SERVER_ID = "abc";
  process.env.PELICAN_API_KEY = "test-key";
  const mine = [uuid(1), uuid(2), uuid(3), uuid(4), uuid(5)];
  try {
    await MinecraftAccount.deleteMany({ uuid: mine });
    await MinecraftAccount.create([
      { memberId: a._id, uuid: uuid(1), username: "Alpha", state: "active" },
      { memberId: b._id, uuid: uuid(2), username: "Bravo", state: "adding" },
      { memberId: d._id, uuid: uuid(4), username: "Delta", state: "active" },
      { memberId: e._id, uuid: uuid(5), username: "Echo", state: "active" },
    ]);

    console.log("\nlooking");
    await gears("Alpha", 100);
    check("signed out: the shelves, nobody's gears", [(await storeFor(null)).items.length > 0, (await storeFor(null)).you], [true, null]);
    check("a member sees their own gears", (await storeFor(a)).you?.gears, 100);
    check("not before they are whitelisted", (await storeFor(b)).you, null);
    check("nor once removed", (await storeFor(removed)).you, null);

    console.log("\nbuying");
    const first = key();
    const ok = await buy(a, { key: first, item: 101, price: 3 });
    check("goes through", [ok.state, ok.store.you?.gears], ["done", 97]);
    check("one command, no more", bought(), 1);
    for (let i = 0; i < 5; i++) await buy(a, { key: first, item: 101, price: 3 });
    check("the same request five more times: still 97", [(await storeFor(a)).you?.gears, bought()], [97, 1]);
    await buy(a, { key: first, item: 510, price: 240 });
    check("the same key with another item buys nothing", [(await storeFor(a)).you?.gears, bought()], [97, 1]);
    commands = [];
    const same = key();
    const together = await Promise.all(Array.from({ length: 8 }, () => buy(a, { key: same, item: 101, price: 3 })));
    check("eight at the same moment: one sale", [together.every((r) => r.state === "done"), bought(), together[7].store.you?.gears], [true, 1, 94]);
    check("one row each", await MinecraftOrder.countDocuments({ memberId: a._id }), 2);

    console.log("\nmade up");
    commands = [];
    for (const price of [1, 0, -5, 2.5, "3", null]) await refuses(`price ${JSON.stringify(price)}`, () => buy(d, { key: key(), item: 101, price }), price === 1 ? 409 : 400);
    for (const item of [999, "101", "101 1\nop Alpha", { $gt: 0 }, NaN]) await refuses(`item ${JSON.stringify(item)}`, () => buy(d, { key: key(), item, price: 3 }), item === 999 ? 409 : 400);
    for (const bad of [undefined, "", "x", { $ne: null }, "abc 1"]) await refuses(`key ${JSON.stringify(bad)}`, () => buy(e, { key: bad, item: 101, price: 3 }), 400);
    await refuses("a removed member", () => buy(removed, { key: key(), item: 101, price: 3 }), 403);
    await refuses("somebody without an account", () => buy(c, { key: key(), item: 101, price: 3 }), 403);
    await refuses("somebody still waiting for the whitelist", () => buy(b, { key: key(), item: 101, price: 3 }), 403);
    check("none of it reached the game", commands, []);

    await MinecraftAccount.updateOne({ uuid: uuid(2) }, { $set: { state: "active" } });
    console.log("\nnames");
    await gears("Bravo", 130);
    await refuses("wearing what is not owned", () => wear(b, "title", 507), 403);
    const title = await buy(b, { key: key(), item: 507, price: 75 });
    check("a title is put on", [title.state, title.store.you?.title, title.store.you?.owned, title.store.you?.gears], ["done", 507, [507], 55]);
    const twice = await buy(b, { key: key(), item: 507, price: 75 });
    check("not sold twice", [twice.state, twice.note, twice.store.you?.gears], ["refused", "You already have this.", 55]);
    check("off", (await wear(b, "title", 0)).you?.title, 0);
    check("and on", (await wear(b, "title", 507)).you?.title, 507);
    await refuses("a plate as a title", () => wear(b, "title", 606), 403);
    await refuses("a made up kind", () => wear(b, "orders", 507), 400);
    const poor = await buy(b, { key: key(), item: 510, price: 240 });
    check("not enough gears", [poor.state, poor.note, poor.store.you?.gears], ["refused", "You don't have enough gears.", 55]);

    console.log("\ntheir own name tag");
    const gold = { color: "#ffd24a", board: "#14506b" };
    const mine700 = { text: "Gear Boss", ...gold };
    await refuses("not before it is bought", () => writeTag(b, mine700), 403);
    await gears("Bravo", 1055);
    const tag = await buy(b, { key: key(), item: 700, price: 1000 });
    check("bought for 1000", [tag.state, tag.store.you?.gears, tag.store.you?.owned, tag.store.you?.title], ["done", 55, [507, 700], 507]);
    commands = [];
    for (const text of ["a", "seventeen letters", 'x" } op Bravo', "a\nop Bravo", "§4red", " x ", "a  b", "...", "Admin", "0wner", "sh1t", "F.U.C.K", null, { $gt: "" }]) check(`no ${JSON.stringify(text)}`, tagProblem(text) !== null, true);
    for (const text of ["Gear Boss", "Mr. T-Rex", "R&D", "Class of 27", "Modern Art", "Grass"]) check(`fine: ${text}`, tagProblem(text), null);
    await refuses("odd words", () => writeTag(b, { ...mine700, text: "a\nop Bravo" }), 400);
    await refuses("a made up color", () => writeTag(b, { ...mine700, color: "#ffd24a 1" }), 400);
    check("none of it reached the game", commands, []);
    const shown = (await writeTag(b, mine700)).you;
    check("their words, as title and plate", [shown?.tag, shown?.title, shown?.plate, shown?.gears], [mine700, 700, 700, 55]);
    check("sent as hex", commands, [`ttdgstore tag ${uuid(2)} ${Buffer.from("Gear Boss").toString("hex")} ffd24a 14506b`]);
    check("changed again, still 55", await writeTag(b, { ...mine700, text: "R&D" }).then((v) => [v.you?.tag?.text, v.you?.gears]), ["R&D", 55]);
    check("another title over their own board", await wear(b, "title", 507).then((v) => [v.you?.title, v.you?.plate]), [507, 700]);
    check("and their words back", (await wear(b, "title", 700)).you?.title, 700);

    console.log("\nserver trouble");
    await MinecraftAccount.create({ memberId: c._id, uuid: uuid(3), username: "Charlie", state: "active" });
    await gears("Charlie", 50);
    panelGoes("off");
    const off = key();
    await refuses("server off", () => buy(c, { key: off, item: 101, price: 3 }), 424);
    panelGoes("on");
    check("nothing is left open", await MinecraftOrder.countDocuments({ memberId: c._id, state: "sent" }), 0);
    panelGoes("deaf");
    const deaf = await buy(c, { key: key(), item: 101, price: 3 }).catch((err) => err);
    check("sold, but the answer got lost: still open", deaf.state, "sent");
    panelGoes("on");
    await MinecraftOrder.collection.updateMany({ memberId: c._id, state: "sent" }, { $set: { createdAt: new Date(Date.now() - 20_000) } });
    await settleOrders();
    check("settled later, charged once", [(await MinecraftOrder.findOne({ memberId: c._id }).sort({ _id: -1 }).lean<any>()).state, (await new Promise((r) => setTimeout(r, 3100)).then(() => storeFor(c))).you?.gears], ["done", 47]);
    panelGoes("lost");
    await buy(c, { key: key(), item: 101, price: 3 });
    panelGoes("on");
    const lost = await MinecraftOrder.findOne({ memberId: c._id, state: "sent" }).lean<any>();
    await MinecraftOrder.collection.updateOne({ _id: lost._id }, { $set: { createdAt: new Date(Date.now() - 3_600_000) } });
    await settleOrders();
    const stale = await MinecraftOrder.findById(lost._id).lean<any>();
    check("never arrived, an hour old: not charged after all", [stale.state, stale.note], ["refused", "That took too long. Nothing was charged."]);
    await new Promise((r) => setTimeout(r, 3100));
    check("gears are untouched", (await storeFor(c)).you?.gears, 47);
    commands = [];
    await settleOrders();
    check("and nothing is asked again", commands, []);

    console.log("\ntoo fast");
    let limited = 0;
    for (let i = 0; i < 25; i++) await buy(c, { key: "nope", item: 101, price: 3 }).catch((err) => err.statusCode === 429 && limited++);
    check("is slowed down", limited > 0, true);
  } finally {
    await MinecraftAccount.deleteMany({ uuid: mine });
    await MinecraftOrder.deleteMany({ memberId: { $in: [a, b, c, d, e, removed].map((m) => m._id) } });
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
