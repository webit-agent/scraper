"use strict";

/**
 * analyze.js
 * ──────────────────────────────────────────────────────────────────────────────
 * Reads:   results/results.json
 * Writes:  results/analysis.json
 *
 * With --verify flag: does a lightweight HTTP GET to each unique domain's
 * homepage and detects real store signals (Shopify, WooCommerce, "Add to Cart",
 * price patterns, Product schema, etc.) before ranking.
 *
 * Usage:
 *   node analyze.js            ← fast mode (URL-signal scoring only)
 *   node analyze.js --verify   ← verifies each domain via HTTP (slower but smarter)
 */

const fs    = require("fs");
const path  = require("path");
const https = require("https");
const http  = require("http");
const { URL } = require("url");

const RESULTS_FILE  = path.join(__dirname, "results", "results.json");
const ANALYSIS_FILE = path.join(__dirname, "results", "analysis.json");
const VERIFY_MODE   = process.argv.includes("--verify");
const VERIFY_CONCURRENCY = 8;
const VERIFY_TIMEOUT_MS  = 8000;

// ── BLOCKED list synced from scraper.js to filter legacy junk ────────────────
const BLOCKED = new Set([
  "facebook.com","fb.com","fb.me","m.facebook.com","l.facebook.com",
  "instagram.com","l.instagram.com","threads.net",
  "whatsapp.com","messenger.com","google.com","google.co.uk","google.ca",
  "google.com.au","google.de","googleapis.com","googletagmanager.com",
  "googlesyndication.com","gstatic.com","doubleclick.net","ggpht.com",
  "googleadservices.com","apple.com","apps.apple.com","icloud.com",
  "microsoft.com","live.com","outlook.com","bing.com","twitter.com",
  "x.com","t.co","linkedin.com","lnkd.in","pinterest.com","pin.it",
  "tiktok.com","vm.tiktok.com","snapchat.com","reddit.com","redd.it",
  "tumblr.com","quora.com","youtube.com","youtu.be","twitch.tv",
  "discord.com","discord.gg","telegram.org","t.me","amazon.com",
  "amazon.co.uk","amazon.ca","amazon.de","amazon.fr","ebay.com",
  "etsy.com","aliexpress.com","alibaba.com","1688.com","walmart.com",
  "target.com","bestbuy.com","wayfair.com","overstock.com","wish.com",
  "shein.com","temu.com","paypal.com","stripe.com","checkout.stripe.com",
  "square.com","squareup.com","klarna.com","afterpay.com","affirm.com",
  "sezzle.com","zip.co","googleanalytics.com","hotjar.com","mixpanel.com",
  "segment.com","amplitude.com","heap.io","optimizely.com","vwo.com",
  "fullstory.com","logrocket.com","cloudflare.com","fastly.com",
  "akamai.com","jquery.com","jsdelivr.net","unpkg.com","adroll.com",
  "criteo.com","outbrain.com","taboola.com","moatads.com","adnxs.com",
  "rubiconproject.com","sharethrough.com","triplelift.com","indexexchange.com",
  "openx.com","pubmatic.com","spotxchange.com","metastatus.com",
  "amzlink.to","markable.ai","theroundweb.com","lgnrd22.com","uikc.net",
  "woto.ink","viglink.com","skimlinks.com","shareasale.com","cj.com",
  "rakuten.com","linksynergy.com","impact.com","impactradius.com",
  "pepperjam.com","ascend.io","awin.com","awin1.com","tradedoubler.com",
  "partnerize.com","trackonomics.net","refersion.com","rewardstyle.com",
  "ltk.com","liketoknow.it","shopstyle.com","bit.ly","bitly.com","ow.ly",
  "tinyurl.com","goo.gl","buff.ly","rebrand.ly","short.io","bl.ink",
  "cutt.ly","tiny.cc","is.gd","su.pr","snip.ly","mcaf.ee","medium.com",
  "substack.com","wordpress.com","blogger.com","forbes.com",
  "businessinsider.com","huffpost.com","buzzfeed.com","nytimes.com",
  "cnn.com","bbc.com","theguardian.com","zendesk.com","intercom.com",
  "hubspot.com","mailchimp.com","klaviyo.com","omnisend.com",
  "play.google.com","appsflyer.com","branch.io","adjust.com",
  "kochava.com","singular.net","privacypolicies.com","termsfeed.com",
  "iubenda.com","trustpilot.com","yelp.com","g2.com","capterra.com",
  "linktr.ee","bio.link","beacons.ai","stan.store","typeform.com",
  "surveymonkey.com","jotform.com","calendly.com","acuityscheduling.com"
]);

// ═══════════════════════════════════════════════════════════════════════════════
// STORE VERIFICATION — visits the destination page and checks for real signals
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Fetch a URL with redirect following (max 4 hops), returns { html, headers, finalUrl }.
 * Uses only Node built-ins — no extra dependencies.
 */
function fetchPage(rawUrl, hops = 0) {
  return new Promise((resolve) => {
    if (hops > 4) return resolve({ html: "", headers: {}, finalUrl: rawUrl });

    let parsed;
    try { parsed = new URL(rawUrl); }
    catch { return resolve({ html: "", headers: {}, finalUrl: rawUrl }); }

    const lib     = parsed.protocol === "https:" ? https : http;
    const timeout = setTimeout(() => { req.destroy(); resolve({ html: "", headers: {}, finalUrl: rawUrl }); }, VERIFY_TIMEOUT_MS);

    const req = lib.get(
      rawUrl,
      {
        headers: {
          "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          "Accept": "text/html,application/xhtml+xml",
          "Accept-Language": "en-US,en;q=0.9",
        },
        timeout: VERIFY_TIMEOUT_MS,
      },
      (res) => {
        clearTimeout(timeout);
        const { statusCode, headers } = res;

        // Follow redirects (301, 302, 303, 307, 308)
        if ([301, 302, 303, 307, 308].includes(statusCode) && headers.location) {
          res.resume();
          const next = headers.location.startsWith("http")
            ? headers.location
            : `${parsed.origin}${headers.location}`;
          return resolve(fetchPage(next, hops + 1));
        }

        // Collect up to 200KB of HTML (enough for <head> signals)
        let html = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          html += chunk;
          if (html.length > 200_000) res.destroy();
        });
        res.on("end", () => resolve({ html, headers, finalUrl: rawUrl, statusCode }));
        res.on("error", () => resolve({ html, headers, finalUrl: rawUrl }));
      }
    );

    req.on("error", () => { clearTimeout(timeout); resolve({ html: "", headers: {}, finalUrl: rawUrl }); });
    req.on("timeout", () => { clearTimeout(timeout); req.destroy(); resolve({ html: "", headers: {}, finalUrl: rawUrl }); });
  });
}

/**
 * Inspect HTML + response headers for store platform signals.
 * Returns { verified: bool, platform: string|null, signals: string[], boostScore: number }
 */
function detectStoreSignals(html, headers, finalUrl) {
  const h   = html.toLowerCase();
  const hdrs = JSON.stringify(headers).toLowerCase();
  const signals = [];
  let boostScore = 0;
  let platform   = null;

  // ── Platform detection ────────────────────────────────────────────────────

  // Shopify
  if (
    h.includes("cdn.shopify.com") ||
    h.includes("shopify.com/s/files") ||
    hdrs.includes("x-shopify") ||
    h.includes("shopify_analytics") ||
    h.includes("shopify.theme")
  ) {
    platform = "Shopify"; boostScore += 10; signals.push("Shopify platform");
  }

  // WooCommerce
  if (
    h.includes("woocommerce") ||
    h.includes("/wp-content/plugins/woocommerce") ||
    h.includes("wc-cart") ||
    h.match(/class="[^"]*woocommerce/)
  ) {
    platform = "WooCommerce"; boostScore += 8; signals.push("WooCommerce platform");
  }

  // BigCommerce
  if (h.includes("bigcommerce") || h.includes("cdn11.bigcommerce.com")) {
    platform = "BigCommerce"; boostScore += 8; signals.push("BigCommerce platform");
  }

  // Magento
  if (h.includes("mage/") || h.includes("magento") || h.includes("magentocommerce")) {
    platform = "Magento"; boostScore += 7; signals.push("Magento platform");
  }

  // Squarespace
  if (h.includes("squarespace.com") || h.includes("squarespace-cdn.com")) {
    if (!platform) platform = "Squarespace"; boostScore += 5; signals.push("Squarespace platform");
  }

  // PrestaShop
  if (h.includes("prestashop") || h.includes("/modules/ps_")) {
    if (!platform) platform = "PrestaShop"; boostScore += 6; signals.push("PrestaShop platform");
  }

  // OpenCart
  if (h.includes("opencart") || h.includes("route=common/home")) {
    if (!platform) platform = "OpenCart"; boostScore += 5; signals.push("OpenCart platform");
  }

  // Gumroad
  if (h.includes("gumroad.com") || h.includes("gum.co")) {
    if (!platform) platform = "Gumroad"; boostScore += 5; signals.push("Gumroad platform");
  }

  // Wix eCommerce
  if ((h.includes("wix.com") || h.includes("wixstatic.com")) && h.includes("store")) {
    if (!platform) platform = "Wix eCommerce"; boostScore += 4; signals.push("Wix store");
  }

  // ── Product / cart page signals ───────────────────────────────────────────

  if (/add[\s-_]?to[\s-_]?cart/i.test(html))   { boostScore += 5; signals.push('"Add to Cart"'); }
  if (/add[\s-_]?to[\s-_]?bag/i.test(html))    { boostScore += 5; signals.push('"Add to Bag"'); }
  if (/buy[\s-_]?now/i.test(html))              { boostScore += 4; signals.push('"Buy Now"'); }
  if (/shop[\s-_]?now/i.test(html))             { boostScore += 3; signals.push('"Shop Now"'); }
  if (/check[\s-_]?out/i.test(html))            { boostScore += 3; signals.push('"Check Out"'); }

  // Price patterns: $9.99 / £29 / €14.50
  if (/[\$£€]\s*\d+(?:\.\d{1,2})?/.test(html)) { boostScore += 4; signals.push("Price found"); }

  // ── Structured data (Schema.org) ──────────────────────────────────────────

  if (/"@type"\s*:\s*"Product"/i.test(html))    { boostScore += 6; signals.push("Schema.org Product"); }
  if (/"@type"\s*:\s*"Store"/i.test(html))      { boostScore += 5; signals.push("Schema.org Store"); }
  if (/"@type"\s*:\s*"Offer"/i.test(html))      { boostScore += 4; signals.push("Schema.org Offer"); }

  // ── Open Graph signals ────────────────────────────────────────────────────

  if (/og:type[^>]*product/i.test(html))        { boostScore += 4; signals.push("og:type=product"); }

  // ── Negative signals — things that suggest it's NOT a store ──────────────

  const title = html.match(/<title[^>]*>(.*?)<\/title>/i)?.[1] || "";
  if (/404|not found|error|page not found/i.test(title)) {
    boostScore -= 10; signals.push("404 page");
  }
  if (h.includes("<article") && !h.includes("add-to-cart") && !h.includes("woocommerce")) {
    // Looks like a blog/news article without any store signals
    if (boostScore < 3) { boostScore -= 3; signals.push("Looks like blog"); }
  }

  const verified = boostScore >= 4;
  return { verified, platform, signals, boostScore };
}

/**
 * Verify a single domain. Returns verification metadata.
 */
async function verifyDomain(domain, sampleUrl) {
  // Prefer the sample URL (may be a specific product page with better signals),
  // but fall back to the homepage if the sample URL is deeply nested.
  const urlsToTry = [sampleUrl, `https://${domain}`];

  for (const url of urlsToTry) {
    try {
      const { html, headers, finalUrl, statusCode } = await fetchPage(url);
      if (!html) continue;
      const result = detectStoreSignals(html, headers, finalUrl);
      if (result.verified || url === urlsToTry[urlsToTry.length - 1]) {
        return { ...result, statusCode, checkedUrl: finalUrl };
      }
    } catch { /* try next */ }
  }
  return { verified: false, platform: null, signals: [], boostScore: 0 };
}

/**
 * Run verification across many domains in parallel (bounded concurrency).
 */
async function verifyAll(domains) {
  const results = new Map();
  const queue   = [...domains];
  let   done    = 0;
  const total   = queue.length;

  async function worker() {
    while (queue.length > 0) {
      const { domain, sampleUrl } = queue.shift();
      process.stdout.write(`\r   🔍 Verifying… ${++done}/${total}  (${domain.slice(0, 40)})                `);
      const v = await verifyDomain(domain, sampleUrl);
      results.set(domain, v);
    }
  }

  const workers = Array.from({ length: VERIFY_CONCURRENCY }, () => worker());
  await Promise.all(workers);
  process.stdout.write("\n");
  return results;
}

// ═══════════════════════════════════════════════════════════════════════════════
// MAIN
// ═══════════════════════════════════════════════════════════════════════════════

async function main() {
  if (!fs.existsSync(RESULTS_FILE)) {
    console.error(`❌  results/results.json not found.\n   Run  node scraper.js  first.`);
    process.exit(1);
  }

  const raw = JSON.parse(fs.readFileSync(RESULTS_FILE, "utf8"));
  console.log(`\n📂  Loaded ${raw.length} raw entries from results.json`);
  if (VERIFY_MODE) console.log(`🔬  Verification mode ON  (HTTP checks each unique domain)\n`);

  // ── Aggregate by domain ──────────────────────────────────────────────────────

  const domainMap = {};
  for (const entry of raw) {
    const { domain, url, keyword, category, score } = entry;
    if (!domain) continue;

    // Filter legacy junk domains from older scrapes
    if (BLOCKED.has(domain)) continue;
    let isSubBlocked = false;
    for (const b of BLOCKED) { if (domain.endsWith("." + b)) { isSubBlocked = true; break; } }
    if (isSubBlocked) continue;

    if (!domainMap[domain]) {
      domainMap[domain] = { domain, totalScore: 0, appearances: 0, urls: new Set(), keywords: new Set(), categories: new Set() };
    }
    const d = domainMap[domain];
    d.appearances++;
    d.totalScore += score || 1;
    d.urls.add(url);
    d.keywords.add(keyword);
    d.categories.add(category);
  }

  let ranked = Object.values(domainMap).map(d => ({
    rank:        0,
    domain:      d.domain,
    appearances: d.appearances,
    avgScore:    +(d.totalScore / d.appearances).toFixed(2),
    totalScore:  d.totalScore,
    uniqueUrls:  d.urls.size,
    categories:  [...d.categories].sort(),
    keywords:    [...d.keywords].sort(),
    sampleUrls:  [...d.urls].slice(0, 3),
    // Verification fields (populated below if --verify)
    verified:    null,
    platform:    null,
    storeSignals:[],
  }));

  // ── Optional verification ───────────────────────────────────────────────────

  if (VERIFY_MODE) {
    console.log(`\n🔬  Verifying ${ranked.length} unique domains...\n`);
    const toVerify = ranked.map(r => ({ domain: r.domain, sampleUrl: r.sampleUrls[0] }));
    const verifyMap = await verifyAll(toVerify);

    for (const r of ranked) {
      const v = verifyMap.get(r.domain);
      if (v) {
        r.verified     = v.verified;
        r.platform     = v.platform;
        r.storeSignals = v.signals;
        // Boost verified stores' total score so they rank higher
        if (v.verified) r.totalScore += v.boostScore;
      }
    }

    // In verify mode, push unverified domains to the bottom
    ranked.sort((a, b) => {
      const av = a.verified === true ? 1 : a.verified === false ? -1 : 0;
      const bv = b.verified === true ? 1 : b.verified === false ? -1 : 0;
      if (bv !== av) return bv - av;
      return b.appearances - a.appearances || b.avgScore - a.avgScore;
    });
  } else {
    ranked.sort((a, b) => b.appearances - a.appearances || b.avgScore - a.avgScore);
  }

  ranked.forEach((r, i) => r.rank = i + 1);

  // ── Summary ─────────────────────────────────────────────────────────────────

  const verifiedCount   = ranked.filter(r => r.verified === true).length;
  const unverifiedCount = ranked.filter(r => r.verified === false).length;
  const platformCounts  = {};
  for (const r of ranked) {
    if (r.platform) platformCounts[r.platform] = (platformCounts[r.platform] || 0) + 1;
  }

  const summary = {
    generatedAt:       new Date().toISOString(),
    verifyMode:        VERIFY_MODE,
    totalRawLinks:     raw.length,
    uniqueDomains:     ranked.length,
    verifiedStores:    VERIFY_MODE ? verifiedCount   : null,
    notStores:         VERIFY_MODE ? unverifiedCount : null,
    platformBreakdown: VERIFY_MODE ? platformCounts  : null,
    categoriesSeen:    [...new Set(raw.map(r => r.category))].sort(),
    keywordsSeen:      [...new Set(raw.map(r => r.keyword))].sort(),
  };

  // ── Write ONE file ───────────────────────────────────────────────────────────

  fs.writeFileSync(ANALYSIS_FILE, JSON.stringify({ summary, domains: ranked }, null, 2));

  // ── Console report ───────────────────────────────────────────────────────────

  console.log(`\n${"─".repeat(64)}`);
  console.log(`📊  Analysis`);
  console.log(`    Raw links      : ${summary.totalRawLinks}`);
  console.log(`    Unique domains : ${summary.uniqueDomains}`);
  if (VERIFY_MODE) {
    console.log(`    ✅ Confirmed stores : ${verifiedCount}`);
    console.log(`    ❌ Not stores       : ${unverifiedCount}`);
    if (Object.keys(platformCounts).length) {
      console.log(`    Platforms detected :`);
      Object.entries(platformCounts).sort((a,b) => b[1]-a[1])
        .forEach(([p, n]) => console.log(`        ${p.padEnd(20)} ${n}`));
    }
  }
  console.log(`    Categories     : ${summary.categoriesSeen.join(", ")}`);
  console.log(`${"─".repeat(64)}`);

  const top = ranked.slice(0, 25);
  const label = VERIFY_MODE ? "Top 25 Confirmed Stores" : "Top 25 Domains by Appearances";
  console.log(`\n🏆  ${label}:\n`);

  top.forEach(r => {
    const verifiedTag = r.verified === true  ? " ✅" :
                        r.verified === false ? " ❌" : "";
    const platformTag = r.platform ? ` [${r.platform}]` : "";
    const bar = "█".repeat(Math.min(r.appearances, 25));
    console.log(
      `  ${String(r.rank).padStart(2)}. ${r.domain.padEnd(36)} ${String(r.appearances).padStart(3)}x${verifiedTag}${platformTag}`
    );
    console.log(`      ${bar}`);
    if (r.storeSignals?.length) {
      console.log(`      signals: ${r.storeSignals.slice(0, 4).join(", ")}`);
    }
  });

  console.log(`\n${"─".repeat(64)}`);
  console.log(`✅  Saved → ${ANALYSIS_FILE}`);
  if (!VERIFY_MODE) {
    console.log(`\n   💡 Tip: run  node analyze.js --verify  to HTTP-check each`);
    console.log(`      domain and confirm it's a real store (slower but smarter).`);
  }
  console.log(`${"─".repeat(64)}\n`);
}

main().catch(err => { console.error("Fatal:", err); process.exit(1); });
