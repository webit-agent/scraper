"use strict";

const { chromium } = require("playwright");
const fs   = require("fs");
const path = require("path");
const KEYWORDS = require("./keywords");

// ═══════════════════════════════════════════════════════════════════════════════
// OUTPUT — always the same two files, no timestamps, no clutter
// ═══════════════════════════════════════════════════════════════════════════════
const OUTPUT_DIR     = path.join(__dirname, "results");
const RESULTS_FILE   = path.join(OUTPUT_DIR, "results.json");   // ← raw scrape output

// ═══════════════════════════════════════════════════════════════════════════════
// CONFIG
// ═══════════════════════════════════════════════════════════════════════════════
const CONFIG = {
  country:              "US",
  delayBetweenKeywords: 4000,
  headless:             true,
  userAgent:
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 " +
    "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  scroll: {
    maxScrolls:      20,
    pauseMs:         1800,
    networkSettleMs: 700,
    staleThreshold:  3,
  },
};

// ═══════════════════════════════════════════════════════════════════════════════
// ① URL BUILDER — exact match to what Facebook's own UI generates
// ═══════════════════════════════════════════════════════════════════════════════
function buildFbUrl(keyword, opts = {}) {
  const {
    country    = CONFIG.country,
    adType     = "all",
    mediaType  = "all",
    searchType = "keyword_exact_phrase",
    sortMode   = "total_impressions",
    sortDir    = "desc",
  } = opts;

  const base = new URLSearchParams({
    active_status:       "active",
    ad_type:             adType,
    country,
    is_targeted_country: "false",
    media_type:          mediaType,
    q:                   keyword,
    search_type:         searchType,
  });

  // Bracket-notation params — appended raw to avoid double-encoding
  const sort = `sort_data[mode]=${encodeURIComponent(sortMode)}&sort_data[direction]=${encodeURIComponent(sortDir)}`;
  return `https://www.facebook.com/ads/library/?${base.toString()}&${sort}`;
}

// ═══════════════════════════════════════════════════════════════════════════════
// ② DOMAIN FILTER — 200+ blocked domains + positive e-commerce scoring
// ═══════════════════════════════════════════════════════════════════════════════
// ── 2a. Hard-blocked exact domains ──────────────────────────────────────────
const BLOCKED = new Set([
  // Meta / social
  "facebook.com","fb.com","fb.me","m.facebook.com","l.facebook.com",
  "instagram.com","l.instagram.com","threads.net",
  "whatsapp.com","messenger.com",
  // Google
  "google.com","google.co.uk","google.ca","google.com.au","google.de",
  "googleapis.com","googletagmanager.com","googlesyndication.com",
  "gstatic.com","doubleclick.net","ggpht.com","googleadservices.com",
  // Apple
  "apple.com","apps.apple.com","icloud.com",
  // Microsoft
  "microsoft.com","live.com","outlook.com","bing.com",
  // Social
  "twitter.com","x.com","t.co",
  "linkedin.com","lnkd.in",
  "pinterest.com","pin.it",
  "tiktok.com","vm.tiktok.com",
  "snapchat.com","reddit.com","redd.it",
  "tumblr.com","quora.com",
  "youtube.com","youtu.be",
  "twitch.tv","discord.com","discord.gg",
  "telegram.org","t.me",
  // Marketplace roots (we want the seller's own store)
  "amazon.com","amazon.co.uk","amazon.ca","amazon.de","amazon.fr",
  "ebay.com","etsy.com",
  "aliexpress.com","alibaba.com","1688.com",
  "walmart.com","target.com","bestbuy.com",
  "wayfair.com","overstock.com","wish.com","shein.com","temu.com",
  // Payments
  "paypal.com","stripe.com","checkout.stripe.com",
  "square.com","squareup.com",
  "klarna.com","afterpay.com","affirm.com","sezzle.com","zip.co",
  // Analytics
  "googleanalytics.com","hotjar.com","mixpanel.com",
  "segment.com","amplitude.com","heap.io",
  "optimizely.com","vwo.com","fullstory.com","logrocket.com",
  // CDN / infra
  "cloudflare.com","fastly.com","akamai.com",
  "jquery.com","jsdelivr.net","unpkg.com",
  // Ad networks & DSPs
  "adroll.com","criteo.com","outbrain.com","taboola.com",
  "moatads.com","adnxs.com","rubiconproject.com",
  "sharethrough.com","triplelift.com","indexexchange.com",
  "openx.com","pubmatic.com","spotxchange.com",
  // Affiliate / tracking known domains
  "metastatus.com",          // FB ad monitoring tool, not a store
  "amzlink.to",              // Amazon affiliate link shortener
  "markable.ai",             // Amazon affiliate AI
  "theroundweb.com",         // content/ad network
  "lgnrd22.com",             // ad tracker
  "uikc.net",                // QVC affiliate tracker
  "woto.ink",                // link shortener
  "viglink.com",             // affiliate network
  "skimlinks.com",           // affiliate network
  "shareasale.com",          // affiliate network
  "cj.com","commission-junction.com",
  "rakuten.com","linksynergy.com",
  "impact.com","impactradius.com",
  "pepperjam.com","ascend.io",
  "awin.com","awin1.com",
  "tradedoubler.com",
  "partnerize.com",
  "trackonomics.net",
  "refersion.com",
  "rewardstyle.com","ltk.com","liketoknow.it",
  "shopstyle.com",
  // Link shorteners
  "bit.ly","bitly.com","ow.ly","tinyurl.com","goo.gl",
  "buff.ly","rebrand.ly","short.io","bl.ink","cutt.ly",
  "tiny.cc","is.gd","su.pr","snip.ly","mcaf.ee",
  // News / content
  "medium.com","substack.com","wordpress.com","blogger.com",
  "forbes.com","businessinsider.com","huffpost.com","buzzfeed.com",
  "nytimes.com","cnn.com","bbc.com","theguardian.com",
  // CRM / email / support
  "zendesk.com","intercom.com","hubspot.com",
  "mailchimp.com","klaviyo.com","omnisend.com",
  // App attribution / mobile
  "play.google.com","appsflyer.com","branch.io","adjust.com",
  "kochava.com","singular.net",
  // Legal / privacy
  "privacypolicies.com","termsfeed.com","iubenda.com",
  // Review aggregators
  "trustpilot.com","yelp.com","g2.com","capterra.com",
  // Other non-stores
  "linktr.ee","bio.link","beacons.ai","stan.store",
  "typeform.com","surveymonkey.com","jotform.com",
  "calendly.com","acuityscheduling.com",
]);

// ── 2b. Regex patterns — blocks entire URL structures regardless of domain ────
// Catches trackers, affiliate redirectors, and ad-monitoring tools
const BLOCKED_URL_PATTERNS = [
  /[?&](utm_|ref=|affiliate|aff_id|aff=|partner=|click_id|clickid)/i,
  /\/ads?\/redirect/i,
  /\/aff(?:iliate)?\//i,
  /\/referral\//i,
  /\/track(?:ing)?\//i,
  /\/click(?:\.php|\.aspx)?[/?]/i,
  /\/go\.php/i,
  /\/out\.php/i,
  /amzn\.to\/|amazon\..*\/dp\//i,   // Amazon product pages
  /amzn\.markable/i,
  /\/l\.php\?u=/i,                    // Facebook redirect (should already be decoded)
];

// ── 2c. Suspicious subdomain prefixes ────────────────────────────────────────
// e.g. rmn.lgnrd22.com, related.theroundweb.com, track.somedomain.com
const BLOCKED_SUBDOMAIN_PREFIXES = [
  "rmn.","track.","tracking.","click.","aff.","affiliate.",
  "redirect.","go.","out.","link.","links.","redir.",
  "related.","recommend.","ads.","ad.","promo.",
];

// ── 2d. TLDs that are almost never real product stores ────────────────────────
const JUNK_TLDS = new Set([".xyz",".tk",".cf",".ga",".gq",".ml",".click",".download",".loan",".gdn"]);

/**
 * Sanitizes and cleans up extracted URLs.
 * - Handles nested/concatenated URLs (e.g., http://site.com/https://site.com/...)
 * - Decodes FB redirect wrappers.
 * - Trims and normalizes.
 */
function sanitizeUrl(raw) {
  if (!raw || typeof raw !== "string") return "";
  let url = raw.trim();

  // 1. Decode Facebook/Instagram redirect wrappers
  try {
    const p = new URL(url);
    if (p.hostname === "l.facebook.com" || p.hostname === "l.instagram.com" || p.pathname === "/l.php") {
      const u = p.searchParams.get("u");
      if (u) url = decodeURIComponent(u);
    }
  } catch { /* ignore */ }

  // 2. Handle concatenated URLs (e.g. "http://site.com/https://site.com/products/...")
  // This often happens in malformed ad data or tracking wrappers.
  // We look for the LAST occurrence of http/https and take everything from there.
  const lastHttp  = url.lastIndexOf("https://");
  const lastHttps = url.lastIndexOf("http://");
  const lastIndex = Math.max(lastHttp, lastHttps);
  if (lastIndex > 0) {
    url = url.substring(lastIndex);
  }

  // 3. Remove trailing slashes and common tracking garbage if purely decorative
  url = url.replace(/\/+$/, "");

  return url;
}

function scoreLink(rawUrl) {
  const sanitized = sanitizeUrl(rawUrl);
  if (!sanitized) return null;

  let parsed;
  try { parsed = new URL(sanitized); } catch { return null; }

  const host    = parsed.hostname.toLowerCase().replace(/^www\./, "");
  const fullUrl = sanitized.toLowerCase();

  // ── Hard blocks ────────────────────────────────────────────────────────────
  if (BLOCKED.has(host)) return null;
  for (const b of BLOCKED) { if (host.endsWith("." + b)) return null; }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host === "localhost") return null;

  // ── TLD block ──────────────────────────────────────────────────────────────
  const tld = host.match(/\.[a-z]+$/)?.[0];
  if (tld && JUNK_TLDS.has(tld)) return null;

  // ── URL pattern block ──────────────────────────────────────────────────────
  if (BLOCKED_URL_PATTERNS.some(re => re.test(fullUrl))) return null;

  // ── Suspicious subdomain block ─────────────────────────────────────────────
  if (BLOCKED_SUBDOMAIN_PREFIXES.some(pfx => host.startsWith(pfx))) return null;

  // ── Numeric / random-looking subdomains (e.g. rmn.lgnrd22.com) ────────────
  // A host segment with 6+ random alphanumeric chars and digits mixed is likely a tracker
  const parts = host.split(".");
  for (const part of parts.slice(0, -2)) { // skip registered domain + TLD
    if (/[0-9]/.test(part) && /[a-z]/i.test(part) && part.length >= 6) return null;
  }

  // ── Score: starts at 1 (it's a real external domain) ──────────────────────
  let score = 1;

  // E-commerce platform hosting (strongest signals)
  if (/myshopify\.com$/.test(host))   score += 6;
  if (/bigcommerce\.com$/.test(host)) score += 5;
  if (/gumroad\.com$/.test(host))     score += 4;
  if (/squarespace\.com$/.test(host)) score += 3;
  if (/wixsite\.com$/.test(host))     score += 3;
  if (/cratejoy\.com$/.test(host))    score += 4;
  if (/teachable\.com$/.test(host))   score += 2;
  if (/thinkific\.com$/.test(host))   score += 2;

  // URL path signals (store page types)
  if (/\/products\//.test(fullUrl))   score += 4;
  if (/\/collections\//.test(fullUrl))score += 4;
  if (/\/shop\//.test(fullUrl))       score += 3;
  if (/\/store\//.test(fullUrl))      score += 3;
  if (/\/checkout/.test(fullUrl))     score += 3;
  if (/\/cart/.test(fullUrl))         score += 2;
  if (/\/buy\//.test(fullUrl))        score += 3;
  if (/\/order/.test(fullUrl))        score += 2;
  if (/\/item\//.test(fullUrl))       score += 2;

  return { domain: host, score };
}

// ═══════════════════════════════════════════════════════════════════════════════
// ③ SMART SCROLL — stops when ad count stops growing (not a fixed iteration)
// ═══════════════════════════════════════════════════════════════════════════════
async function countAdCards(page) {
  return page.evaluate(() => {
    for (const sel of [
      '[data-testid="ad_library_preview_card"]',
      '[aria-label*="Ad"]',
      'div[role="article"]',
      '._7jyg._7jyh',
    ]) {
      const n = document.querySelectorAll(sel).length;
      if (n > 0) return n;
    }
    return 0;
  });
}

async function dismissOverlays(page) {
  for (const sel of [
    '[data-testid="cookie-policy-manage-dialog-accept-button"]',
    'button[title="Allow all cookies"]',
    '[aria-label="Close"]',
    '[aria-label="Dismiss"]',
    'a[href="/r.php"]',
  ]) {
    try {
      const el = await page.$(sel);
      if (el && await el.isVisible()) { await el.click(); await page.waitForTimeout(500); }
    } catch { /* skip */ }
  }
}

async function smartScroll(page) {
  const { maxScrolls, pauseMs, networkSettleMs, staleThreshold } = CONFIG.scroll;
  let last = 0, stale = 0;

  for (let i = 0; i < maxScrolls; i++) {
    await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" }));
    await page.waitForTimeout(pauseMs);
    try { await page.waitForLoadState("networkidle", { timeout: networkSettleMs + 2000 }); } catch { /* ok */ }
    await page.waitForTimeout(networkSettleMs);

    const count = await countAdCards(page);
    if (count > last) {
      process.stdout.write(`     ↕  scroll ${i + 1}: ${count} ads\n`);
      last = count; stale = 0;
    } else {
      stale++;
      process.stdout.write(`     ↕  scroll ${i + 1}: no new ads (${stale}/${staleThreshold})\n`);
      if (stale >= staleThreshold) { process.stdout.write(`     ✋ Content fully loaded\n`); break; }
    }
  }
  return last;
}

async function extractLinks(page) {
  const hrefs = await page.evaluate(() =>
    [
      ...Array.from(document.querySelectorAll("a[href]")).map(a => a.href),
      ...["data-href","data-lynx-uri","data-url"].flatMap(attr =>
        Array.from(document.querySelectorAll(`[${attr}]`))
          .map(el => el.getAttribute(attr))
          .filter(Boolean)
      ),
    ].filter(h => h.startsWith("http"))
  );

  const seen = new Set();
  const out  = [];

  for (const raw of hrefs) {
    const scored = scoreLink(raw);
    if (!scored) continue;

    const real = sanitizeUrl(raw);
    if (seen.has(real)) continue;
    seen.add(real);

    out.push({ url: real, ...scored });
  }

  return out.sort((a, b) => b.score - a.score);
}

// ═══════════════════════════════════════════════════════════════════════════════
// PER-KEYWORD
// ═══════════════════════════════════════════════════════════════════════════════
async function scrapeKeyword(page, keyword, category) {
  const url = buildFbUrl(keyword);
  console.log(`\n  🔍 "${keyword}"`);

  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.waitForTimeout(2500);
    await dismissOverlays(page);
    await page.waitForTimeout(500);
    const totalAds = await smartScroll(page);
    const links    = await extractLinks(page);
    console.log(`     ✅ ${links.length} store links  (${totalAds} ads in DOM)`);
    return links.map(l => ({ category, keyword, domain: l.domain, score: l.score, url: l.url }));
  } catch (err) {
    console.warn(`  ⚠️  "${keyword}": ${err.message}`);
    return [];
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// MAIN
// ═══════════════════════════════════════════════════════════════════════════════
async function main() {
  const args        = process.argv.slice(2);
  const categoryArg = args.find(a => a.startsWith("--category="))?.split("=")[1];
  const keywordArg  = args.find(a => a.startsWith("--keyword="))?.split("=")[1];
  const countryArg  = args.find(a => a.startsWith("--country="))?.split("=")[1];
  if (countryArg) CONFIG.country = countryArg.toUpperCase();

  let keywordsMap = {};
  if (keywordArg) {
    keywordsMap["custom"] = [keywordArg];
  } else if (categoryArg) {
    if (!KEYWORDS[categoryArg]) {
      console.error(`Unknown category "${categoryArg}". Available: ${Object.keys(KEYWORDS).join(", ")}`);
      process.exit(1);
    }
    keywordsMap[categoryArg] = KEYWORDS[categoryArg];
  } else {
    keywordsMap = { ...KEYWORDS };
  }

  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  // Load any existing results so appending across runs works
  let allResults = [];
  if (fs.existsSync(RESULTS_FILE)) {
    try { allResults = JSON.parse(fs.readFileSync(RESULTS_FILE, "utf8")); }
    catch { allResults = []; }
  }

  const browser = await chromium.launch({
    headless: CONFIG.headless,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-blink-features=AutomationControlled"],
  });

  const context = await browser.newContext({
    userAgent:  CONFIG.userAgent,
    viewport:   { width: 1440, height: 900 },
    locale:     "en-US",
    timezoneId: "America/New_York",
  });

  await context.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => undefined });
    Object.defineProperty(navigator, "plugins", { get: () => [1, 2, 3, 4, 5] });
  });

  const page = await context.newPage();

  try {
    for (const [category, keywords] of Object.entries(keywordsMap)) {
      console.log(`\n${"═".repeat(60)}`);
      console.log(`📂  ${category.toUpperCase()}  (${keywords.length} keywords)`);
      console.log(`${"═".repeat(60)}`);

      for (const keyword of keywords) {
        const fresh = await scrapeKeyword(page, keyword, category);

        // Remove any previous entries for this keyword (avoid duplicates on re-run)
        allResults = allResults.filter(r => !(r.category === category && r.keyword === keyword));
        allResults.push(...fresh);

        // ── Write the ONE output file after every keyword ──────────────────
        fs.writeFileSync(RESULTS_FILE, JSON.stringify(allResults, null, 2));

        await page.waitForTimeout(CONFIG.delayBetweenKeywords);
      }
    }
  } finally {
    await browser.close();
  }

  const uniqueDomains = new Set(allResults.map(r => r.domain)).size;
  console.log(`\n${"═".repeat(60)}`);
  console.log(`✅  Done`);
  console.log(`   Total links   : ${allResults.length}`);
  console.log(`   Unique domains: ${uniqueDomains}`);
  console.log(`   Output file   : ${RESULTS_FILE}`);
  console.log(`\n   Run  node analyze.js  to get the analysis file.`);
  console.log(`${"═".repeat(60)}\n`);
}

main().catch(err => { console.error("Fatal:", err); process.exit(1); });
