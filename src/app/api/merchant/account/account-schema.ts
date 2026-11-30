import { z } from "zod";
import { PASSWORD_MAX_LENGTH } from "./password-policy";

/** Body of POST /api/merchant/account. One action today; the union leaves room for more. */
export const AccountActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("change_password"),
    current_password: z
      .string({ error: "Enter your current password." })
      .min(1, "Enter your current password.")
      .max(PASSWORD_MAX_LENGTH, "Enter your current password."),
    // The policy (checkNewPassword) gives the precise reason; this only bounds the input.
    new_password: z
      .string({ error: "Enter a new password." })
      .min(1, "Enter a new password.")
      .max(PASSWORD_MAX_LENGTH * 4, `Use at most ${PASSWORD_MAX_LENGTH} characters.`),
    // Empty, or the 6 digits of a code from request_wallet_lock_otp.
    otp_code: z
      .string()
      .trim()
      .regex(/^(?:\d{6})?$/, "The code has 6 digits.")
      .optional(),
  }),
]);

export type AccountAction = z.infer<typeof AccountActionSchema>;
