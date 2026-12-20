// lib/minecraft/eligibility.ts
// Who may be on the Minecraft whitelist.
export const ELIGIBLE_STATUSES = ["Active", "Alumni"];

export function isEligible(member: { status?: string | null } | null | undefined): boolean {
  return ELIGIBLE_STATUSES.includes(String(member?.status ?? ""));
}
