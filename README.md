# SaaS Pricing & Tier Change Monitor (Structured JSON + Diff Alerts)

Monitor public SaaS `/pricing` pages on a schedule, extract structured pricing tiers (plan names, monthly/annual prices, free tiers, highlighted limits, CTAs), detect price or plan changes against a previous snapshot, and optionally fire instant webhook alerts to **n8n**, **Slack**, or **Discord**.

Built for competitive intelligence teams, product marketers, RevOps engineers, and autonomous AI agent pipelines.

## Key Features
- **Structured Pricing Extraction**: Outputs clean, consistent JSON tiers (`name`, `priceMonthly`, `priceText`, `isFreeTier`, `isCustomPricing`, `ctaText`, `highlightedLimits`, `snapshotHash`) ready for spreadsheets, n8n workflows, or LLM agents.
- **Built-in Price & Tier Diff Engine**: Pass your previous run snapshot via `previousSnapshots` to automatically detect `price_increase`, `price_decrease`, `tier_added`, and `tier_removed` events with percentage deltas.
- **Optional Webhook Alerts**: Push structured change payloads directly to Slack, Discord, or n8n only when pricing actually changes.
- **Pay-Per-Event Fairness**: Failed fetches, HTTP errors, or `robots.txt`-disallowed pages are **never charged**.
- **Strict Compliance**: Fetches public, unauthenticated marketing `/pricing` pages only. Zero login bypass, zero personal data (PII), respects `robots.txt` and polite request delays. Runs comfortably inside `256–512 MB` memory.

## Pay-Per-Event Pricing
| Event | Price (USD) | When Charged |
| :--- | :--- | :--- |
| `actor-start` | `$0.005` | Once per run initialization |
| `pricing-page-parsed` | `$0.020` | Per public pricing page successfully parsed with structured tiers (errors/blocks = `$0`) |
| `diff-alert-generated` | `$0.010` | Per domain when baseline snapshot comparison is enabled |

## Example Input
```json
{
  "urls": [
    "https://vercel.com/pricing",
    "https://supabase.com/pricing",
    "https://linear.app/pricing"
  ],
  "respectRobotsTxt": true,
  "requestDelayMs": 400
}
```

## Example Output Item
```json
{
  "domain": "vercel.com",
  "url": "https://vercel.com/pricing",
  "status": "ok",
  "currency": "USD",
  "billingCycles": ["monthly", "annual", "usage"],
  "tierCount": 3,
  "hasFreeTier": true,
  "minPaidMonthlyUsd": 20,
  "maxPaidMonthlyUsd": 20,
  "snapshotHash": "a9f2c8d1e4b37012",
  "changesCount": 0,
  "tiers": [
    { "name": "Hobby", "priceMonthly": 0, "priceText": "$0", "isFreeTier": true },
    { "name": "Pro", "priceMonthly": 20, "priceText": "$20", "isFreeTier": false },
    { "name": "Enterprise", "priceMonthly": null, "priceText": "Custom", "isCustomPricing": true }
  ]
}
```

## Need Custom n8n Competitor Monitoring or AI Automation?
- **Custom n8n, Python & AI Agent Workflows / 24h Vibe-Coding Rescue** — Book a fixed-scope sprint by **PerryZ Studio**: https://www.fiverr.com/perryzhang6006
- **Turnkey SaaS Launch & Automation Kits**: https://payhip.com/Huanxijiuhao
- **Open-Source Dev Tools (SheetGuard Studio & SlopGuard)**: https://github.com/ZhangPerry

## License
MIT
