import { Actor } from "apify";
import { validatePublicUrl, isAllowedByRobots } from "./robots.js";
import { parsePricingHtml, computePricingDiff } from "./parser.js";

const USER_AGENT = "PerryZ-SaaSPricingMonitor/1.0 (+https://apify.com/huanxi12301; respectful public pricing monitor)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function safeCharge(eventName, count = 1) {
  try {
    if (typeof Actor.charge === "function") {
      await Actor.charge({ eventName, count });
    }
  } catch (err) {
    console.log(`[PPE] Charge notice (${eventName}): ${err.message}`);
  }
}

await Actor.init();

try {
  const input = (await Actor.getInput()) || {};
  const urls = Array.isArray(input.urls) && input.urls.length > 0
    ? input.urls
    : ["https://vercel.com/pricing", "https://supabase.com/pricing", "https://linear.app/pricing"];
  const previousSnapshots = Array.isArray(input.previousSnapshots) ? input.previousSnapshots : [];
  const webhookUrl = typeof input.webhookUrl === "string" ? input.webhookUrl.trim() : "";
  const respectRobotsTxt = input.respectRobotsTxt !== false;
  const requestDelayMs = Math.max(100, Math.min(5000, Number(input.requestDelayMs || 400)));

  await safeCharge("actor-start", 1);

  const prevByDomain = new Map();
  for (const snap of previousSnapshots) {
    if (snap?.domain) prevByDomain.set(String(snap.domain).toLowerCase(), snap);
  }

  const results = [];
  let parsedOkCount = 0;
  let totalChangesCount = 0;

  for (let i = 0; i < urls.length; i++) {
    const rawUrl = urls[i];
    const check = validatePublicUrl(rawUrl);
    if (!check.ok) {
      const failed = { domain: null, url: rawUrl, status: "invalid_url", error: check.reason, capturedAtUtc: new Date().toISOString(), tierCount: 0, changesCount: 0, tiers: [], changes: [] };
      await Actor.pushData(failed);
      results.push(failed);
      continue;
    }

    const urlObj = check.url;
    if (respectRobotsTxt) {
      const robots = await isAllowedByRobots(urlObj, USER_AGENT);
      if (!robots.allowed) {
        const skipped = { domain: urlObj.hostname.replace(/^www\./, ""), url: urlObj.href, status: "disallowed_by_robots", capturedAtUtc: new Date().toISOString(), tierCount: 0, changesCount: 0, tiers: [], changes: [] };
        await Actor.pushData(skipped);
        results.push(skipped);
        continue;
      }
    }

    try {
      const res = await fetch(urlObj.href, {
        headers: {
          "user-agent": USER_AGENT,
          "accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
          "accept-language": "en-US,en;q=0.9",
        },
        signal: AbortSignal.timeout(15000),
      });

      if (!res.ok) {
        const errItem = { domain: urlObj.hostname.replace(/^www\./, ""), url: urlObj.href, status: `http_${res.status}`, capturedAtUtc: new Date().toISOString(), tierCount: 0, changesCount: 0, tiers: [], changes: [] };
        await Actor.pushData(errItem);
        results.push(errItem);
        continue;
      }

      const html = await res.text();
      const parsed = parsePricingHtml(urlObj.href, html);

      // Only charge pricing-page-parsed when structured tiers were actually extracted
      if (parsed.status === "ok" && parsed.tierCount > 0) {
        parsedOkCount++;
        await safeCharge("pricing-page-parsed", 1);
      }

      const prev = prevByDomain.get(parsed.domain.toLowerCase());
      const changes = prev ? computePricingDiff(prev, parsed) : [];
      parsed.changes = changes;
      parsed.changesCount = changes.length;

      if (prev) {
        await safeCharge("diff-alert-generated", 1);
        totalChangesCount += changes.length;
      }

      await Actor.pushData(parsed);
      results.push(parsed);
    } catch (err) {
      const errItem = { domain: urlObj.hostname.replace(/^www\./, ""), url: urlObj.href, status: "fetch_error", error: err.message, capturedAtUtc: new Date().toISOString(), tierCount: 0, changesCount: 0, tiers: [], changes: [] };
      await Actor.pushData(errItem);
      results.push(errItem);
    }

    if (i < urls.length - 1) await sleep(requestDelayMs);
  }

  const changedItems = results.filter((r) => (r.changesCount || 0) > 0);
  let webhookSent = false;
  if (webhookUrl && changedItems.length > 0 && validatePublicUrl(webhookUrl).ok) {
    try {
      const wr = await fetch(webhookUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          source: "saas-pricing-change-monitor",
          capturedAtUtc: new Date().toISOString(),
          changedDomains: changedItems.map((c) => ({ domain: c.domain, url: c.url, changes: c.changes })),
        }),
        signal: AbortSignal.timeout(8000),
      });
      webhookSent = wr.ok;
    } catch {}
  }

  await Actor.setValue("SUMMARY", {
    capturedAtUtc: new Date().toISOString(),
    requestedUrls: urls.length,
    parsedOkCount,
    totalChangesCount,
    webhookSent,
  });
} finally {
  await Actor.exit();
}
