/**
 * Cron expression parser and scheduler utilities.
 *
 * Provides parsing and evaluation of cron expressions for scheduled ingests.
 * Supports standard 5-field cron syntax with common patterns like daily,
 * weekly, and monthly schedules. Used by the scheduled ingest system.
 *
 * All functions default to UTC when no timezone is specified (backward compatible).
 * When a timezone is provided, cron fields are matched against wall-clock time
 * in that timezone rather than UTC.
 *
 * @module
 * @category Utilities
 */

import { Cron } from "croner";

import { defaultIfEmpty } from "@/lib/utils/strings";
import { getDatePartsInTimezone, wallClockToUtc } from "@/lib/utils/timezone";

/**
 * Create an inert schedule for validation or next-run calculation with Payload's cron engine.
 * Uses five-field cron syntax and UTC unless a timezone is supplied.
 */
export const createCronSchedule = (cronExpression: string, timezone = "UTC"): Cron => {
  const parts = cronExpression.trim().split(/\s+/);
  if (parts.length !== 5) {
    throw new Error(`Invalid cron expression: ${cronExpression}. Expected 5 parts, got ${parts.length}`);
  }
  return new Cron(cronExpression, { timezone: defaultIfEmpty(timezone, "UTC"), mode: "5-part", paused: true });
};

// Use the UTC fields as a wall clock so Croner can match times inside a DST gap.
const localClock = (date: Date, zone: string): Date => {
  const { year, month, day, hour, minute, second } = getDatePartsInTimezone(date, zone);
  return new Date(Date.UTC(year, month - 1, day, hour, minute, second, date.getUTCMilliseconds()));
};

const firstOccurrence = (wall: Date, zone: string): Date => {
  // Try the previous day's offset first to select the earlier occurrence in a repeated hour.
  const previous = new Date(wall.getTime() - 86_400_000);
  const offset = localClock(previous, zone).getTime() - previous.getTime();
  const first = new Date(wall.getTime() - offset);
  if (localClock(first, zone).getTime() === wall.getTime()) return first;

  // A changed offset can also mean a spring gap. Shift the missing time forward by that gap.
  return wallClockToUtc(
    wall.getUTCFullYear(),
    wall.getUTCMonth() + 1,
    wall.getUTCDate(),
    wall.getUTCHours(),
    wall.getUTCMinutes(),
    zone
  );
};

export const calculateNextCronRun = (cronExpression: string, fromDate?: Date, timezone?: string): Date | null => {
  try {
    const from = fromDate ?? new Date();
    const cron = createCronSchedule(cronExpression);
    if (!timezone || timezone === "UTC") return cron.nextRun(from);

    let wall = cron.nextRun(localClock(from, timezone));
    while (wall) {
      const next = firstOccurrence(wall, timezone);
      if (next > from) return next;
      // A restart during the second occurrence must skip times that already ran in the first.
      wall = cron.nextRun(wall);
    }
    return null;
  } catch {
    return null;
  }
};
