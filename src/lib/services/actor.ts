import type { Role } from "../permissions";

/** The logged-in user performing an action. */
export type Actor = { id: number; role: Role; name: string };

/** A business-rule error with a message that is safe to show on screen. */
export class UserError extends Error {
  constructor(message: string, public code = "INVALID", public details?: unknown) {
    super(message);
    this.name = "UserError";
  }
}
