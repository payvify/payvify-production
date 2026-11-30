/**
 * The rules a new account password must meet, shared by the change-password
 * route (the authority) and the form on /dashboard/security (live feedback).
 * No imports, so the browser bundle and the unit tests can load it; the
 * request schema is in account-schema.ts.
 *
 * Sign-in accepts at most 128 characters (api/auth/login), so a longer
 * password could never be used: 128 is the hard upper bound here too.
 */

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export type PasswordRule =
  | "min_length"
  | "max_length"
  | "edge_spaces"
  | "contains_username"
  | "same_as_current"
  | "repeated_character"
  | "too_common";

export interface PasswordProblem {
  rule: PasswordRule;
  message: string;
}

export interface PasswordCheck {
  ok: boolean;
  problems: PasswordProblem[];
}

const MESSAGES: Record<PasswordRule, string> = {
  min_length: `Use at least ${PASSWORD_MIN_LENGTH} characters.`,
  max_length: `Use at most ${PASSWORD_MAX_LENGTH} characters.`,
  edge_spaces: "Remove the spaces at the start or end of the password.",
  contains_username: "Do not use your username in the password.",
  same_as_current: "Choose a password that is different from your current one.",
  repeated_character: "Do not repeat a single character.",
  too_common: "This password is too easy to guess. Choose something less common.",
};

/**
 * Passwords of the minimum length or longer that appear at the top of every
 * breached-password list. Compared in lower case. A short list on purpose:
 * it catches the obvious choices; the length rule does the rest.
 */
const COMMON_PASSWORDS = new Set([
  "password1234",
  "password12345",
  "password123456",
  "password1234567",
  "password12345678",
  "passwordpassword",
  "password!234",
  "123456789012",
  "1234567890123",
  "12345678901234",
  "123123123123",
  "111111111111",
  "000000000000",
  "qwertyuiopas",
  "qwerty123456",
  "qwertyqwerty",
  "1q2w3e4r5t6y",
  "1qaz2wsx3edc",
  "asdfghjkl123",
  "iloveyou1234",
  "letmein12345",
  "welcome12345",
  "welcome123456",
  "changeme1234",
  "admin1234567",
  "administrator",
  "abc123456789",
  "abcdefghijkl",
  "payvify12345",
  "payvify123456",
  "payvifypassword",
]);

/** Length in characters as a person counts them (code points, not UTF-16 units). */
export function passwordLength(password: string): number {
  return [...password].length;
}

/** True when every character follows the previous one up or down by one (abcdef..., 9876...). */
function isStraightSequence(text: string): boolean {
  const codes = [...text.toLowerCase()].map((c) => c.codePointAt(0) ?? 0);
  if (codes.length < 3) return false;
  const step = codes[1] - codes[0];
  if (step !== 1 && step !== -1) return false;
  for (let i = 2; i < codes.length; i++) {
    const diff = codes[i] - codes[i - 1];
    // Digits may wrap around: ...7890123.
    const wraps =
      (step === 1 && codes[i - 1] === 57 && codes[i] === 48) ||
      (step === -1 && codes[i - 1] === 48 && codes[i] === 57);
    if (diff !== step && !wraps) return false;
  }
  return true;
}

/**
 * Checks a new password. `currentPassword` is the one the person typed as
 * their current password (verified separately against the stored hash).
 * Every problem is reported, in the order the form shows them.
 */
export function checkNewPassword(input: {
  password: string;
  username: string;
  currentPassword?: string | null;
}): PasswordCheck {
  const password = typeof input.password === "string" ? input.password : "";
  const username = (input.username || "").trim().toLowerCase();
  const lower = password.toLowerCase();
  const length = passwordLength(password);
  const problems: PasswordProblem[] = [];
  const add = (rule: PasswordRule) => problems.push({ rule, message: MESSAGES[rule] });

  if (length < PASSWORD_MIN_LENGTH) add("min_length");
  if (length > PASSWORD_MAX_LENGTH) add("max_length");
  if (password.length > 0 && password !== password.trim()) add("edge_spaces");
  if (username.length >= 3 && lower.includes(username)) add("contains_username");
  if (
    typeof input.currentPassword === "string" &&
    input.currentPassword.length > 0 &&
    password === input.currentPassword
  ) {
    add("same_as_current");
  }
  if (length > 1 && /^(.)\1+$/su.test(password)) add("repeated_character");
  else if (
    length >= PASSWORD_MIN_LENGTH &&
    (COMMON_PASSWORDS.has(lower) || isStraightSequence(password))
  ) {
    add("too_common");
  }

  return { ok: problems.length === 0, problems };
}

/** The checklist under the password field: each rule with whether it is met. */
export function passwordChecklist(input: {
  password: string;
  username: string;
  currentPassword?: string | null;
}): Array<{ rule: "min_length" | "contains_username" | "same_as_current"; label: string; met: boolean }> {
  const failed = new Set(checkNewPassword(input).problems.map((p) => p.rule));
  const typed = (input.password || "").length > 0;
  return [
    {
      rule: "min_length",
      label: `At least ${PASSWORD_MIN_LENGTH} characters`,
      met: typed && !failed.has("min_length"),
    },
    {
      rule: "contains_username",
      label: "Does not contain your username",
      met: typed && !failed.has("contains_username"),
    },
    {
      rule: "same_as_current",
      label: "Different from your current password",
      met: typed && Boolean(input.currentPassword) && !failed.has("same_as_current"),
    },
  ];
}
