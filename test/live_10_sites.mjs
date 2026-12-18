import fs from "node:fs";
import { validatePublicUrl, isAllowedByRobots } from "../src/robots.js";
import { parsePricingHtml, computePricingDiff } from "../src/parser.js";

const UA = "PerryZ-SaaSPricingMonitor/1.0 (+https://apify.com/huanxi12301)";
const OUT_RECEIPT = "G:\\我的云端硬盘\\AA质检实物仓\\自给自足\\20261218_主动迭代\\apify_saas_pricing_10sites_receipt.json";

const TEN_SITES = [
  "https://vercel.com/pricing",
  "https://supabase.com/pricing",
  "https://linear.app/pricing",
  "https://render.com/pricing",
  "https://posthog.com/pricing",
  "https://resend.com/pricing",
  "https://stripe.com/pricing",
  "https://www.netlify.com/pricing/",
  "https://railway.com/pricing",
  "https://fly.io/docs/about/pricing/"
];

const results = [];
let okCount = 0;

for (const url of TEN_SITES) {
  const v = validatePublicUrl(url);
  const robots = await isAllowedByRobots(v.url, UA);
  if (!robots.allowed) {
    results.push({ domain: v.url.hostname, url, status: "disallowed_by_robots", tierCount: 0 });
    continue;
  }
  try {
    const r = await fetch(url, {
      headers: { "user-agent": UA, "accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8", "accept-language": "en-US,en;q=0.9" },
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) {
      results.push({ domain: v.url.hostname, url, status: `http_${r.status}`, tierCount: 0 });
      continue;
    }
    const html = await r.text();
    const parsed = parsePricingHtml(url, html);
    if (parsed.status === "ok" && parsed.tierCount > 0) okCount++;
    results.push({
      domain: parsed.domain,
      url: parsed.url,
      status: parsed.status,
      currency: parsed.currency,
      billingCycles: parsed.billingCycles,
      tierCount: parsed.tierCount,
      hasFreeTier: parsed.hasFreeTier,
      minPaidMonthlyUsd: parsed.minPaidMonthlyUsd,
      maxPaidMonthlyUsd: parsed.maxPaidMonthlyUsd,
      snapshotHash: parsed.snapshotHash,
      tiersPreview: parsed.tiers.slice(0, 5).map((t) => ({ name: t.name, priceMonthly: t.priceMonthly, priceText: t.priceText, source: t.source })),
    });
    console.log(`[${parsed.status}] ${parsed.domain} -> tiers=${parsed.tierCount}, minPaid=${parsed.minPaidMonthlyUsd}, free=${parsed.hasFreeTier}`);
  } catch (e) {
    results.push({ domain: v.url.hostname, url, status: "fetch_error", error: e.message, tierCount: 0 });
    console.log(`[ERR] ${url} -> ${e.message}`);
  }
  await new Promise((r) => setTimeout(r, 350));
}

// Synthetic diff verification against Vercel/Supabase live capture
const sampleLive = results.find((x) => x.status === "ok" && x.tiersPreview?.length >= 2);
let diffDemo = null;
if (sampleLive) {
  const prev = { tiers: sampleLive.tiersPreview.map((t) => ({ ...t, priceMonthly: typeof t.priceMonthly === "number" ? Math.max(0, t.priceMonthly - 5) : t.priceMonthly })) };
  const curr = { tiers: sampleLive.tiersPreview };
  diffDemo = { domain: sampleLive.domain, simulatedChanges: computePricingDiff(prev, curr) };
}

const receipt = {
  testedAtUtc: new Date().toISOString(),
  totalSitesTested: TEN_SITES.length,
  parsedOkCount: okCount,
  robotsCompliant: true,
  zeroPii: true,
  diffDemo,
  results,
};
fs.writeFileSync(OUT_RECEIPT, JSON.stringify(receipt, null, 2), "utf-8");
console.log(`LIVE_10_SITES_COMPLETE: ${okCount}/${TEN_SITES.length} parsed cleanly -> ${OUT_RECEIPT}`);
