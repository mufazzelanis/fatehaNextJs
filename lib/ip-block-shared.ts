/** IP block kinds (client-safe). */
export const BLOCK_SCOPES = ["order", "site"] as const;
export type BlockScope = (typeof BLOCK_SCOPES)[number];
export const isBlockScope = (v: string): v is BlockScope => (BLOCK_SCOPES as readonly string[]).includes(v);

export const SCOPE_LABEL: Record<BlockScope, string> = {
  order: "orders only",
  site: "whole site",
};

export const SCOPE_HELP: Record<BlockScope, string> = {
  order: "Can open the site but every order is refused. Safe for mobile-data IPs.",
  site: "Every page is refused — they see “not available” (also from ads). Best for a fixed Wi-Fi/broadband IP or for a few days.",
};

/** Block length choices on the form (0 = permanent). */
export const BLOCK_DAYS = [
  { days: 1, label: "1 day" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
  { days: 0, label: "Permanent" },
] as const;
