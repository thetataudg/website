"use client";

// Who is looking at the page: signed out, or a member and their whitelist
// entry. Shared by the whitelist and the chat.
import { useCallback, useEffect, useState } from "react";

import { api, ApiError, type MinecraftStatus } from "./types";

export interface Membership {
  status: MinecraftStatus | null;
  signedOut: boolean;
  error: string;
  setStatus(status: MinecraftStatus): void;
  load(): Promise<void>;
}

export const signInTo = (section: string) =>
  `/sign-in?redirect_url=${encodeURIComponent(`/minecraft#${section}`)}`;

export function useMembership(): Membership {
  const [status, setStatus] = useState<MinecraftStatus | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setStatus(await api<MinecraftStatus>("/api/minecraft"));
      setSignedOut(false);
      setError("");
    } catch (err: any) {
      if (err instanceof ApiError && err.status === 401) setSignedOut(true);
      else setError(err.message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  return { status, signedOut, error, setStatus, load };
}
