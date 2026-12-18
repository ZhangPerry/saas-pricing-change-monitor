/**
 * Lightweight robots.txt fetcher & SSRF/URL compliance guard.
 * Strictly allows only public http/https URLs and respects Disallow rules.
 */

const BLOCKED_HOSTS = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.0\.0\.0|\[::1\]|169\.254\.)/i;

export function validatePublicUrl(rawUrl) {
  let u;
  try {
    u = new URL(String(rawUrl || "").trim());
  } catch {
    return { ok: false, reason: "Invalid URL format" };
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    return { ok: false, reason: `Unsupported protocol: ${u.protocol}` };
  }
  if (BLOCKED_HOSTS.test(u.hostname)) {
    return { ok: false, reason: "Private or local network hosts are forbidden" };
  }
  return { ok: true, url: u };
}

export function parseRobotsTxt(robotsText, pathname) {
  const lines = String(robotsText || "").split(/\r?\n/);
  let applies = false;
  const disallows = [];
  const allows = [];

  for (const rawLine of lines) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();

    if (key === "user-agent") {
      applies = val === "*" || /saaspricingmonitor|apify/i.test(val);
    } else if (applies && key === "disallow" && val) {
      disallows.push(val);
    } else if (applies && key === "allow" && val) {
      allows.push(val);
    }
  }

  const matchLen = (rules) =>
    rules.reduce((best, rule) => {
      const clean = rule.replace(/\*.*$/, "");
      if (clean && pathname.startsWith(clean)) {
        return Math.max(best, clean.length);
      }
      return best;
    }, 0);

  const disLen = matchLen(disallows);
  const allowLen = matchLen(allows);
  return disLen === 0 || allowLen >= disLen;
}

export async function isAllowedByRobots(urlObj, userAgent) {
  const robotsUrl = `${urlObj.origin}/robots.txt`;
  try {
    const res = await fetch(robotsUrl, {
      headers: { "user-agent": userAgent },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return { allowed: true, status: res.status };
    const txt = await res.text();
    const allowed = parseRobotsTxt(txt, urlObj.pathname || "/");
    return { allowed, status: res.status };
  } catch {
    return { allowed: true, status: "unreachable" };
  }
}
