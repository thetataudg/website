// lib/minecraft/ping.ts
// Asks the game server who is on, the same way Minecraft's own server list
// does: a handshake, a status request, and one JSON answer.
import { resolveSrv } from "node:dns/promises";
import { connect } from "node:net";
import { isUsername, normalizeUuid } from "@/lib/minecraft/username";

export interface ServerStatus {
  online: boolean;
  players: number;
  max: number;
  version: string | null;
  /// Who is on. The game sends at most 12, and leaves out anybody who has
  /// turned off "Allow server listings".
  who: { uuid: string; name: string }[];
}

const OFFLINE: ServerStatus = { online: false, players: 0, max: 0, version: null, who: [] };
const DEFAULT_PORT = 25565;
const TIMEOUT_MS = 3000;
const CACHE_MS = 30_000;
/// Status answers are a few kilobytes; anything past this is not one.
const MAX_BYTES = 512 * 1024;

function varint(value: number): Buffer {
  const bytes: number[] = [];
  do {
    bytes.push((value & 0x7f) | (value > 0x7f ? 0x80 : 0));
    value >>>= 7;
  } while (value);
  return Buffer.from(bytes);
}

function packet(...parts: Buffer[]): Buffer {
  const body = Buffer.concat(parts);
  return Buffer.concat([varint(body.length), body]);
}

/// The value and where it ends, or null if the bytes have not all arrived.
function readVarint(data: Buffer, at: number): [number, number] | null {
  let value = 0;
  for (let i = 0; i < 5; i++) {
    if (at + i >= data.length) return null;
    const byte = data[at + i];
    value |= (byte & 0x7f) << (7 * i);
    if (!(byte & 0x80)) return [value, at + i + 1];
  }
  throw new Error("Bad varint");
}

function readStatus(data: Buffer): any | null {
  const length = readVarint(data, 0);
  if (!length || data.length < length[1] + length[0]) return null;
  const id = readVarint(data, length[1])!;
  const text = readVarint(data, id[1])!;
  return JSON.parse(data.toString("utf8", text[1], text[1] + text[0]));
}

function query(host: string, port: number): Promise<any> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port });
    const finish = (error: Error | null, value?: any) => {
      clearTimeout(timer);
      socket.destroy();
      if (error) reject(error);
      else resolve(value);
    };
    const timer = setTimeout(() => finish(new Error("Timed out")), TIMEOUT_MS);
    let data = Buffer.alloc(0);
    socket.on("connect", () => {
      const name = Buffer.from(host);
      const portBytes = Buffer.from([port >> 8, port & 0xff]);
      socket.write(packet(varint(0), varint(0), varint(name.length), name, portBytes, varint(1)));
      socket.write(packet(varint(0)));
    });
    socket.on("data", (chunk) => {
      data = Buffer.concat([data, chunk]);
      if (data.length > MAX_BYTES) return finish(new Error("Answer too long"));
      try {
        const status = readStatus(data);
        if (status) finish(null, status);
      } catch (err: any) {
        finish(err);
      }
    });
    socket.on("error", (err) => finish(err));
    socket.on("close", () => finish(new Error("Closed early")));
  });
}

async function locate(address: string): Promise<[string, number]> {
  const [host, port] = address.split(":");
  if (port) return [host, Number(port)];
  // Minecraft checks for an SRV record first, so a custom port still works.
  const [record] = await resolveSrv(`_minecraft._tcp.${host}`).catch(() => []);
  return record ? [record.name, record.port] : [host, DEFAULT_PORT];
}

function listed(sample: unknown): ServerStatus["who"] {
  if (!Array.isArray(sample)) return [];
  return sample
    .map((p) => ({ uuid: normalizeUuid(p?.id), name: String(p?.name ?? "") }))
    .filter((p) => isUsername(p.name) && /^[0-9a-f]{32}$/.test(p.uuid))
    .slice(0, 20);
}

export async function pingServer(address: string): Promise<ServerStatus> {
  try {
    const status = await query(...(await locate(address)));
    return {
      online: true,
      players: Number(status?.players?.online) || 0,
      max: Number(status?.players?.max) || 0,
      version: typeof status?.version?.name === "string" ? status.version.name.slice(0, 40) : null,
      who: listed(status?.players?.sample),
    };
  } catch {
    return OFFLINE;
  }
}

let cached: { at: number; address: string; status: Promise<ServerStatus> } | null = null;

/// One ping per half minute however many people have the page open.
export function serverStatus(address: string): Promise<ServerStatus> {
  if (!cached || cached.address !== address || Date.now() - cached.at > CACHE_MS) {
    cached = { at: Date.now(), address, status: pingServer(address) };
  }
  return cached.status;
}
