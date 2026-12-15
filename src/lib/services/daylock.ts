import type { DB } from "../db";
import { localDate } from "../time";
import { UserError } from "./actor";

// SRS WF-03: after day closing the day is locked. Nothing new can be recorded on that date
// (bills, payments, returns, expenses, supplier payments) until the Owner reopens it with a reason.

export function isDayClosed(db: DB, date: string): boolean {
  return !!db.prepare("SELECT 1 FROM day_closings WHERE local_date = ? AND reopened_at IS NULL").get(date);
}

export function assertDayOpen(db: DB, date: string = localDate()) {
  if (isDayClosed(db, date)) {
    throw new UserError("Is din ki closing ho chuki hai. Owner din dobara khol sakta hai (Din Band page).", "DAY_CLOSED");
  }
}
