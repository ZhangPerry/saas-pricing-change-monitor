import assert from "node:assert/strict";
import { validatePublicUrl, parseRobotsTxt } from "../src/robots.js";
import { parsePricingHtml, computePricingDiff } from "../src/parser.js";

// Test 1: SSRF / private IP guard
assert.equal(validatePublicUrl("http://127.0.0.1:8080/pricing").ok, false);
assert.equal(validatePublicUrl("file:///etc/passwd").ok, false);
assert.equal(validatePublicUrl("https://vercel.com/pricing").ok, true);
console.log("TEST 1 PASS: Public URL & SSRF guard");

// Test 2: robots.txt parser respects Disallow & Allow precedence
const robots = `
User-agent: *
Disallow: /admin
Disallow: /private/
Allow: /pricing
`;
assert.equal(parseRobotsTxt(robots, "/pricing"), true);
assert.equal(parseRobotsTxt(robots, "/admin/settings"), false);
assert.equal(parseRobotsTxt(robots, "/private/pricing"), false);
console.log("TEST 2 PASS: robots.txt parser");

// Test 3: Pricing HTML extraction (Free + Pro + Enterprise)
const sampleHtml = `<!doctype html><html><head><title>Acme Pricing</title></head><body>
  <main>
    <p>Billed monthly or save 20% annually.</p>
    <section>
      <div class="card"><h3>Free</h3><p>$0/month</p><ul><li>1 seat</li><li>500 rows</li></ul><a href="/signup">Start Free</a></div>
      <div class="card"><h3>Pro</h3><p>$29/mo</p><ul><li>10 seats</li><li>Unlimited exports</li></ul><a href="/buy">Get Started</a></div>
      <div class="card"><h3>Enterprise</h3><p>Custom pricing — Contact sales</p><ul><li>SSO &amp; SLA</li></ul><a href="/sales">Talk to Sales</a></div>
    </section>
  </main>
</body></html>`;

const parsed = parsePricingHtml("https://acme.example.com/pricing", sampleHtml);
assert.equal(parsed.status, "ok");
assert.equal(parsed.tierCount, 3);
assert.equal(parsed.hasFreeTier, true);
assert.equal(parsed.minPaidMonthlyUsd, 29);
assert.ok(parsed.billingCycles.includes("monthly") && parsed.billingCycles.includes("annual"));
console.log("TEST 3 PASS: Extracted 3 tiers, minPaid=$29, billingCycles=" + parsed.billingCycles.join(","));

// Test 4: Diff detection (price increase + tier added + tier removed)
const nextHtml = sampleHtml
  .replace("$29/mo", "$39/mo")
  .replace("<h3>Enterprise</h3><p>Custom pricing — Contact sales</p><ul><li>SSO &amp; SLA</li></ul><a href=\"/sales\">Talk to Sales</a>", "<h3>Scale</h3><p>$99/mo</p><ul><li>Priority SLA</li></ul><a href=\"/scale\">Start Scale</a>");
const nextParsed = parsePricingHtml("https://acme.example.com/pricing", nextHtml);
const changes = computePricingDiff(parsed, nextParsed);
assert.ok(changes.some((c) => c.type === "price_increase" && c.tier === "Pro" && c.before === 29 && c.after === 39));
assert.ok(changes.some((c) => c.type === "tier_added" && c.tier === "Scale"));
assert.ok(changes.some((c) => c.type === "tier_removed" && c.tier === "Enterprise"));
console.log("TEST 4 PASS: Diff engine caught price_increase (+34.5%), tier_added, tier_removed");

// Test 5 (Regression guard for v0.0.3): usage-fallback priceText MUST match priceMonthly (never "$0/mo" for $20)
// and single-tier JSON-LD stub MUST yield to richer DOM/fallback extraction
const vercelStyleHtml = `<!doctype html><html><head><title>Cloud Pricing</title>
  <script type="application/ld+json">{"@type":"Product","name":"Cloud","offers":{"@type":"Offer","price":"0","priceCurrency":"USD"}}</script>
</head><body><main>
  <p>Start free at $0/mo. Upgrade to team compute starting at $20/mo with usage-based bandwidth.</p>
</main></body></html>`;
const regParsed = parsePricingHtml("https://cloud.example.com/pricing", vercelStyleHtml);
assert.ok(regParsed.tierCount >= 2, `Expected >=2 tiers overriding 1-tier JSON-LD, got ${regParsed.tierCount}`);
const paidTier = regParsed.tiers.find((t) => t.priceMonthly === 20);
assert.ok(paidTier, "Expected paid tier with priceMonthly=20");
assert.ok(paidTier.priceText.includes("20") && !paidTier.priceText.startsWith("$0"), `priceText mismatch: ${paidTier.priceText}`);
console.log("TEST 5 PASS: Regression guard verified priceText aligns with priceMonthly & 1-tier JSON-LD fallback");
console.log("ALL 5/5 SAAS PRICING MONITOR UNIT TESTS PASS");
