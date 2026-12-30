export type AccountState = "adding" | "active" | "missing";

export interface Friend {
  id: string;
  username: string;
  state: AccountState;
  expiresAt: string;
}

export interface MinecraftStatus {
  address: string;
  eligible: boolean;
  account: { username: string; state: AccountState } | null;
  guests: Friend[];
}

export interface ServerInfo {
  address: string;
  online: boolean;
  players: number;
  max: number;
  version: string;
  who: { uuid: string; name: string }[];
  /// A live map to show, if the server has one.
  map: string | null;
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { cache: "no-store", ...init });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(body?.error || "Something went wrong.", res.status);
  return body as T;
}
