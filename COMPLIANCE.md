# Compliance & Ethical Scraping Statement

`saas-pricing-change-monitor` is designed strictly for public B2B SaaS pricing transparency and competitive monitoring:

1. **Public Pages Only**: Accepts only public `http://` and `https://` marketing pages. Blocks `localhost`, loopback, and private network addresses. Never logs into accounts or bypasses authentication/paywalls.
2. **Respects `robots.txt`**: Enabled by default (`respectRobotsTxt: true`). Any path disallowed by the site's `robots.txt` is immediately skipped and never billed.
3. **Zero PII Collection**: Extracts only public product tier names, published pricing figures, billing cycles, and plan limits. Does not collect names, emails, phone numbers, or user profiles.
4. **Polite Rate Limiting**: Processes URLs sequentially with configurable inter-request delays (`requestDelayMs`, default `400ms`) and clean identifying User-Agent header.
