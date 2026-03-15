# Facebook Ad Library — Winning Products Store Scraper

Scrapes **store/shop links** from active Facebook Ads for configurable winning-product keywords across multiple niches (baby, dog, household, fitness, beauty and more).

Results are always written to **exactly 2 files** — no clutter, no timestamps, no per-keyword files.

---

## Project Structure

```
scraper/
├── scraper.js      ← Main scraper (Playwright + Chromium)
├── analyze.js      ← Dedup & ranking post-processor
├── keywords.js     ← Keyword lists grouped by category
├── results/
│   ├── results.json    ← Written by scraper.js  (raw links)
│   └── analysis.json   ← Written by analyze.js  (ranked stores)
└── README.md
```

---

## Requirements

- Node.js ≥ 18
- Dependencies: `npm install`
- Chromium (auto-downloaded): `npx playwright install chromium`

---

## Usage

### Step 1 — Scrape

Run one of the following commands. Results are saved to `results/results.json` and are **appended/updated** on each run (re-running a category replaces only that category's entries — no duplicates).

```bash
# All categories (50 keywords)
npm run scrape

# Single category
npm run scrape:baby
npm run scrape:dog
npm run scrape:household
npm run scrape:fitness
npm run scrape:beauty

# One-off custom keyword
node scraper.js --keyword="wireless baby monitor"

# Different country (default: US) GB CA AU DE FR IT ES
node scraper.js --category=baby --country=GB
node scraper.js --category=dog --country=GB
node scraper.js --category=household --country=GB
node scraper.js --category=fitness --country=GB
node scraper.js --category=beauty --country=GB
```

### Step 2 — Analyze

```bash

npm run analyze
# or
node analyze.js

# Filter by score
node analyze.js --verify
```

Reads `results/results.json` and writes `results/analysis.json` — always a fresh, ranked report.

---

## Output Files

| File | Description |
|------|-------------|
| `results/results.json` | Every store link found — `category`, `keyword`, `domain`, `score`, `url` |
| `results/analysis.json` | **`summary`**: totals, top-20 table · **`domains`**: all unique domains ranked by appearances, with avg confidence score, sample URLs, and which keywords triggered each domain |

---

## How It Works

### ① URL Builder
Generates the exact Facebook Ad Library URL that the browser itself uses — including proper bracket-notation sort params (`sort_data[mode]`, `sort_data[direction]`) and `keyword_exact_phrase` search type, sorted by **total impressions descending** (highest-impact ads first).

### ② Smart Scroll
Instead of a fixed number of scrolls, the scraper scrolls to the true page bottom and counts how many ad cards are in the DOM after each scroll. It stops automatically when no new cards appear for **3 consecutive scrolls** (`staleThreshold`). After each scroll it waits for Facebook's lazy GraphQL requests to settle before counting.

### ③ Domain Filter + Scorer
Every link is:
1. **Decoded** — Facebook wraps outbound links as `l.facebook.com/l.php?u=<encoded>`. These are automatically unwrapped to get the real destination URL.
2. **Filtered** — Checked against a blocklist of 200+ domains (Meta, Google, Apple, ad networks, payment processors, link shorteners, analytics platforms, etc.).
3. **Scored** — Remaining links receive a confidence score based on positive e-commerce signals: `/products/` path (+3), `/collections/` (+3), `myshopify.com` domain (+5), BigCommerce (+3), Gumroad (+3), `/shop` path (+2), and more. Links are sorted best-first in the output.

---

## Adding Keywords

Edit `keywords.js` — add new categories or keywords as needed:

```js
const KEYWORDS = {
  baby: ["baby monitor", "baby carrier", ...],
  dog:  ["dog harness", "dog bed", ...],
  // Add a new category:
  camping: ["camping gear", "portable stove", ...],
};
```

---

## npm Scripts

| Script | Command |
|--------|---------|
| `npm run scrape` | Scrape all categories |
| `npm run scrape:baby` | Scrape baby category only |
| `npm run scrape:dog` | Scrape dog category only |
| `npm run scrape:household` | Scrape household category only |
| `npm run scrape:fitness` | Scrape fitness category only |
| `npm run scrape:beauty` | Scrape beauty category only |
| `npm run analyze` | Analyze & rank results |
