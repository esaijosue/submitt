#!/usr/bin/env node
/**
 * YAMP Elite Competitor, Multi-Store VoC & Product Dominance Collector (v3.0)
 * 100% isolated inside .agents/skills/competitor-voc-product-dominance/ (zero coupling to YAMP src).
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import dns from "node:dns";
import { fileURLToPath } from "node:url";
import {
  extractLocUrls,
  extractHomepageHrefOrder,
  readYampCatalog,
  auditYampProductCapabilities,
  analyzeCompetitorCatalog,
  loadIntelDb,
  mergeIntoIntelDb,
  buildDominanceReportMarkdown,
  buildBacklogMarkdown,
} from "./lib/analyzers.mjs";

dns.setDefaultResultOrder("ipv4first");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(SKILL_ROOT, "../../..");
const TARGETS_PATH = path.join(SKILL_ROOT, "targets.json");
const SNAPSHOTS_DIR = path.join(SKILL_ROOT, "snapshots");
const REPORTS_DIR = path.join(SKILL_ROOT, "reports");
const KNOWLEDGE_DIR = path.join(SKILL_ROOT, "knowledge");
const INTEL_DB_PATH = path.join(KNOWLEDGE_DIR, "intel-db.json");

const USER_AGENT =
  "Mozilla/5.0 (compatible; YAMP-DominanceRadar/3.0; +https://yamp.la)";
const REQUEST_TIMEOUT_MS = 12000;

function parseArgs(argv) {
  const args = { quick: false, targets: null, noSnapshot: false };
  for (const raw of argv) {
    if (raw === "--quick") args.quick = true;
    else if (raw === "--no-snapshot") args.noSnapshot = true;
    else if (raw.startsWith("--targets=")) {
      args.targets = raw
        .slice("--targets=".length)
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
    }
  }
  return args;
}

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

async function fetchWithTiming(url, extraHeaders = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const start = Date.now();
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/json,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9,es;q=0.8,pt;q=0.7",
        ...extraHeaders,
      },
    });
    const text = await res.text();
    return {
      ok: res.ok,
      status: res.status,
      finalUrl: res.url,
      ttfbMs: Date.now() - start,
      text,
      headers: Object.fromEntries(res.headers.entries()),
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      finalUrl: url,
      ttfbMs: Date.now() - start,
      text: "",
      headers: {},
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

function stripTags(html) {
  return html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, " ")
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractFirst(regex, text) {
  const match = text.match(regex);
  return match && match[1] ? stripTags(match[1]).slice(0, 260) : null;
}

function extractContextualPricingSignals(plainText) {
  const signals = new Set();
  const patterns = [
    /(?:\$|€|US\$)\s?\d+(?:[.,]\d{1,2})?(?:\s*\/\s*(?:mo|month|mes|año|year|yr))?/gi,
    /(?:up to|hasta|max(?:imum)?|limit(?:ed)? to|only|free:?)\s+\d+\s?(?:MB|GB|tasks?|files?|pages?|documents?|archivos?|páginas?|créditos?|credits?)/gi,
    /\b\d+\s?(?:MB|GB|tasks?|files?|pages?|documents?)\s*(?:per day|\/day|daily|per hour|limit|max)/gi,
    /\b(?:7-?day free trial|free trial|credit card required|billed annually|facturado anualmente|cobro anual|cancel anytime|upgrade to (?:pro|remove)|adds? a watermark|con marca de agua|no signup required|no registration|100% free)\b/gi,
  ];
  for (const re of patterns) {
    const matches = plainText.match(re) || [];
    for (const m of matches.slice(0, 10)) signals.add(m.trim());
  }
  return Array.from(signals).slice(0, 24);
}

function detectTechHints(html, headers) {
  const hints = [];
  const server = headers["server"] || "";
  if (server) hints.push(`server:${server}`);
  if (headers["cf-ray"] || /cloudflare/i.test(server)) hints.push("cdn:cloudflare");
  if (/cloudfront/i.test(headers["via"] || "") || headers["x-amz-cf-id"]) hints.push("cdn:cloudfront");
  if (/__NEXT_DATA__|\/_next\/static/i.test(html)) hints.push("framework:nextjs");
  if (/turnstile|challenges\.cloudflare/i.test(html)) hints.push("gate:cloudflare-turnstile");
  if (/recaptcha/i.test(html)) hints.push("gate:recaptcha");
  if (/stripe\.com/i.test(html)) hints.push("billing:stripe");
  if (/paddle/i.test(html)) hints.push("billing:paddle");
  if (/wasm/i.test(html)) hints.push("runtime:wasm-ref");
  return Array.from(new Set(hints));
}

function hashNormalized(text) {
  const normalized = text.replace(/\d{4}-\d{2}-\d{2}/g, "").replace(/\s+/g, " ").trim();
  return crypto.createHash("sha256").update(normalized).digest("hex").slice(0, 16);
}

async function probeCompetitorPage(pageKey, url) {
  const res = await fetchWithTiming(url);
  if (!res.ok) {
    return {
      pageKey,
      url,
      status: res.status,
      ttfbMs: res.ttfbMs,
      blockedOrError: res.error || `HTTP_${res.status}`,
      techHints: detectTechHints(res.text || "", res.headers),
    };
  }
  const html = res.text;
  const plain = stripTags(html);
  const captureHrefs = pageKey === "home_en" || pageKey === "home_es" || pageKey === "online_tools";
  return {
    pageKey,
    url,
    finalUrl: res.finalUrl,
    status: res.status,
    ttfbMs: res.ttfbMs,
    title: extractFirst(/<title[^>]*>([\s\S]*?)<\/title>/i, html),
    metaDescription:
      extractFirst(/<meta[^>]+name=["']description["'][^>]+content=["']([\s\S]*?)["'][^>]*>/i, html) ||
      extractFirst(/<meta[^>]+content=["']([\s\S]*?)["'][^>]+name=["']description["'][^>]*>/i, html),
    h1: extractFirst(/<h1[^>]*>([\s\S]*?)<\/h1>/i, html),
    wordCount: plain ? plain.split(" ").length : 0,
    contentHash: hashNormalized(plain),
    pricingAndLimitSignals: extractContextualPricingSignals(plain),
    homepageHrefs: captureHrefs ? extractHomepageHrefOrder(html, res.finalUrl || url) : undefined,
    techHints: detectTechHints(html, res.headers),
  };
}

async function probeSitemapRecursive(sitemapUrl, maxChildSitemaps = 20) {
  if (!sitemapUrl) return { status: "skipped", urlCount: 0, allUrls: [], childSitemaps: [] };
  const res = await fetchWithTiming(sitemapUrl);
  if (!res.ok) {
    return { status: `HTTP_${res.status}`, error: res.error || null, urlCount: 0, allUrls: [], childSitemaps: [] };
  }
  const locs = extractLocUrls(res.text);
  const isIndex = /<sitemapindex/i.test(res.text);
  if (!isIndex) {
    return {
      status: res.status,
      type: "urlset",
      urlCount: locs.length,
      allUrls: locs.slice(0, 4000),
      childSitemaps: [],
    };
  }

  const prioritizedChildren = locs
    .slice()
    .sort((a, b) => {
      const score = (u) => (/tool|es|en|pt|blog|post|page|main/i.test(u) ? 0 : 1);
      return score(a) - score(b);
    })
    .slice(0, maxChildSitemaps);

  const childResults = [];
  for (let i = 0; i < prioritizedChildren.length; i += 6) {
    const chunk = prioritizedChildren.slice(i, i + 6);
    const batch = await Promise.all(
      chunk.map(async (childUrl) => {
        const cr = await fetchWithTiming(childUrl);
        if (!cr.ok) return { url: childUrl, status: cr.status, urls: [] };
        return { url: childUrl, status: cr.status, urls: extractLocUrls(cr.text) };
      })
    );
    childResults.push(...batch);
  }

  const combined = new Set();
  for (const cr of childResults) {
    for (const u of cr.urls) combined.add(u);
  }
  const allUrls = Array.from(combined).slice(0, 7000);
  return {
    status: res.status,
    type: "sitemapindex",
    indexEntries: locs.length,
    childSitemaps: childResults.map((c) => ({ url: c.url, status: c.status, count: c.urls.length })),
    urlCount: allUrls.length,
    allUrls,
  };
}

async function probeAppStoreReviews(appTargets, countries) {
  const results = [];
  for (const app of appTargets) {
    const reviews = [];
    const errors = [];
    for (const country of countries) {
      const url = `https://itunes.apple.com/${country}/rss/customerreviews/id=${app.appStoreId}/sortBy=mostRecent/json`;
      const res = await fetchWithTiming(url, { Accept: "application/json" });
      if (!res.ok) {
        errors.push(`${country}:HTTP_${res.status}`);
        continue;
      }
      try {
        const json = JSON.parse(res.text);
        const entries = json?.feed?.entry || [];
        for (const e of entries) {
          if (!e?.["im:rating"]?.label || !e?.content?.label) continue;
          reviews.push({
            id: e.id?.label || `${country}-${reviews.length}`,
            store: "appstore",
            country,
            rating: Number(e["im:rating"].label),
            version: e["im:version"]?.label || null,
            date: e.updated?.label || null,
            title: e.title?.label || "",
            body: e.content?.label || "",
          });
        }
      } catch {
        errors.push(`${country}:INVALID_JSON`);
      }
    }
    const lowRated = reviews.filter((r) => r.rating <= 3);
    results.push({
      slug: app.slug,
      name: app.name,
      store: "appstore",
      storeId: app.appStoreId,
      totalFetched: reviews.length,
      negativeOrCriticalCount: lowRated.length,
      errors,
      reviews,
    });
  }
  return results;
}

function extractPlayReviewsFromHtml(html, countryLabel) {
  const out = [];
  for (const m of html.matchAll(/AF_initDataCallback\(\{key:\s*'[^']+'[^}]*data:(\[[\s\S]*?\])\s*,\s*sideChannel/g)) {
    try {
      const data = JSON.parse(m[1]);
      if (
        Array.isArray(data?.[0]) &&
        Array.isArray(data[0][0]) &&
        typeof data[0][0][0] === "string" &&
        typeof data[0][0][2] === "number" &&
        typeof data[0][0][4] === "string"
      ) {
        for (const item of data[0]) {
          if (!Array.isArray(item) || typeof item[4] !== "string" || typeof item[2] !== "number") continue;
          const tsSec = Array.isArray(item[5]) && typeof item[5][0] === "number" ? item[5][0] : null;
          out.push({
            id: item[0],
            store: "googleplay",
            country: countryLabel,
            rating: item[2],
            date: tsSec ? new Date(tsSec * 1000).toISOString() : null,
            title: Array.isArray(item[1]) ? String(item[1][0] || "") : "",
            body: item[4],
          });
        }
      }
    } catch {
      // skip non-review callback blocks
    }
  }
  return out;
}

async function probeChromeWebStore(cwsTargets) {
  const out = [];
  for (const t of cwsTargets) {
    const res = await fetchWithTiming(t.chromeWebStoreUrl);
    if (!res.ok) {
      out.push({ slug: t.slug, name: t.name, url: t.chromeWebStoreUrl, error: `HTTP_${res.status}` });
      continue;
    }
    const m = res.text.match(/AF_initDataCallback\(\{key:\s*'ds:0'[^}]*data:(\[[\s\S]*?\])\s*,\s*sideChannel/);
    if (!m) {
      out.push({ slug: t.slug, name: t.name, url: t.chromeWebStoreUrl, error: "NO_DS0" });
      continue;
    }
    try {
      const data = JSON.parse(m[1]);
      const card = Array.isArray(data?.[0]) ? data[0] : [];
      out.push({
        slug: t.slug,
        name: t.name,
        url: t.chromeWebStoreUrl,
        title: card[2] || t.name,
        rating: typeof card[3] === "number" ? card[3] : null,
        reviewCount: typeof card[4] === "number" ? card[4] : null,
        users: typeof card[14] === "number" ? card[14] : null,
      });
    } catch {
      out.push({ slug: t.slug, name: t.name, url: t.chromeWebStoreUrl, error: "INVALID_DS0_JSON" });
    }
  }
  return out;
}

async function probeGooglePlayReviews(playTargets, locales) {
  const results = [];
  for (const app of playTargets) {
    const reviews = [];
    const errors = [];
    for (const loc of locales) {
      const url = `https://play.google.com/store/apps/details?id=${encodeURIComponent(app.playStoreId)}&hl=${loc.hl}&gl=${loc.gl}`;
      const res = await fetchWithTiming(url);
      if (!res.ok) {
        errors.push(`${loc.gl}:HTTP_${res.status}`);
        continue;
      }
      const parsed = extractPlayReviewsFromHtml(res.text, loc.gl.toLowerCase());
      reviews.push(...parsed);
    }
    const lowRated = reviews.filter((r) => r.rating <= 3);
    results.push({
      slug: app.slug,
      name: app.name,
      store: "googleplay",
      storeId: app.playStoreId,
      totalFetched: reviews.length,
      negativeOrCriticalCount: lowRated.length,
      errors,
      reviews,
    });
  }
  return results;
}

async function probeGitHubRepo(entry) {
  const headers = { Accept: "application/vnd.github+json" };
  const [repoRes, relRes] = await Promise.all([
    fetchWithTiming(`https://api.github.com/repos/${entry.repo}`, headers),
    fetchWithTiming(`https://api.github.com/repos/${entry.repo}/releases/latest`, headers),
  ]);
  if (!repoRes.ok) {
    return { repo: entry.repo, category: entry.category, status: repoRes.status, error: repoRes.error || `HTTP_${repoRes.status}` };
  }
  let repoJson = {};
  let relJson = null;
  try {
    repoJson = JSON.parse(repoRes.text);
  } catch {
    return { repo: entry.repo, category: entry.category, error: "INVALID_JSON" };
  }
  if (relRes.ok) {
    try {
      relJson = JSON.parse(relRes.text);
    } catch {
      relJson = null;
    }
  }
  return {
    repo: entry.repo,
    category: entry.category,
    stars: repoJson.stargazers_count ?? null,
    forks: repoJson.forks_count ?? null,
    openIssues: repoJson.open_issues_count ?? null,
    pushedAt: repoJson.pushed_at ?? null,
    latestRelease: relJson
      ? {
          tag: relJson.tag_name,
          name: relJson.name,
          publishedAt: relJson.published_at,
          url: relJson.html_url,
          notesExcerpt: (relJson.body || "").replace(/\s+/g, " ").trim().slice(0, 320),
        }
      : null,
  };
}

async function probeGitHubTopIssues(repos) {
  const headers = { Accept: "application/vnd.github+json" };
  const out = [];
  for (const repo of repos) {
    const url = `https://api.github.com/repos/${repo}/issues?state=open&sort=comments&direction=desc&per_page=8`;
    const res = await fetchWithTiming(url, headers);
    if (!res.ok) {
      out.push({ repo, error: res.error || `HTTP_${res.status}`, issues: [] });
      continue;
    }
    try {
      const arr = JSON.parse(res.text);
      const issues = (Array.isArray(arr) ? arr : [])
        .filter((i) => !i.pull_request)
        .slice(0, 6)
        .map((i) => ({
          number: i.number,
          title: i.title,
          comments: i.comments ?? 0,
          reactions: i.reactions?.total_count ?? 0,
          updatedAt: i.updated_at,
          url: i.html_url,
        }));
      out.push({ repo, issues });
    } catch {
      out.push({ repo, error: "INVALID_JSON", issues: [] });
    }
  }
  return out;
}

async function probeGitHubDiscovery(queries) {
  const headers = { Accept: "application/vnd.github+json" };
  const out = [];
  for (const q of queries) {
    const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=updated&per_page=6`;
    const res = await fetchWithTiming(url, headers);
    if (!res.ok) {
      out.push({ query: q, error: res.error || `HTTP_${res.status}`, items: [] });
      continue;
    }
    try {
      const json = JSON.parse(res.text);
      const items = (json.items || []).map((r) => ({
        fullName: r.full_name,
        stars: r.stargazers_count,
        description: (r.description || "").slice(0, 180),
        pushedAt: r.pushed_at,
        url: r.html_url,
      }));
      out.push({ query: q, items });
    } catch {
      out.push({ query: q, error: "INVALID_JSON", items: [] });
    }
  }
  return out;
}

async function probeNpmPackage(pkg) {
  const encoded = encodeURIComponent(pkg);
  const [metaRes, dlRes] = await Promise.all([
    fetchWithTiming(`https://registry.npmjs.org/${encoded}`),
    fetchWithTiming(`https://api.npmjs.org/downloads/point/last-week/${encoded}`),
  ]);
  if (!metaRes.ok) return { package: pkg, error: metaRes.error || `HTTP_${metaRes.status}` };
  try {
    const meta = JSON.parse(metaRes.text);
    const latest = meta["dist-tags"]?.latest || null;
    const latestTime = latest && meta.time ? meta.time[latest] : meta.time?.modified || null;
    let weeklyDownloads = null;
    if (dlRes.ok) weeklyDownloads = JSON.parse(dlRes.text)?.downloads ?? null;
    return { package: pkg, latest, publishedAt: latestTime, weeklyDownloads };
  } catch {
    return { package: pkg, error: "INVALID_JSON" };
  }
}

const HN_RELEVANCE_RE = /\b(pdf|ocr|docx|wasm|document|stirling|ilovepdf|smallpdf|pdfgear|bentopdf|mupdf|pdfium|libreoffice|sign)\b/i;

async function probeHackerNews(queries) {
  const results = [];
  for (const q of queries) {
    const url = `https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(q)}&tags=story&hitsPerPage=8`;
    const res = await fetchWithTiming(url);
    if (!res.ok) {
      results.push({ query: q, error: res.error || `HTTP_${res.status}`, hits: [] });
      continue;
    }
    try {
      const json = JSON.parse(res.text);
      const hits = (json.hits || [])
        .filter((h) => HN_RELEVANCE_RE.test(`${h.title || ""} ${h.url || ""}`))
        .slice(0, 5)
        .map((h) => ({
          id: h.objectID,
          title: h.title || "(story)",
          points: h.points ?? 0,
          comments: h.num_comments ?? 0,
          createdAt: h.created_at,
          url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
        }));
      results.push({ query: q, hits });
    } catch {
      results.push({ query: q, error: "INVALID_JSON", hits: [] });
    }
  }
  return results;
}

function loadPreviousSnapshot(currentDate) {
  if (!fs.existsSync(SNAPSHOTS_DIR)) return null;
  const files = fs
    .readdirSync(SNAPSHOTS_DIR)
    .filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f) && f !== `${currentDate}.json`)
    .sort();
  if (files.length === 0) return null;
  const prevFile = files[files.length - 1];
  try {
    return { file: prevFile, data: JSON.parse(fs.readFileSync(path.join(SNAPSHOTS_DIR, prevFile), "utf8")) };
  } catch {
    return null;
  }
}

function computeDiff(current, prev) {
  if (!prev) {
    return { hasBaseline: false, note: "Baseline v3 recorded; diffs start on next run.", pageChanges: [], sitemapChanges: [], repoChanges: [] };
  }
  const prevCompMap = new Map((prev.data.competitors || []).map((c) => [c.slug, c]));
  const pageChanges = [];
  const sitemapChanges = [];

  for (const comp of current.competitors || []) {
    const oldComp = prevCompMap.get(comp.slug);
    if (!oldComp) {
      pageChanges.push({ slug: comp.slug, event: "new_competitor_tracked" });
      continue;
    }
    const oldPages = new Map((oldComp.pages || []).map((p) => [p.pageKey, p]));
    for (const p of comp.pages || []) {
      const oldP = oldPages.get(p.pageKey);
      if (!oldP) continue;
      if (oldP.status !== p.status) {
        pageChanges.push({ slug: comp.slug, pageKey: p.pageKey, type: "status_changed", from: oldP.status, to: p.status });
      }
      if (oldP.contentHash && p.contentHash && oldP.contentHash !== p.contentHash) {
        pageChanges.push({
          slug: comp.slug,
          pageKey: p.pageKey,
          type: "content_changed",
          url: p.url,
          oldTitle: oldP.title,
          newTitle: p.title,
          newSignals: p.pricingAndLimitSignals,
        });
      }
    }
    const oldLocs = new Set(oldComp.sitemap?.allUrls || oldComp.sitemap?.locs || []);
    const currLocs = comp.sitemap?.allUrls || [];
    const newLocs = currLocs.filter((u) => !oldLocs.has(u));
    if (newLocs.length > 0 || (oldComp.sitemap?.urlCount || 0) !== (comp.sitemap?.urlCount || 0)) {
      sitemapChanges.push({
        slug: comp.slug,
        prevCount: oldComp.sitemap?.urlCount ?? 0,
        currCount: comp.sitemap?.urlCount ?? 0,
        newlyDetectedUrls: newLocs.slice(0, 30),
      });
    }
  }

  const prevRepos = new Map((prev.data.github || []).map((r) => [r.repo, r]));
  const repoChanges = [];
  for (const r of current.github || []) {
    const oldR = prevRepos.get(r.repo);
    if (!oldR || r.error || oldR.error) continue;
    const starDelta = typeof r.stars === "number" && typeof oldR.stars === "number" ? r.stars - oldR.stars : 0;
    const newRelease =
      r.latestRelease?.tag && oldR.latestRelease?.tag && r.latestRelease.tag !== oldR.latestRelease.tag
        ? r.latestRelease
        : null;
    if (starDelta !== 0 || newRelease) {
      repoChanges.push({ repo: r.repo, starDelta, currentStars: r.stars, newRelease });
    }
  }

  return { hasBaseline: true, comparedAgainst: prev.file, pageChanges, sitemapChanges, repoChanges };
}

function buildDailyRawMarkdown(snapshot, diff, dbStats, gapAnalysis) {
  const lines = [];
  lines.push(`# YAMP Market & VoC Dominance Radar — ${snapshot.date}`);
  lines.push(`Generated at: ${snapshot.generatedAt} | New VoC complaints indexed: ${dbStats.newComplaintsCount}`);
  lines.push("");

  lines.push("## 1. Competitor Footprint, Contextual Pricing & Sitemaps");
  for (const c of snapshot.competitors) {
    lines.push(`### ${c.name} (${c.tier}) — \`${c.domain}\``);
    lines.push(`- Sitemap: ${c.sitemap.status} (${c.sitemap.urlCount} URLs captured)`);
    for (const p of c.pages) {
      if (p.blockedOrError) {
        lines.push(`- \`${p.pageKey}\`: **${p.blockedOrError}** (${p.ttfbMs}ms)`);
      } else {
        const sigs = p.pricingAndLimitSignals?.slice(0, 8).join(" | ") || "none";
        lines.push(`- \`${p.pageKey}\`: HTTP ${p.status} (${p.ttfbMs}ms) — "${p.title || ""}" | Signals: ${sigs}`);
      }
    }
    lines.push("");
  }

  lines.push("## 2. Multi-Store Voice of Customer (Apple App Store + Google Play)");
  for (const app of snapshot.vocSources) {
    lines.push(`- **${app.name} (${app.store})**: ${app.totalFetched} reseñas leídas | **${app.negativeOrCriticalCount} críticas (1★–3★)**`);
    for (const rev of app.reviews.filter((r) => r.rating <= 3 && r.body.length >= 25).slice(0, 3)) {
      lines.push(`  - [${rev.country.toUpperCase()} | ${rev.rating}★ | ${String(rev.date).slice(0, 10)}] "${rev.title}" — ${rev.body.replace(/\s+/g, " ").slice(0, 190)}`);
    }
  }
  lines.push("");

  lines.push("## 3. Top Missing Tools on YAMP");
  for (const gap of gapAnalysis.missingFromYamp.slice(0, 10)) {
    lines.push(`- **[Score ${gap.opportunityScore}] ${gap.name}** — ${gap.competitors.map((x) => `${x.name} (${x.matchCount})`).join(", ")}`);
  }
  lines.push("");

  lines.push("## 4. GitHub Disruptors, npm & Filtered Hacker News");
  for (const r of snapshot.github) {
    if (!r.error) lines.push(`- \`${r.repo}\` (${r.category}): ★ ${r.stars} | latest: ${r.latestRelease?.tag || "n/a"}`);
  }
  for (const n of snapshot.npm) {
    if (!n.error) lines.push(`- npm \`${n.package}\`: v${n.latest} | ${n.weeklyDownloads ?? "n/a"} weekly downloads`);
  }
  for (const hq of snapshot.hackerNews) {
    for (const h of (hq.hits || []).slice(0, 2)) {
      lines.push(`- HN (\`${hq.query}\`): (${h.points} pts, ${h.comments} comments) ${h.title} — ${h.url}`);
    }
  }
  lines.push("");
  lines.push(`## 5. 24h Diffs: ${diff.hasBaseline ? `pageChanges=${diff.pageChanges.length}, sitemapChanges=${diff.sitemapChanges.length}, repoChanges=${diff.repoChanges.length}` : diff.note}`);

  return lines.join("\n");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const config = JSON.parse(fs.readFileSync(TARGETS_PATH, "utf8"));
  const date = todayIsoDate();

  let competitorsCfg = config.competitors || [];
  if (args.targets) {
    competitorsCfg = competitorsCfg.filter((c) => args.targets.includes(c.slug.toLowerCase()));
  }

  const competitors = [];
  for (const comp of competitorsCfg) {
    const entries = Object.entries(comp.pages || {});
    const selectedPages = args.quick ? entries.slice(0, 3) : entries;
    const pages = await Promise.all(selectedPages.map(([k, url]) => probeCompetitorPage(k, url)));
    const sitemap = args.quick
      ? { status: "skipped-quick", urlCount: 0, allUrls: [], childSitemaps: [] }
      : await probeSitemapRecursive(comp.sitemap, 20);
    competitors.push({
      slug: comp.slug,
      name: comp.name,
      tier: comp.tier,
      domain: comp.domain,
      sitemap,
      pages,
    });
  }

  const appStoreTargets = competitorsCfg
    .filter((c) => c.appStoreId)
    .map((c) => ({ slug: c.slug, name: c.name, appStoreId: c.appStoreId }));
  const playStoreTargets = competitorsCfg
    .filter((c) => c.playStoreId)
    .map((c) => ({ slug: c.slug, name: c.name, playStoreId: c.playStoreId }));
  const cwsTargets = competitorsCfg
    .filter((c) => c.chromeWebStoreUrl)
    .map((c) => ({ slug: c.slug, name: c.name, chromeWebStoreUrl: c.chromeWebStoreUrl }));

  const appCountries = args.quick ? ["mx", "us"] : config.app_store_countries || ["mx", "es", "br", "us"];
  const playLocales = args.quick
    ? [{ hl: "es", gl: "MX" }, { hl: "en", gl: "US" }]
    : config.play_store_locales || [{ hl: "es", gl: "MX" }, { hl: "es", gl: "ES" }, { hl: "pt", gl: "BR" }, { hl: "en", gl: "US" }];

  const githubList = args.quick ? (config.github_watch || []).slice(0, 4) : config.github_watch || [];
  const issueRepos = githubList.filter((g) => g.trackIssues).map((g) => g.repo);
  const discoveryQueries = args.quick ? (config.github_discovery_queries || []).slice(0, 1) : config.github_discovery_queries || [];
  const npmList = args.quick ? (config.npm_watch || []).slice(0, 3) : config.npm_watch || [];
  const hnQueries = args.quick ? (config.hn_queries || []).slice(0, 3) : config.hn_queries || [];

  const [appStoreReviews, googlePlayReviews, chromeWebStore, github, githubIssues, githubDiscovery, npm, hackerNews] = await Promise.all([
    probeAppStoreReviews(appStoreTargets, appCountries),
    probeGooglePlayReviews(playStoreTargets, playLocales),
    probeChromeWebStore(cwsTargets),
    Promise.all(githubList.map(probeGitHubRepo)),
    probeGitHubTopIssues(issueRepos),
    probeGitHubDiscovery(discoveryQueries),
    Promise.all(npmList.map(probeNpmPackage)),
    probeHackerNews(hnQueries),
  ]);

  const vocSources = [...appStoreReviews, ...googlePlayReviews];
  const yampCatalog = readYampCatalog(REPO_ROOT, config.non_tool_routes || []);
  const yampCapabilities = auditYampProductCapabilities(REPO_ROOT);
  const gapAnalysis = analyzeCompetitorCatalog(competitors, config.tool_taxonomy || [], yampCatalog);

  const snapshot = {
    date,
    generatedAt: new Date().toISOString(),
    mode: args.quick ? "quick" : "full",
    yampCatalog,
    yampCapabilities,
    competitors,
    chromeWebStore,
    webVocVerified: config.web_voc_verified || [],
    vocSources,
    github,
    githubIssues,
    githubDiscovery,
    npm,
    hackerNews,
    gapAnalysis,
    webSearchPlaybooks: config.search_web_playbooks || [],
  };

  const prev = loadPreviousSnapshot(date);
  const diff = computeDiff(snapshot, prev);
  const db = loadIntelDb(INTEL_DB_PATH);
  const dbStats = mergeIntoIntelDb(db, snapshot);
  const rawMd = buildDailyRawMarkdown(snapshot, diff, dbStats, gapAnalysis);
  const backlogMd = buildBacklogMarkdown(snapshot, db, gapAnalysis, diff);
  const dominanceMd = buildDominanceReportMarkdown(snapshot, db, gapAnalysis, diff, config);

  if (!args.noSnapshot) {
    fs.mkdirSync(SNAPSHOTS_DIR, { recursive: true });
    fs.mkdirSync(REPORTS_DIR, { recursive: true });
    fs.mkdirSync(KNOWLEDGE_DIR, { recursive: true });
    fs.writeFileSync(path.join(SNAPSHOTS_DIR, `${date}.json`), JSON.stringify(snapshot, null, 2), "utf8");
    fs.writeFileSync(path.join(SNAPSHOTS_DIR, "latest-summary.json"), JSON.stringify({ date, diff, gapAnalysis, dbStats }, null, 2), "utf8");
    fs.writeFileSync(INTEL_DB_PATH, JSON.stringify(db, null, 2), "utf8");
    fs.writeFileSync(path.join(REPORTS_DIR, `${date}-raw.md`), rawMd, "utf8");
    fs.writeFileSync(path.join(REPORTS_DIR, "PRODUCT-SEO-BACKLOG.md"), backlogMd, "utf8");
    fs.writeFileSync(path.join(REPORTS_DIR, "COMPETITOR-DOMINANCE-REPORT.md"), dominanceMd, "utf8");
  }

  process.stdout.write(
    JSON.stringify(
      {
        status: "ok",
        version: "4.0.0",
        date,
        competitorsChecked: competitors.length,
        chromeWebStoreChecked: chromeWebStore.length,
        webVocVerifiedCount: (config.web_voc_verified || []).length,
        appStoreFetched: appStoreReviews.reduce((a, x) => a + x.totalFetched, 0),
        googlePlayFetched: googlePlayReviews.reduce((a, x) => a + x.totalFetched, 0),
        totalStoredComplaints: Object.values(db.reviewsById || {}).filter((r) => r.rating <= 3).length,
        unclassifiedCount: db.painCounts?.unclassified_other || 0,
        missingToolsDetected: gapAnalysis.missingFromYamp.length,
        yampToolsCount: yampCatalog.toolCount,
        yampToolStartedInstrumented: yampCatalog.telemetry?.toolStartedCount || 0,
        reports: [
          path.join(REPORTS_DIR, "COMPETITOR-DOMINANCE-REPORT.md"),
          path.join(REPORTS_DIR, "PRODUCT-SEO-BACKLOG.md"),
          path.join(REPORTS_DIR, `${date}-raw.md`),
        ],
      },
      null,
      2
    ) + "\n"
  );
}

main().catch((err) => {
  console.error("Collector failed:", err);
  process.exit(1);
});
