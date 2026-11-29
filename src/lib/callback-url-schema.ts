import { z } from "zod";
import {
  allowPrivateCallbackHosts,
  describeUnsafeCallbackUrl,
} from "./safe-outbound";

/**
 * Zod field for an optional merchant webhook callback URL. Rejects anything
 * that is not a plain http(s) URL to a public host, with the reason as the
 * validation message. The host is resolved and checked again when a webhook is
 * actually delivered; this is the early, readable refusal.
 */
export function optionalCallbackUrl() {
  return z
    .string()
    .max(500)
    .superRefine((value, ctx) => {
      if (!value.trim()) return;
      const problem = describeUnsafeCallbackUrl(value, {
        allowPrivateHosts: allowPrivateCallbackHosts(),
      });
      if (problem) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem });
      }
    })
    .optional()
    .or(z.literal(""));
}
