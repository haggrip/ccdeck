// What a link is and how it is known: the Todo list's items and the lanes'
// artifacts (status-lanes.mjs) are matched by these keys, so they live in one
// place both import.

/** An https URL, or nothing. */
export function safeUrl(v) {
  if (typeof v !== "string" || v.length > 2000) return null;
  try {
    const u = new URL(v.trim());
    return u.protocol === "https:" && u.hostname ? u.href : null;
  } catch { return null; }
}


/** What kind of page a URL is, for its chip: a PR, a Slack message, a ticket. */
export function linkKindOf(url) {
  try {
    const u = new URL(url);
    if (/(^|\.)github\.com$/.test(u.hostname) && /\/pull\/\d+/.test(u.pathname)) return "pr";
    if (/(^|\.)gitlab\./.test(u.hostname) && /\/merge_requests\/\d+/.test(u.pathname)) return "pr";
    if (/(^|\.)slack\.com$/.test(u.hostname)) return "slack";
    if (/atlassian\.net$|jira/.test(u.hostname) || /\/browse\/[A-Z][A-Z0-9]+-\d+/.test(u.pathname)) return "ticket";
    if (/(^|\.)linear\.app$/.test(u.hostname)) return "ticket";
  } catch { /* not a URL */ }
  return "url";
}

/** A URL as a key: no fragment, no trailing slash, no query noise. */
export function urlKey(url) {
  try {
    const u = new URL(url);
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) if (/^utm_|^ref$|^notification_referrer_id$/.test(k)) u.searchParams.delete(k);
    return u.href.replace(/\/$/, "");
  } catch { return url; }
}
