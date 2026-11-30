import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { TOUR_PAGES } from "../src/lib/tour-content";
import { isTourDismissed, parseTourState } from "../src/lib/tour-state";
import { applySettingsText, findSettingsTokens, parseSettingsToken } from "../src/lib/settings-text";

function allSources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) allSources(p, out);
    else if (/\.(tsx|ts)$/.test(name)) out.push(readFileSync(p, "utf8"));
  }
  return out;
}
const SOURCE = allSources("src").join("\n");

test("every tour section points at something that exists in the app", () => {
  for (const [area, pages] of Object.entries(TOUR_PAGES)) {
    const keys = new Set<string>();
    for (const page of pages) {
      assert.ok(!keys.has(page.key), `${area}: duplicate page ${page.key}`);
      keys.add(page.key);
      assert.ok(page.sections.length > 0, `${area}/${page.key} has no sections`);
      for (const s of page.sections) {
        assert.ok(s.title.length > 3 && s.body.length > 30, `${area}/${page.key}: thin text`);
        assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(s.title + s.body), "no emoji");
        const dataTour = /^\[data-tour="([^"]+)"\]$/.exec(s.target);
        const byId = /^#([\w-]+)$/.exec(s.target);
        const adminTab = /^\[aria-labelledby="(admin-tab-[\w-]+)"\]$/.exec(s.target);
        if (dataTour) {
          // Written literally, or passed down (tour="x", tourId={withTour ? "x" ...}, data-tour={a ? "x" : ...}).
          const id = dataTour[1];
          const passed = new RegExp(`tour(?:Id)?=\{?[^\n]{0,80}"${id}"`);
          assert.ok(SOURCE.includes(`data-tour="${id}"`) || passed.test(SOURCE), `missing data-tour="${id}"`);
        }
        else if (byId) assert.ok(SOURCE.includes(`id="${byId[1]}"`), `missing id="${byId[1]}"`);
        else if (adminTab) assert.ok(SOURCE.includes(`aria-labelledby="${adminTab[1]}"`), `missing ${adminTab[1]}`);
        else assert.equal(s.target, "main", `unexpected target ${s.target}`);
      }
    }
  }
});

test("the tour never states the fee balance limit, and its settings tokens are valid and replaced", () => {
  // The limit is the account's own (the card shows it), so the tour names
  // neither an amount nor {{fee_limit}}. Other super admin values (the fee,
  // the white-label surcharge) are settings tokens, which GuidedTour replaces
  // with the current values (useSettingsText) before anything is shown.
  for (const [area, pages] of Object.entries(TOUR_PAGES)) {
    for (const page of pages) {
      for (const s of page.sections) {
        const text = `${s.title} ${s.body}`;
        for (const token of findSettingsTokens(text)) {
          assert.ok(parseSettingsToken(token), `${area}/${page.key}: ${token} is not a valid settings token`);
        }
        assert.ok(!text.includes("{{fee_limit"), `${area}/${page.key}: the limit is the account's own`);
        const shown = applySettingsText(text);
        assert.ok(!shown.includes("{{"), `${area}/${page.key}: a settings token would show raw in the tour`);
        if (/fee balance|limit/i.test(shown)) {
          assert.doesNotMatch(shown, /\$\d|\d+ dollars/, `${area}/${page.key}: names an amount for the fee balance limit`);
        }
      }
    }
  }
  const guidedTour = readFileSync(join("src", "components", "GuidedTour.tsx"), "utf8");
  assert.match(guidedTour, /const \{ tDeep \} = useSettingsText\(\);/);
  assert.match(guidedTour, /tDeep\(TOUR_PAGES\[area\]\)/);
  const operations = TOUR_PAGES.admin.find((p) => p.key === "operations");
  assert.ok(operations);
  assert.match(operations.sections[0].body, /the fee balance limit at which direct rails pause \(the platform default; a merchant's profile can set its own\)/);
  assert.match(operations.sections[0].body, /Public pages, the docs and the guides show that default and update on their own\./);
});

test("the admin tour visits every admin tab", () => {
  const tabs = ["overview", "networks", "system", "rpc", "integrations", "wallets", "security", "operations", "aml", "affiliates", "inbox", "ads", "blog", "audit"];
  const visited = new Set(TOUR_PAGES.admin.map((p) => p.tab).filter(Boolean));
  for (const t of tabs) assert.ok(visited.has(t), `admin tab ${t} is not in the tour`);
});

test("the saved tour state is read defensively", () => {
  assert.deepEqual(parseTourState(null), {});
  assert.deepEqual(parseTourState("not json"), {});
  assert.deepEqual(parseTourState('["dismissed"]'), {});
  assert.deepEqual(parseTourState('{"dashboard":"dismissed","admin":"weird","x":"dismissed"}'), { dashboard: "dismissed" });
  assert.equal(isTourDismissed('{"admin":"dismissed"}', "admin"), true);
  assert.equal(isTourDismissed('{"admin":"active"}', "admin"), false);
});
