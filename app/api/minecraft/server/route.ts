// Is the server up, and who is playing. Public, like the server's own listing:
// the landing page shows it before anybody signs in. Minecraft names only,
// never whose they are.
import { NextResponse } from "next/server";
import { mapUrl, serverAddress, serverVersion } from "@/lib/minecraft/accounts";
import { serverStatus } from "@/lib/minecraft/ping";

export const dynamic = "force-dynamic";

export async function GET() {
  const address = serverAddress();
  const status = await serverStatus(address);
  return NextResponse.json({
    address,
    ...status,
    version: status.version ?? serverVersion(),
    map: mapUrl(),
  });
}
