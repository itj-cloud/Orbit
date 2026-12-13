/** Job status labels a business can rename, in the order a job moves through them. */
export const LABEL_KEYS = [
  "scheduled",
  "confirmed",
  "assigned",
  "en_route",
  "in_progress",
  "completed",
  "awaiting_payment",
  "closed",
  "cancelled",
] as const;
