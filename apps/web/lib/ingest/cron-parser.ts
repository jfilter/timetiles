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

export const calculateNextCronRun = (cronExpression: string, fromDate?: Date, timezone?: string): Date | null => {
  try {
    const cron = createCronSchedule(cronExpression, timezone);
    const from = fromDate ?? new Date();
    const next = cron.nextRun(from);
    const zone = cron.options.timezone;
    if (!next || !zone || zone === "UTC") return next;

    // Preserve the first occurrence in autumn and shift nonexistent spring times by the gap.
    const wall = createCronSchedule(cronExpression).nextRun(localClock(from, zone));
    if (!wall || wall.getTime() === localClock(next, zone).getTime()) return next;
    const shifted = wallClockToUtc(
      wall.getUTCFullYear(),
      wall.getUTCMonth() + 1,
      wall.getUTCDate(),
      wall.getUTCHours(),
      wall.getUTCMinutes(),
      zone
    );
    return shifted > from ? shifted : next;
  } catch {
    return null;
  }
};
