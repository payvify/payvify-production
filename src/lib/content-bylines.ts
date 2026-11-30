/**
 * Bylines of the stored guides and articles.
 *
 * The articles were seeded under named individuals with senior titles and
 * biographies ("Principal Web3 Security Architect, 12+ years", "Lead Smart
 * Contract Auditor") and an "independent" reviewer. Payvify has no such staff
 * and no audit took place, so on financial content those bylines are claims a
 * reader cannot rely on. Each named individual is replaced by the Payvify team
 * whose subject the article covers, with a plain description of that team.
 *
 * Applied once to stored rows by applyContentBylines (db.ts); every changed
 * value is copied to content_corrections_backup first, so it can be restored.
 */

export const CONTENT_BYLINES_MARKER_KEY = "content_bylines_v1";

/** The seeded individuals and the team each one becomes. */
export const BYLINE_REPLACEMENTS: ReadonlyArray<{ from: string; to: string }> = [
  { from: "Marcus Vance", to: "Payvify Security Engineering" },
  { from: "Elena Rostova", to: "Payvify Protocol Engineering" },
  { from: "Devon Lindqvist", to: "Payvify Protocol Engineering" },
  { from: "Claire Moreau", to: "Payvify Product Team" },
  { from: "Claire Sterling", to: "Payvify Research" },
];

/** What each team byline says about itself (role line and short biography). */
export const TEAM_BYLINES: ReadonlyArray<{ name: string; role: string; bio: string }> = [
  {
    name: "Payvify Security Engineering",
    role: "Security engineering team",
    bio: "The team that builds Payvify's payment verification, webhook signing, 2FA wallet locks and sanctions screening.",
  },
  {
    name: "Payvify Protocol Engineering",
    role: "Protocol and integrations team",
    bio: "The team that builds Payvify's checkout, the payment router contract and the multi-chain payment verification.",
  },
  {
    name: "Payvify Product Team",
    role: "Product and checkout team",
    bio: "The team that designs Payvify's checkout, dashboards and merchant onboarding.",
  },
  {
    name: "Payvify Research",
    role: "Payments research team",
    bio: "The Payvify team that studies payment costs, settlement times and regulation for merchants who accept crypto.",
  },
  {
    name: "Payvify Infrastructure Engineering",
    role: "Infrastructure team",
    bio: "The team that runs Payvify's servers, RPC failover and monitoring.",
  },
  {
    name: "Payvify Security & Infrastructure Engineering",
    role: "Security and infrastructure team",
    bio: "The team that hardens and runs Payvify's servers, database and network edge.",
  },
  {
    name: "Payvify Compliance & Security Architecture",
    role: "Compliance and security team",
    bio: "The team responsible for Payvify's sanctions screening and compliance design.",
  },
];

/** True for a byline that names a Payvify team rather than a person. */
export function isTeamByline(name: string | null | undefined): boolean {
  return /^payvify\b/i.test(String(name || "").trim());
}
