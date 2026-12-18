import crypto from "node:crypto";
import * as cheerio from "cheerio";

const KNOWN_TIER_NAMES = [
  "Free",
  "Hobby",
  "Starter",
  "Basic",
  "Personal",
  "Individual",
  "Core",
  "Solo",
  "Developer",
  "Standard",
  "Plus",
  "Pro",
  "Growth",
  "Team",
  "Teams",
  "Business",
  "Scale",
  "Organization",
  "Professional",
  "Premium",
  "Enterprise",
  "Custom",
  "Pay as you go",
  "Usage",
  "Startup"
];

const TIER_NAME_RX = new RegExp(`^(${KNOWN_TIER_NAMES.join("|")})(?:\\s+(?:Plan|Tier))?$`, "i");
const CURRENCY_MAP = { "$": "USD", "€": "EUR", "£": "GBP", "¥": "JPY" };

function cleanText(s) {
  return String(s || "").replace(/\s+/g, " ").trim();
}

function parsePriceAmount(str) {
  const m = String(str || "").match(/([$€£¥])\s*(\d{1,5}(?:,\d{3})*(?:\.\d{1,2})?)/);
  if (!m) return null;
  const currency = CURRENCY_MAP[m[1]] || "USD";
  const amount = Number(m[2].replace(/,/g, ""));
  if (!Number.isFinite(amount)) return null;
  return { currency, amount, raw: m[0] };
}

function extractJsonLdTiers($) {
  const tiers = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const parsed = JSON.parse($(el).text() || "{}");
      const nodes = Array.isArray(parsed) ? parsed : parsed["@graph"] ? parsed["@graph"] : [parsed];
      for (const n of nodes) {
        const offers = n?.offers ? (Array.isArray(n.offers) ? n.offers : [n.offers]) : [];
        for (const o of offers) {
          if (!o || (o.price === undefined && !o.name)) continue;
          const amount = o.price !== undefined ? Number(o.price) : null;
          tiers.push({
            name: cleanText(o.name || n.name || "Plan"),
            priceMonthly: Number.isFinite(amount) ? amount : null,
            priceText: o.price !== undefined ? `${o.priceCurrency || "USD"} ${o.price}` : "Custom",
            isFreeTier: amount === 0 || /\bfree\b/i.test(o.name || ""),
            isCustomPricing: !Number.isFinite(amount),
            ctaText: null,
            highlightedLimits: o.description ? [cleanText(o.description).slice(0, 120)] : [],
            source: "json-ld"
          });
        }
      }
    } catch {}
  });
  return tiers;
}

function extractDomTiers($) {
  const tiers = [];
  const seen = new Set();

  // Remove script/style/nav/footer noise so we focus on pricing cards & plan sections
  $("script, style, noscript, svg").remove();

  // Strategy A: Find headings matching known SaaS tier names and inspect their nearest card container
  $("h1, h2, h3, h4, [class*='tier'] strong, [class*='plan'] strong, [data-testid*='plan'] h2, [data-testid*='plan'] h3").each((_, el) => {
    const title = cleanText($(el).text());
    if (!title || title.length > 36) return;
    if (!TIER_NAME_RX.test(title)) return;

    const normKey = title.toLowerCase().replace(/\s+(plan|tier)$/i, "");
    if (seen.has(normKey)) return;

    // Walk up 1..4 ancestors to find the card containing price or feature bullets
    let card = $(el).parent();
    for (let depth = 0; depth < 4; depth++) {
      const txt = cleanText(card.text());
      if (txt.length >= 25 && txt.length <= 2200 && (/[$€£¥]\s*\d|free|custom|contact sales|per month|\/mo/i.test(txt))) {
        break;
      }
      if (card.parent().length) card = card.parent();
    }

    const cardText = cleanText(card.text());
    if (cardText.length > 3500) return;

    const priceMatch = parsePriceAmount(cardText);
    const isFree = /\b(free|hobby)\b/i.test(title) || (priceMatch && priceMatch.amount === 0) || /\$\s*0\b/.test(cardText);
    const isCustom = !priceMatch && /\b(custom|contact sales|talk to sales|get a quote|enterprise)\b/i.test(cardText);

    const ctaEl = card.find("a, button").filter((__, b) => {
      const bt = cleanText($(b).text());
      return bt.length >= 3 && bt.length <= 40 && /start|get|try|contact|buy|sign|upgrade|deploy|talk|book/i.test(bt);
    }).first();
    const ctaText = ctaEl.length ? cleanText(ctaEl.text()) : null;

    const limits = [];
    card.find("li").each((__, li) => {
      const lt = cleanText($(li).text());
      if (lt.length >= 4 && lt.length <= 120 && limits.length < 6) {
        limits.push(lt);
      }
    });

    seen.add(normKey);
    tiers.push({
      name: title.replace(/\s+(Plan|Tier)$/i, ""),
      priceMonthly: isFree ? 0 : priceMatch ? priceMatch.amount : null,
      priceText: isFree ? "$0" : priceMatch ? priceMatch.raw : isCustom ? "Custom" : "Contact / Usage",
      isFreeTier: Boolean(isFree),
      isCustomPricing: Boolean(isCustom),
      ctaText,
      highlightedLimits: limits,
      source: "dom-card"
    });
  });

  // Strategy B (fallback/supplement when fewer than 2 tiers or no paid tier detected, e.g. Vercel / Render / PostHog / Stripe / Fly)
  const hasPaidTier = tiers.some((t) => typeof t.priceMonthly === "number" && t.priceMonthly > 0);
  if (tiers.length < 2 || !hasPaidTier) {
    const bodyText = cleanText($("main").text() || $("body").text());
    const priceTokens = [...bodyText.matchAll(/([$€£¥]\s*\d{1,4}(?:,\d{3})*(?:\.\d{1,4})?(?:\s*\/\s*(?:mo|month|user|seat|gb|hr|hour|1k|1m|request|event))?)/gi)]
      .map((m) => cleanText(m[1]))
      .slice(0, 12);
    const uniquePrices = Array.from(new Set(priceTokens));
    const parsedTokens = uniquePrices
      .map((tok) => ({ tok, parsed: parsePriceAmount(tok) }))
      .filter((x) => x.parsed);
    const firstPaid = parsedTokens.find((x) => x.parsed.amount > 0);

    if (tiers.length === 0 && (/free tier|free plan|\$0\b/i.test(bodyText) || parsedTokens.some((x) => x.parsed.amount === 0))) {
      tiers.push({
        name: "Free / Starter",
        priceMonthly: 0,
        priceText: "$0",
        isFreeTier: true,
        isCustomPricing: false,
        ctaText: null,
        highlightedLimits: uniquePrices.slice(0, 4),
        source: "usage-fallback"
      });
    }
    if (!hasPaidTier && firstPaid) {
      tiers.push({
        name: "Paid / Usage-Based",
        priceMonthly: firstPaid.parsed.amount,
        priceText: firstPaid.tok,
        isFreeTier: false,
        isCustomPricing: false,
        ctaText: null,
        highlightedLimits: uniquePrices.filter((t) => t !== "$0" && !/^\$0\b/.test(t)).slice(0, 6),
        source: "usage-fallback"
      });
    } else if (!hasPaidTier && tiers.length < 2 && /\b(usage[- ]based|pay[- ]as[- ]you[- ]go|custom pricing|contact sales|enterprise)\b/i.test(bodyText)) {
      tiers.push({
        name: "Paid / Enterprise",
        priceMonthly: null,
        priceText: "Usage / Custom",
        isFreeTier: false,
        isCustomPricing: true,
        ctaText: null,
        highlightedLimits: uniquePrices.slice(0, 4),
        source: "usage-fallback"
      });
    }
  }

  return tiers;
}

export function parsePricingHtml(url, html) {
  const u = new URL(url);
  const $ = cheerio.load(String(html || ""));
  const pageTitle = cleanText($("title").text());
  const fullText = cleanText($("body").text());

  const jsonLdTiers = extractJsonLdTiers($);
  const domTiers = extractDomTiers($);
  // Prefer richer dom-card/fallback extraction whenever JSON-LD has fewer than 2 tiers or fewer tiers than DOM;
  // merge a JSON-LD Free tier if DOM/fallback only detected a Paid/Enterprise stub (e.g. JS-heavy pages like render.com).
  let tiers = (jsonLdTiers.length >= 2 && jsonLdTiers.length > domTiers.length) ? jsonLdTiers : (domTiers.length > 0 ? domTiers : jsonLdTiers);
  if (tiers === domTiers && !tiers.some((t) => t.isFreeTier) && jsonLdTiers.some((t) => t.isFreeTier)) {
    const ldFree = jsonLdTiers.find((t) => t.isFreeTier);
    tiers = [{ ...ldFree, name: "Free", priceText: "$0" }, ...tiers];
  }

  const billingCycles = [];
  if (/\b(monthly|per month|\/mo)\b/i.test(fullText)) billingCycles.push("monthly");
  if (/\b(annual|annually|yearly|per year|billed yearly|save \d+%)\b/i.test(fullText)) billingCycles.push("annual");
  if (/\b(usage[- ]based|pay[- ]as[- ]you[- ]go|per (?:gb|request|1k|1m|event|minute|token))\b/i.test(fullText)) billingCycles.push("usage");

  const paidAmounts = tiers
    .map((t) => t.priceMonthly)
    .filter((v) => typeof v === "number" && v > 0);

  const detectedCurrency = (() => {
    const first = parsePriceAmount(fullText);
    return first ? first.currency : "USD";
  })();

  const canonicalPricing = tiers.map((t) => `${t.name.toLowerCase()}:${t.priceMonthly ?? t.priceText}`).sort().join("|");
  const snapshotHash = crypto.createHash("sha256").update(canonicalPricing).digest("hex").slice(0, 16);

  return {
    domain: u.hostname.replace(/^www\./, ""),
    url: u.href,
    status: tiers.length > 0 ? "ok" : "no_tiers_detected",
    pageTitle,
    capturedAtUtc: new Date().toISOString(),
    currency: detectedCurrency,
    billingCycles,
    tierCount: tiers.length,
    hasFreeTier: tiers.some((t) => t.isFreeTier),
    minPaidMonthlyUsd: paidAmounts.length ? Math.min(...paidAmounts) : null,
    maxPaidMonthlyUsd: paidAmounts.length ? Math.max(...paidAmounts) : null,
    snapshotHash,
    tiers,
  };
}

export function computePricingDiff(prevItem, currItem) {
  if (!prevItem || !Array.isArray(prevItem.tiers)) return [];
  const changes = [];
  const prevMap = new Map(prevItem.tiers.map((t) => [t.name.toLowerCase(), t]));
  const currMap = new Map(currItem.tiers.map((t) => [t.name.toLowerCase(), t]));

  for (const [key, curr] of currMap.entries()) {
    const prev = prevMap.get(key);
    if (!prev) {
      changes.push({
        type: "tier_added",
        tier: curr.name,
        before: null,
        after: curr.priceText,
        deltaPercent: null,
      });
    } else if (typeof prev.priceMonthly === "number" && typeof curr.priceMonthly === "number" && prev.priceMonthly !== curr.priceMonthly) {
      const deltaPercent = prev.priceMonthly > 0
        ? Number((((curr.priceMonthly - prev.priceMonthly) / prev.priceMonthly) * 100).toFixed(1))
        : null;
      changes.push({
        type: curr.priceMonthly > prev.priceMonthly ? "price_increase" : "price_decrease",
        tier: curr.name,
        before: prev.priceMonthly,
        after: curr.priceMonthly,
        deltaPercent,
      });
    }
  }

  for (const [key, prev] of prevMap.entries()) {
    if (!currMap.has(key)) {
      changes.push({
        type: "tier_removed",
        tier: prev.name,
        before: prev.priceText,
        after: null,
        deltaPercent: null,
      });
    }
  }

  return changes;
}
