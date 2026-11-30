import { query, queryOne } from "@/lib/db";
import {
  ACCOUNT_ACTIVITY_EVENT_TYPES,
  LOGIN_FAILED_PREFIX,
  LOGIN_FAILURE_EVENTS,
  LOGIN_SUCCESS_EVENTS,
  SECURITY_PAGE_SIZE,
  SUPPORT_IP_LABEL,
} from "@/components/dashboard/security/security-events";

/**
 * Queries behind /dashboard/security: the signed-in user's own security_logs
 * rows only (read by user_id, served by idx_security_logs_user_created).
 * Static statements, so scripts/validate-sql.cjs checks them; the statement
 * builders below are pure, so the unit tests check their parameters.
 *
 * Rows that Payvify support's actions write to the account (ip_address
 * "admin-console", SUPPORT_IP_LABEL) are account activity. They never count as
 * a sign-in, so the sign-in queries leave that address out.
 */

export interface SecurityLogEntry {
  id: string;
  event_type: string;
  ip_address: string;
  user_agent: string | null;
  severity: string;
  details: string;
  created_at: string;
}

export interface SecurityStatement {
  text: string;
  values: unknown[];
}

const LOGIN_EVENTS: string[] = [...LOGIN_SUCCESS_EVENTS, ...LOGIN_FAILURE_EVENTS];

/**
 * $1 user id, $2 sign-in event types, $3 prefix of refused sign-ins
 * (LOGIN_FAILED_), $4 the address of support rows, which are never sign-ins.
 */
const COUNT_SIGN_INS_SQL = `SELECT COUNT(*)::int AS total
     FROM security_logs
     WHERE user_id = $1 AND (event_type = ANY($2::text[]) OR starts_with(event_type, $3::text))
       AND ip_address <> $4::text`;

/** As above, then $5 limit and $6 offset. */
const PAGE_SIGN_INS_SQL = `SELECT id, event_type, ip_address, user_agent, severity, details, created_at
     FROM security_logs
     WHERE user_id = $1 AND (event_type = ANY($2::text[]) OR starts_with(event_type, $3::text))
       AND ip_address <> $4::text
     ORDER BY created_at DESC, id DESC
     LIMIT $5 OFFSET $6`;

/** $1 user id, $2 activity event types. */
const COUNT_ACTIVITY_SQL = `SELECT COUNT(*)::int AS total
     FROM security_logs
     WHERE user_id = $1 AND event_type = ANY($2::text[])`;

/** As above, then $3 limit and $4 offset. */
const PAGE_ACTIVITY_SQL = `SELECT id, event_type, ip_address, user_agent, severity, details, created_at
     FROM security_logs
     WHERE user_id = $1 AND event_type = ANY($2::text[])
     ORDER BY created_at DESC, id DESC
     LIMIT $3 OFFSET $4`;

/** $1 user id, $2 sign-in event types that opened a session, $3 the address of support rows. */
const LAST_SIGN_IN_SQL = `SELECT id, event_type, ip_address, user_agent, severity, details, created_at
     FROM security_logs
     WHERE user_id = $1 AND event_type = ANY($2::text[])
       AND ip_address <> $3::text
     ORDER BY created_at DESC
     LIMIT 1`;

function offsetFor(page: number): number {
  return (Math.max(1, Math.floor(page)) - 1) * SECURITY_PAGE_SIZE;
}

export function signInCountStatement(userId: string): SecurityStatement {
  return { text: COUNT_SIGN_INS_SQL, values: [userId, LOGIN_EVENTS, LOGIN_FAILED_PREFIX, SUPPORT_IP_LABEL] };
}

export function signInPageStatement(userId: string, page: number): SecurityStatement {
  return {
    text: PAGE_SIGN_INS_SQL,
    values: [userId, LOGIN_EVENTS, LOGIN_FAILED_PREFIX, SUPPORT_IP_LABEL, SECURITY_PAGE_SIZE, offsetFor(page)],
  };
}

export function activityCountStatement(userId: string): SecurityStatement {
  return { text: COUNT_ACTIVITY_SQL, values: [userId, [...ACCOUNT_ACTIVITY_EVENT_TYPES]] };
}

export function activityPageStatement(userId: string, page: number): SecurityStatement {
  return {
    text: PAGE_ACTIVITY_SQL,
    values: [userId, [...ACCOUNT_ACTIVITY_EVENT_TYPES], SECURITY_PAGE_SIZE, offsetFor(page)],
  };
}

export function lastSignInStatement(userId: string): SecurityStatement {
  return { text: LAST_SIGN_IN_SQL, values: [userId, [...LOGIN_SUCCESS_EVENTS], SUPPORT_IP_LABEL] };
}

export async function loadSignIns(userId: string, page: number): Promise<{ total: number; rows: SecurityLogEntry[] }> {
  const count = signInCountStatement(userId);
  const list = signInPageStatement(userId, page);
  const [total, rows] = await Promise.all([
    queryOne<{ total: number }>(count.text, count.values),
    query<SecurityLogEntry>(list.text, list.values),
  ]);
  return { total: Number(total?.total ?? 0), rows };
}

export async function loadAccountActivity(
  userId: string,
  page: number
): Promise<{ total: number; rows: SecurityLogEntry[] }> {
  const count = activityCountStatement(userId);
  const list = activityPageStatement(userId, page);
  const [total, rows] = await Promise.all([
    queryOne<{ total: number }>(count.text, count.values),
    query<SecurityLogEntry>(list.text, list.values),
  ]);
  return { total: Number(total?.total ?? 0), rows };
}

/** The latest sign-in that opened a session, for the account summary. */
export async function loadLastSignIn(userId: string): Promise<SecurityLogEntry | null> {
  const stmt = lastSignInStatement(userId);
  return await queryOne<SecurityLogEntry>(stmt.text, stmt.values);
}
