import { DateTime } from "effect";

/** Returns the current time as an ISO 8601 UTC string. */
export const isoTimestamp = (): string =>
  DateTime.formatIso(DateTime.nowUnsafe());
