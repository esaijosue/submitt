#!/usr/bin/env node
/**
 * YAMP Google Search Algorithm Oracle & Dual-Layer SEO Potentiator (v3.0)
 * 100% isolated inside .agents/skills/google-seo-algorithm-expert/ (read-only audit over YAMP).
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import dns from "node:dns";
import { fileURLToPath } from "node:url";

dns.setDefaultResultOrder("ipv4first");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(SKILL_ROOT, "../../..");
const SOURCES_PATH = path.join(SKILL_ROOT, "sources.json");
const SNAPSHOTS_DIR = path.join(SKILL_ROOT, "snapshots");
const REPORTS_DIR = path.join(SKILL_ROOT, "reports");
const KNOWLEDGE_DIR = path.join(SKILL_ROOT, "knowledge");
const DB_PATH = path.join(KNOWLEDGE_DIR, "google-db.json");

const NON_TOOL_ROUTES = new Set([
  "precios",
  "contacto",
  "business",
  "privacidad",
  "terminos",
  "seguridad",
  "reembolsos",
  "desuscribirse",
  "admin",
]);

const USER_AGENT =
  "Mozilla/5.0 (compatible; YAMP-GoogleAlgorithmExpert/3.0; +https://yamp.la)";

function parseArgs(argv) {
  const args = { all: false, liveLimit: 18, psi: false, skipLive: false, baseUrl: "https://yamp.la" };
  for (const raw of argv) {
    if (raw === "--all") args.all = true;
    else if (raw === "--psi") args.psi = true;
    else if (raw === "--skip-live") args.skipLive = true;
    else if (raw.startsWith("--base-url=")) {
      args.baseUrl = raw.slice("--base-url=".length).replace(/\/$/, "");
    } else if (raw.startsWith("--live-limit=")) {
      const n = Number(raw.slice("--live-limit=".length));
      if (Number.isFinite(n) && n > 0) args.liveLimit = n;
    }
  }
  return args;
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

async function fetchUrl(url, method = "GET", redirectMode = "follow", timeoutMs = 14000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const start = Date.now();
  try {
    const res = await fetch(url, {
      method,
      redirect: redirectMode,
      signal: controller.signal,
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/xml,application/json,application/rss+xml,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9,es;q=0.8",
      },
    });
    const text = method === "HEAD" || redirectMode === "manual" ? "" : await res.text();
    return {
      ok: res.ok,
      status: res.status,
      url: res.url,
      location: res.headers.get("location") || null,
      redirected: res.redirected,
      ttfbMs: Date.now() - start,
      headers: Object.fromEntries(res.headers.entries()),
      text,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      url,
      location: null,
      redirected: false,
      ttfbMs: Date.now() - start,
      headers: {},
      text: "",
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

function decodeXmlEntities(str) {
  return (str || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseXmlFeedItems(xml, maxItems = 15) {
  const items = [];
  const blockRe = /<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = blockRe.exec(xml || "")) !== null && items.length < maxItems) {
    const block = m[2];
    const title = decodeXmlEntities((block.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]);
    const pubDate = decodeXmlEntities(
      (block.match(/<(?:pubDate|published|updated)[^>]*>([\s\S]*?)<\/(?:pubDate|published|updated)>/i) || [])[1]
    );
    const linkMatch =
      block.match(/<link[^>]+href=["']([^"']+)["'][^>]*>/i) ||
      block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
    const link = linkMatch ? decodeXmlEntities(linkMatch[1]) : "";
    const summary = decodeXmlEntities(
      (block.match(/<(?:description|summary|content)[^>]*>([\s\S]*?)<\/(?:description|summary|content)>/i) || [])[1]
    ).slice(0, 260);
    if (title) items.push({ title, date: pubDate, link, summary });
  }
  return items;
}

function extractMainDocSections(html) {
  const articleMatch =
    html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i) ||
    html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  const target = articleMatch ? articleMatch[1] : html;

  const h2Matches = [...target.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)];
  const sections = [];

  for (let i = 0; i < h2Matches.length && sections.length < 30; i++) {
    const heading = decodeXmlEntities(h2Matches[i][1])
      .replace(/bookmark_border|link/gi, "")
      .trim();
    if (!heading || heading.length < 2) continue;
    const startIdx = (h2Matches[i].index || 0) + h2Matches[i][0].length;
    const endIdx = i + 1 < h2Matches.length ? h2Matches[i + 1].index : target.length;
    const rawSlice = target.slice(startIdx, endIdx);
    const cleanBody = rawSlice
      .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, " ")
      .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const secHash = crypto.createHash("sha256").update(cleanBody).digest("hex").slice(0, 12);
    sections.push({
      heading,
      wordCount: cleanBody ? cleanBody.split(" ").length : 0,
      hash: secHash,
      preview: cleanBody.slice(0, 180),
    });
  }

  const lastUpdatedMatch =
    html.match(/Last updated\s+(\d{4}-\d{2}-\d{2}|\w+\s+\d{1,2},\s+\d{4})/i) ||
    html.match(/<meta[^>]+name=["']date["'][^>]+content=["']([^"']+)["']/i);

  const plain = target
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, " ")
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const contentHash = crypto.createHash("sha256").update(plain).digest("hex").slice(0, 16);

  return {
    title: decodeXmlEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]),
    lastUpdated: lastUpdatedMatch ? lastUpdatedMatch[1] : null,
    wordCount: plain ? plain.split(" ").length : 0,
    headings: sections.map((s) => s.heading),
    sections,
    contentHash,
  };
}

function readSeoContentKeys(repoRoot) {
  const keys = new Set();
  for (const rel of ["src/lib/seo-content.ts", "src/lib/seo-content-extra.ts"]) {
    const p = path.join(repoRoot, rel);
    if (!fs.existsSync(p)) continue;
    const raw = fs.readFileSync(p, "utf8");
    for (const m of raw.matchAll(/^\s*'([a-z0-9-]+)':\s*\{/gm)) {
      keys.add(m[1]);
    }
  }
  return keys;
}

function analyzeProgrammaticLongTail(routeTools, posts) {
  const slugPool = [...routeTools.map((t) => `${t.key} ${t.es} ${t.en} ${t.pt}`), ...posts.map((p) => `${p.slug} ${p.title}`)].join(" ").toLowerCase();
  const opportunities = [
    { key: "compress-target-size", title: "Comprimir PDF a peso exacto (100KB / 200KB / 500KB / 1MB / 2MB)", re: /100kb|200kb|500kb|target-size/i, competition: "Media", impact: "Muy Alto" },
    { key: "ilovepdf-smallpdf-vs", title: "Landings comparativas directas (Alternativa a iLovePDF / Smallpdf / Adobe)", re: /alternativ[ae]s?-.*(ilovepdf|smallpdf|adobe)|vs-ilovepdf|vs-smallpdf/i, competition: "Baja-Media", impact: "Muy Alto" },
    { key: "ocr-searchable-pdf", title: "OCR PDF gratis (texto buscable en escaneados)", re: /\bocr\b|texto-buscable|scanned-pdf-to-text/i, competition: "Media", impact: "Muy Alto" },
    { key: "pdf-to-word-preserve-layout", title: "PDF a Word manteniendo tablas sin cajas flotantes", re: /manteniendo|preserve-layout|editable-word/i, competition: "Media", impact: "Alto" },
    { key: "repair-corrupt-pdf", title: "Reparar PDF dañado / archivo no abre", re: /reparar-pdf|repair-pdf/i, competition: "Baja", impact: "Alto" },
    { key: "pdfa-archival", title: "Convertir a PDF/A para trámites oficiales", re: /pdf-a-pdfa|pdf-to-pdfa|\bpdfa\b/i, competition: "Baja", impact: "Alto" },
    { key: "compare-pdf-versions", title: "Comparar dos contratos PDF (resaltar diferencias)", re: /comparar-pdf|compare-pdf/i, competition: "Baja", impact: "Alto" },
    { key: "chrome-extension-moat", title: "Extensión Chrome / Edge (tráfico directo + backlink Chrome Web Store)", re: /extension|chrome-web-store/i, competition: "N/A (Off-page)", impact: "Crítico (Autoridad + Navboost)" },
  ];

  return opportunities.map((o) => ({
    ...o,
    covered: o.re.test(slugPool),
  }));
}

function auditYampSourceReadOnly(repoRoot) {
  const routesPath = path.join(repoRoot, "src/lib/routes.ts");
  const sitemapPath = path.join(repoRoot, "src/app/sitemap.ts");
  const robotsPath = path.join(repoRoot, "src/app/robots.ts");
  const postsPath = path.join(repoRoot, "src/app/[lang]/blog/postsData.json");

  const routeTools = [];
  const crossLocaleTestCandidates = [];
  if (fs.existsSync(routesPath)) {
    const raw = fs.readFileSync(routesPath, "utf8");
    const entryRe = /'([^']+)':\s*\{\s*es:\s*'([^']+)',\s*en:\s*'([^']+)',\s*pt:\s*'([^']+)'\s*\}/g;
    let m;
    while ((m = entryRe.exec(raw)) !== null) {
      if (!NON_TOOL_ROUTES.has(m[1])) {
        routeTools.push({ key: m[1], es: m[2], en: m[3], pt: m[4] });
        if (m[3] && m[3] !== m[1]) {
          crossLocaleTestCandidates.push({ lang: "en", wrongSlug: m[1], expectedSlug: m[3] });
        }
        if (m[4] && m[4] !== m[1]) {
          crossLocaleTestCandidates.push({ lang: "pt", wrongSlug: m[1], expectedSlug: m[4] });
        }
      }
    }
  }

  const sitemapRaw = fs.existsSync(sitemapPath) ? fs.readFileSync(sitemapPath, "utf8") : "";
  const robotsRaw = fs.existsSync(robotsPath) ? fs.readFileSync(robotsPath, "utf8") : "";
  const posts = fs.existsSync(postsPath) ? JSON.parse(fs.readFileSync(postsPath, "utf8")) : [];
  const seoContentKeys = readSeoContentKeys(repoRoot);

  const blogDir = path.join(repoRoot, "src/app/[lang]/blog");
  const blogChunks = [fs.existsSync(postsPath) ? fs.readFileSync(postsPath, "utf8") : ""];
  if (fs.existsSync(blogDir)) {
    for (const entry of fs.readdirSync(blogDir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        const pageTsx = path.join(blogDir, entry.name, "page.tsx");
        if (fs.existsSync(pageTsx)) blogChunks.push(fs.readFileSync(pageTsx, "utf8"));
      }
    }
    const blogClient = path.join(blogDir, "BlogClient.tsx");
    if (fs.existsSync(blogClient)) blogChunks.push(fs.readFileSync(blogClient, "utf8"));
  }
  const allBlogRaw = blogChunks.join("\n");

  const missingFromSitemap = [];
  const missingAlternates = [];
  const missingWebAppJsonLd = [];
  const missingBreadcrumbSchema = [];
  const usingLoginWallOverlay = [];
  const toolSupportingBlogCount = {};

  for (const tool of routeTools) {
    const pageTsxPath = path.join(repoRoot, "src/app/[lang]", tool.key, "page.tsx");
    const pageRaw = fs.existsSync(pageTsxPath) ? fs.readFileSync(pageTsxPath, "utf8") : "";
    const isRedirectOnly = /redirect\s*\(/.test(pageRaw) && !pageRaw.includes("generateMetadata");

    if (!isRedirectOnly && !sitemapRaw.includes(`'/${tool.key}'`) && !sitemapRaw.includes(`"/${tool.key}"`)) {
      missingFromSitemap.push(tool.key);
    }

    if (pageRaw && !isRedirectOnly) {
      if (!pageRaw.includes("getToolAlternates") && !pageRaw.includes("alternates")) {
        missingAlternates.push(tool.key);
      }
      if (!pageRaw.includes("getToolJsonLd") && !pageRaw.includes("application/ld+json")) {
        missingWebAppJsonLd.push(tool.key);
      }
      const hasBreadcrumb =
        pageRaw.includes("ToolSeoBlock") || pageRaw.includes("getBreadcrumbJsonLd") || pageRaw.includes("BreadcrumbList");
      if (!hasBreadcrumb) {
        missingBreadcrumbSchema.push(tool.key);
      }
    }

    const folderPath = path.join(repoRoot, "src/app/[lang]", tool.key);
    if (fs.existsSync(folderPath)) {
      const files = fs.readdirSync(folderPath).filter((f) => f.endsWith(".tsx"));
      for (const f of files) {
        const content = fs.readFileSync(path.join(folderPath, f), "utf8");
        if (content.includes("<PremiumOverlay")) {
          usingLoginWallOverlay.push(tool.key);
          break;
        }
      }
    }

    if (!isRedirectOnly) {
      const slugRegex = new RegExp(
        `(?:\\/(?:es\\/|en\\/|pt\\/)?(?:${tool.key}|${tool.en}|${tool.pt})|getLocalizedPath\\(['"]\\/${tool.key}['"])`,
        "gi"
      );
      const matches = allBlogRaw.match(slugRegex);
      toolSupportingBlogCount[tool.key] = matches ? matches.length : 0;
    }
  }

  const toolsWithoutBlogLinks = Object.entries(toolSupportingBlogCount)
    .filter(([, count]) => count === 0)
    .map(([k]) => k);

  const longTailOpportunities = analyzeProgrammaticLongTail(routeTools, posts);

  return {
    toolCount: routeTools.length,
    blogCount: posts.length,
    robotsHasSitemap: robotsRaw.includes("sitemap.xml"),
    missingFromSitemap,
    missingAlternates,
    missingWebAppJsonLd,
    missingBreadcrumbSchemaCount: missingBreadcrumbSchema.length,
    missingBreadcrumbSchema,
    usingLoginWallOverlay,
    toolsWithoutBlogLinksCount: toolsWithoutBlogLinks.length,
    toolsWithoutBlogLinks,
    topBlogSupportedTools: Object.entries(toolSupportingBlogCount)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([tool, refs]) => ({ tool, blogRefs: refs })),
    crossLocaleTestCandidates: crossLocaleTestCandidates.slice(0, 8),
    longTailOpportunities,
  };
}

function extractAttr(tag, attrName) {
  const re = new RegExp(`${attrName}=["']([^"']+)["']`, "i");
  const m = tag.match(re);
  return m ? decodeXmlEntities(m[1]) : null;
}

function parseLiveHtmlSeo(html, pageUrl, status, ttfbMs, redirected, finalUrl, expectedBase) {
  const title = decodeXmlEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]);
  let metaDescription = null;
  for (const m of html.matchAll(/<meta\b[^>]*name=["']description["'][^>]*>/gi)) {
    metaDescription = extractAttr(m[0], "content");
    if (metaDescription) break;
  }

  let robotsMeta = null;
  for (const m of html.matchAll(/<meta\b[^>]*name=["']robots["'][^>]*>/gi)) {
    robotsMeta = extractAttr(m[0], "content");
    if (robotsMeta) break;
  }

  let canonical = null;
  for (const m of html.matchAll(/<link\b[^>]*rel=["']canonical["'][^>]*>/gi)) {
    canonical = extractAttr(m[0], "href");
    if (canonical) break;
  }

  const hreflangs = {};
  for (const m of html.matchAll(/<link\b[^>]*rel=["']alternate["'][^>]*>/gi)) {
    const hl = extractAttr(m[0], "hreflang");
    const href = extractAttr(m[0], "href");
    if (hl && href) hreflangs[hl.toLowerCase()] = href;
  }

  const jsonLdTypes = [];
  const jsonLdErrors = [];
  for (const m of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const list = Array.isArray(parsed) ? parsed : [parsed];
      for (const obj of list) {
        if (obj?.["@type"]) jsonLdTypes.push(String(obj["@type"]));
      }
    } catch (e) {
      jsonLdErrors.push(e instanceof Error ? e.message : "invalid_jsonld");
    }
  }

  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  const bodyHtml = bodyMatch ? bodyMatch[1] : html;

  const h1List = [...bodyHtml.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)]
    .map((x) => decodeXmlEntities(x[1]))
    .filter(Boolean);
  const h2List = [...bodyHtml.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)]
    .map((x) => decodeXmlEntities(x[1]))
    .filter(Boolean);

  const visibleText = bodyHtml
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, " ")
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, " ")
    .replace(/<noscript\b[^<]*(?:(?!<\/noscript>)<[^<]*)*<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const ssrWordCount = visibleText ? visibleText.split(" ").length : 0;

  const imgTags = [...bodyHtml.matchAll(/<img\b[^>]*>/gi)];
  const imgsWithoutDimensions = imgTags.filter(
    (m) => !/\bwidth=/i.test(m[0]) || !/\bheight=/i.test(m[0])
  ).length;

  const internalLinks = new Set();
  for (const m of bodyHtml.matchAll(/<a\b[^>]*href=["']([^"'#]+)["']/gi)) {
    const href = m[1].trim();
    if (href.startsWith("/") || href.startsWith("https://yamp.la")) internalLinks.add(href.split("?")[0]);
  }

  // Normalize canonical check when auditing localhost vs production
  const expectedProdUrl = pageUrl.replace(expectedBase, "https://yamp.la");
  // Clean-Canvas Utility Model (Enfoque A): tool URLs keep UI uncluttered below canvas; only editorial/blog/home pages require >=250 visible SSR words
  const isEditorialOrHome = /\/(?:es|en|pt)$|\/blog|\/precios/.test(expectedProdUrl);
  const issues = [];
  if (status !== 200) issues.push(`http_${status}`);
  if (redirected) issues.push(`redirected_to_${finalUrl}`);
  if (robotsMeta && /noindex/i.test(robotsMeta)) issues.push("meta_noindex");
  if (!title) issues.push("missing_title");
  else if (title.length < 25 || title.length > 68) issues.push(`title_len_${title.length}`);
  if (!metaDescription) issues.push("missing_meta_description");
  else if (metaDescription.length < 65 || metaDescription.length > 165) issues.push(`meta_desc_len_${metaDescription.length}`);
  if (!canonical) issues.push("missing_canonical");
  else if (canonical.replace(/\/$/, "") !== expectedProdUrl.replace(/\/$/, "")) issues.push(`canonical_mismatch(${canonical})`);
  if (!hreflangs.es || !hreflangs.en || !hreflangs.pt || !hreflangs["x-default"]) {
    issues.push(`incomplete_hreflang(${Object.keys(hreflangs).join(",") || "none"})`);
  }
  if (h1List.length !== 1) issues.push(`h1_count_${h1List.length}`);
  if (isEditorialOrHome && ssrWordCount < 250) issues.push(`thin_ssr_content(${ssrWordCount}w)`);
  if (!isEditorialOrHome && !jsonLdTypes.includes("WebApplication") && !jsonLdTypes.includes("SoftwareApplication")) {
    issues.push("missing_webapp_schema");
  }
  if (ttfbMs > 1200) issues.push(`slow_ttfb(${ttfbMs}ms)`);
  if (jsonLdErrors.length > 0) issues.push("invalid_jsonld");

  return {
    url: pageUrl,
    finalUrl,
    status,
    redirected,
    ttfbMs,
    htmlKb: Number((Buffer.byteLength(html, "utf8") / 1024).toFixed(1)),
    title,
    titleLen: title.length,
    metaDescription,
    metaDescLen: metaDescription ? metaDescription.length : 0,
    canonical,
    hreflangKeys: Object.keys(hreflangs),
    hreflangs,
    robotsMeta,
    jsonLdTypes,
    h1Count: h1List.length,
    h1: h1List[0] || null,
    h2Count: h2List.length,
    ssrWordCount,
    internalLinksCount: internalLinks.size,
    imgCount: imgTags.length,
    imgsWithoutDimensions,
    issues,
  };
}

async function auditYampLive(cfg, args, sourceAudit) {
  if (args.skipLive) {
    return { skipped: true, reason: "--skip-live", pages: [], crossLocaleLeaks: [], serpBenchmarks: [], trustPages: [], robotsOk: null, sitemapUrlsCount: 0, score: null };
  }

  const baseUrl = args.baseUrl || "https://yamp.la";
  const isLocal = /localhost|127\.0\.0\.1/.test(baseUrl);
  const localTimeout = isLocal ? 35000 : 14000;
  const chunkSize = isLocal ? 1 : 6;

  const [robotsRes, sitemapRes] = await Promise.all([
    fetchUrl(`${baseUrl}/robots.txt`, "GET", "follow", localTimeout),
    fetchUrl(`${baseUrl}/sitemap.xml`, "GET", "follow", localTimeout),
  ]);

  const sitemapUrls = [...(sitemapRes.text || "").matchAll(/<loc>([^<]+)<\/loc>/gi)].map((m) => m[1].trim());
  const defaultTargets = (cfg.yamp_live_targets || []).map((u) => u.replace("https://yamp.la", baseUrl));
  const targetUrls = args.all && sitemapUrls.length > 0
    ? sitemapUrls.map((u) => u.replace("https://yamp.la", baseUrl))
    : Array.from(new Set(defaultTargets)).slice(0, args.liveLimit);

  const pages = [];
  for (let i = 0; i < targetUrls.length; i += chunkSize) {
    const chunk = targetUrls.slice(i, i + chunkSize);
    const resList = await Promise.all(chunk.map((u) => fetchUrl(u, "GET", "follow", localTimeout)));
    for (let j = 0; j < chunk.length; j++) {
      const r = resList[j];
      pages.push(parseLiveHtmlSeo(r.text, chunk[j], r.status, r.ttfbMs, r.redirected, r.url, baseUrl));
    }
  }

  // Probe cross-locale duplicate slug leaks (e.g. /en/unir-pdf MUST 308 redirect to /en/merge-pdf, NEVER return 200)
  const leakCandidates = (sourceAudit.crossLocaleTestCandidates || []).slice(0, 6);
  const crossLocaleChecks = [];
  for (const c of leakCandidates) {
    const testUrl = `${baseUrl}/${c.lang}/${c.wrongSlug}`;
    const r = await fetchUrl(testUrl, "GET", "manual", localTimeout);
    crossLocaleChecks.push({
      url: testUrl,
      expectedRedirectTo: `/${c.lang}/${c.expectedSlug}`,
      status: r.status,
      location: r.location,
      isLeaking200: r.status === 200,
    });
  }
  const crossLocaleLeaks = crossLocaleChecks.filter((c) => c.isLeaking200 || c.status === 0);

  // Verify Trust / E-E-A-T pages return 200 OK
  const trustTargets = (cfg.eeat_trust_pages || ["/es/seguridad", "/es/privacidad", "/es/contacto", "/es/business", "/es/precios"]).map(
    (p) => `${baseUrl}${p}`
  );
  const trustPages = [];
  for (const u of trustTargets) {
    const r = await fetchUrl(u, "HEAD", "follow", localTimeout);
    trustPages.push({ url: u, status: r.status, ttfbMs: r.ttfbMs });
  }

  // Hreflang verification on sampled pages
  const crawledMap = new Map(pages.map((p) => [p.url, p.status]));
  const extraHreflangChecks = [];
  for (const p of pages.slice(0, 6)) {
    for (const [hl, target] of Object.entries(p.hreflangs || {})) {
      const targetNorm = target.replace("https://yamp.la", baseUrl);
      if (!crawledMap.has(targetNorm) && !extraHreflangChecks.some((x) => x.url === targetNorm)) {
        extraHreflangChecks.push({ source: p.url, hreflang: hl, url: targetNorm });
      }
    }
  }
  const hreflangBroken = [];
  for (let i = 0; i < extraHreflangChecks.length; i += 6) {
    const chunk = extraHreflangChecks.slice(i, i + 6);
    const resList = await Promise.all(chunk.map((c) => fetchUrl(c.url, "HEAD")));
    for (let j = 0; j < chunk.length; j++) {
      crawledMap.set(chunk[j].url, resList[j].status);
      if (resList[j].status !== 200) {
        hreflangBroken.push({ ...chunk[j], status: resList[j].status });
      }
    }
  }

  // SERP competitor side-by-side comparison
  const serpBenchmarks = [];
  for (const pair of cfg.serp_benchmark_pairs || []) {
    const yampTargetUrl = pair.yampUrl.replace("https://yamp.la", baseUrl);
    const yampPage = pages.find((p) => p.url === yampTargetUrl) || null;
    const compResults = await Promise.all(
      (pair.competitors || []).map(async (c) => {
        const r = await fetchUrl(c.url);
        const parsed = r.ok ? parseLiveHtmlSeo(r.text, c.url, r.status, r.ttfbMs, r.redirected, r.url, c.url) : null;
        return {
          name: c.name,
          url: c.url,
          status: r.status,
          ttfbMs: r.ttfbMs,
          ssrWordCount: parsed?.ssrWordCount ?? null,
          h2Count: parsed?.h2Count ?? null,
          titleLen: parsed?.titleLen ?? null,
          jsonLdTypes: parsed?.jsonLdTypes ?? [],
        };
      })
    );
    serpBenchmarks.push({
      tool: pair.tool,
      yamp: yampPage
        ? {
            url: yampPage.url,
            status: yampPage.status,
            ttfbMs: yampPage.ttfbMs,
            ssrWordCount: yampPage.ssrWordCount,
            h2Count: yampPage.h2Count,
            titleLen: yampPage.titleLen,
            jsonLdTypes: yampPage.jsonLdTypes,
          }
        : null,
      competitors: compResults,
    });
  }

  let psi = null;
  if (args.psi) {
    const keyPart = process.env.PAGESPEED_API_KEY ? `&key=${encodeURIComponent(process.env.PAGESPEED_API_KEY)}` : "";
    const psiUrl = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent("https://yamp.la/es")}&strategy=mobile${keyPart}`;
    const r = await fetchUrl(psiUrl);
    if (r.ok) {
      try {
        const j = JSON.parse(r.text);
        const lr = j.lighthouseResult;
        psi = {
          performanceScore: Math.round((lr?.categories?.performance?.score || 0) * 100),
          lcp: lr?.audits?.["largest-contentful-paint"]?.displayValue || null,
          inp: lr?.audits?.["interaction-to-next-paint"]?.displayValue || null,
          cls: lr?.audits?.["cumulative-layout-shift"]?.displayValue || null,
        };
      } catch {
        psi = { error: "invalid_psi_json" };
      }
    } else {
      psi = { status: r.status, note: r.status === 429 ? "anonymous_quota_429_set_PAGESPEED_API_KEY" : "psi_unavailable" };
    }
  }

  let score = 100;
  const totalPages = Math.max(1, pages.length);
  const non200 = pages.filter((p) => p.status !== 200).length;
  const thinPages = pages.filter((p) => p.issues.some((x) => x.includes("thin_ssr_content"))).length;
  const canonicalIssues = pages.filter((p) => p.issues.some((x) => x.includes("canonical"))).length;
  const hreflangIssues = pages.filter((p) => p.issues.some((x) => x.includes("hreflang"))).length;
  const slowPages = pages.filter((p) => p.ttfbMs > 1200).length;
  if (!robotsRes.ok) score -= 10;
  if (!sitemapRes.ok || sitemapUrls.length === 0) score -= 15;
  score -= Math.min(25, Math.round((non200 / totalPages) * 40));
  score -= Math.min(20, Math.round((thinPages / totalPages) * 25));
  score -= Math.min(15, Math.round((canonicalIssues / totalPages) * 20));
  score -= Math.min(10, Math.round((hreflangIssues / totalPages) * 15));
  score -= Math.min(10, Math.round((slowPages / totalPages) * 15));
  if (hreflangBroken.length > 0) score -= 5;
  if (crossLocaleLeaks.length > 0) score -= 15;

  return {
    skipped: false,
    auditedBaseUrl: baseUrl,
    score: Math.max(0, score),
    robotsOk: robotsRes.ok,
    robotsHasSitemap: (robotsRes.text || "").toLowerCase().includes("sitemap"),
    sitemapStatus: sitemapRes.status,
    sitemapUrlsCount: sitemapUrls.length,
    pagesAudited: pages.length,
    avgTtfbMs: Math.round(pages.reduce((a, p) => a + p.ttfbMs, 0) / totalPages),
    thinPagesCount: thinPages,
    crossLocaleChecks,
    crossLocaleLeaksCount: crossLocaleLeaks.length,
    trustPages,
    hreflangBroken,
    pages,
    serpBenchmarks,
    psi,
  };
}

function loadDb() {
  if (!fs.existsSync(DB_PATH)) {
    return { createdAt: new Date().toISOString(), runs: 0, docHashes: {}, docSections: {}, headWatch: {}, seenFeedIds: {} };
  }
  try {
    const j = JSON.parse(fs.readFileSync(DB_PATH, "utf8"));
    return { docHashes: {}, docSections: {}, headWatch: {}, seenFeedIds: {}, ...j };
  } catch {
    return { createdAt: new Date().toISOString(), runs: 0, docHashes: {}, docSections: {}, headWatch: {}, seenFeedIds: {} };
  }
}

function buildAlgorithmReport(snapshot, changes) {
  const lines = [];
  lines.push(`# YAMP — Oráculo del Algoritmo de Google Search (${snapshot.date})`);
  lines.push(`Actualizado: ${snapshot.generatedAt} | Guías oficiales monitoreadas: ${snapshot.docs.filter((d) => d.status === 200).length}/${snapshot.docs.length} | Corridas: ${snapshot.runCount}`);
  lines.push("");

  lines.push("## 1. Cambios Nuevos en Documentación & Rollouts (Section-Level Diff)");
  if (changes.docChanges.length === 0 && changes.newFeedItems.length === 0 && !changes.qrgChanged) {
    lines.push("- Sin nuevos cambios en guías oficiales ni nuevos ítems de feed respecto a la corrida anterior.");
  } else {
    if (changes.qrgChanged) {
      lines.push(`- **[CRÍTICO E-E-A-T]** Cambió el PDF oficial *Search Quality Rater Guidelines* (${snapshot.headWatch?.[0]?.lastModified || "sin fecha"}).`);
    }
    for (const c of changes.docChanges) {
      lines.push(`- **[Cambio en guía oficial]** \`${c.key}\` (${c.name}) — updated: ${c.lastUpdated || "n/a"}`);
      if (c.addedHeadings.length > 0) lines.push(`  - Secciones nuevas: ${c.addedHeadings.join(", ")}`);
      if (c.modifiedHeadings.length > 0) lines.push(`  - Secciones modificadas: ${c.modifiedHeadings.join(", ")}`);
      if (c.removedHeadings.length > 0) lines.push(`  - Secciones eliminadas: ${c.removedHeadings.join(", ")}`);
    }
    for (const it of changes.newFeedItems.slice(0, 18)) {
      lines.push(`- **[${it.source}]** (${String(it.date).slice(0, 16)}) **${it.title}** — ${it.link}`);
    }
  }
  lines.push("");

  lines.push("## 2. Updates Oficiales de Algoritmo (Search Status Dashboard + Blog + SERoundtable)");
  for (const inc of (snapshot.incidents || []).slice(0, 10)) {
    lines.push(`- **[${inc.product}]** ${inc.title} (${inc.begin} -> ${inc.end || "EN CURSO"})`);
  }
  for (const item of (snapshot.docsUpdatesFeed || []).slice(0, 8)) {
    lines.push(`- **[Docs RSS | ${String(item.date).slice(0, 16)}]** ${item.title} — ${item.link}`);
  }
  for (const item of (snapshot.seroundtableFeed || []).slice(0, 8)) {
    lines.push(`- **[SERoundtable | ${String(item.date).slice(0, 16)}]** ${item.title} — ${item.link}`);
  }
  lines.push("");

  lines.push("## 3. Cobertura de las Guías Oficiales de Google (22 Fuentes + QRG PDF)");
  for (const hw of snapshot.headWatch || []) {
    lines.push(`- \`${hw.key}\`: HTTP ${hw.status} | Last-Modified: ${hw.lastModified || "n/a"}`);
  }
  for (const d of snapshot.docs) {
    lines.push(`- \`${d.key}\` (${d.pillar}): HTTP ${d.status} | updated: ${d.lastUpdated || "n/a"} | ~${d.wordCount || 0}w | H2: ${d.headings?.length || 0} | hash: \`${d.contentHash || "n/a"}\``);
  }
  return lines.join("\n");
}

function buildPotentiatorReport(snapshot) {
  const lines = [];
  const src = snapshot.yampSourceAudit;
  const live = snapshot.yampLiveAudit;

  lines.push(`# YAMP — Auditoría Dual & Potenciador SEO (#1 Ranking Blueprint — ${snapshot.date})`);
  lines.push(`Base auditada: \`${live?.auditedBaseUrl || "n/a"}\` | Score Técnico & On-Page: **${live?.skipped ? "N/A (skip-live)" : `${live.score}/100`}** | URLs en \`sitemap.xml\`: **${live?.sitemapUrlsCount ?? "n/a"}** | TTFB medio: **${live?.avgTtfbMs ?? "n/a"} ms**`);
  lines.push("");

  lines.push("## 1. Capa 2A — Salud del Código Fuente `src/` (Solo Lectura)");
  lines.push(`- Herramientas reales en \`routes.ts\`: **${src.toolCount}** | Artículos en \`postsData.json\`: **${src.blogCount}** | \`robots.ts\` declara sitemap: **${src.robotsHasSitemap ? "SÍ" : "NO"}**`);
  lines.push(`- Faltantes en \`sitemap.ts\`: ${src.missingFromSitemap.length === 0 ? "**0 (OK)**" : `\`${src.missingFromSitemap.join("`, `")}\``}`);
  lines.push(`- Sin \`alternates\` (canonical/hreflang): ${src.missingAlternates.length === 0 ? "**0 (OK)**" : `\`${src.missingAlternates.join("`, `")}\``}`);
  lines.push(`- Sin JSON-LD \`WebApplication\`: ${src.missingWebAppJsonLd.length === 0 ? "**0 (OK)**" : `\`${src.missingWebAppJsonLd.join("`, `")}\``}`);
  lines.push(`- Sin \`BreadcrumbList\` JSON-LD: **${src.missingBreadcrumbSchemaCount}/${src.toolCount}** ${src.missingBreadcrumbSchema.length > 0 ? `(\`${src.missingBreadcrumbSchema.join("`, `")}\`)` : "(Cobertura completa)"}`);
  lines.push(`- Bloqueadas al entrar por \`<PremiumOverlay />\`: ${src.usingLoginWallOverlay.length === 0 ? "**0 (OK — Acceso abierto)**" : `**${src.usingLoginWallOverlay.length}** (\`${src.usingLoginWallOverlay.join("`, `")}\`)`}`);
  lines.push(`- Herramientas sin enlace desde blog/BlogClient: **${src.toolsWithoutBlogLinksCount}/${src.toolCount}** ${src.toolsWithoutBlogLinks.length > 0 ? `(\`${src.toolsWithoutBlogLinks.join("`, `")}\`)` : "**0 (OK)**"}`);
  lines.push("");

  if (!live.skipped) {
    lines.push(`## 2. Capa 2B — Auditoría HTTP En Vivo (\`${live.auditedBaseUrl}\`)`);
    lines.push(`- \`/robots.txt\`: ${live.robotsOk ? "200 OK" : "FALLO"} | \`/sitemap.xml\`: HTTP ${live.sitemapStatus} (${live.sitemapUrlsCount} URLs)`);
    lines.push(`- Páginas auditadas: **${live.pagesAudited}** | Thin Content SSR (\`< 250w\`): **${live.thinPagesCount}** | **Leaks cross-idioma (200 sin 308):** **${live.crossLocaleLeaksCount}** | \`hreflang\` rotos: **${live.hreflangBroken.length}**`);
    lines.push("");
    lines.push("### Prueba de Fugas Cross-Idioma (Debe ser HTTP 308 -> slug localizado):");
    for (const cl of live.crossLocaleChecks || []) {
      lines.push(`- \`${cl.url}\` -> HTTP **${cl.status}** ${cl.location ? `(Location: \`${cl.location}\`)` : ""} ${cl.isLeaking200 ? "**[BUG DUPLICADO 200!]**" : "(OK)"}`);
    }
    lines.push("");
    lines.push("### Páginas E-E-A-T de Confianza:");
    for (const tp of live.trustPages || []) {
      lines.push(`- \`${tp.url}\`: HTTP ${tp.status} (${tp.ttfbMs}ms)`);
    }
    lines.push("");
    lines.push("### Detalle por URL Auditada:");
    for (const p of live.pages) {
      const flagStr = p.issues.length === 0 ? "OK" : p.issues.join(", ");
      const schemas = p.jsonLdTypes.length > 0 ? p.jsonLdTypes.join("+") : "SIN_SCHEMA";
      lines.push(`- \`${p.url}\`: HTTP ${p.status} (${p.ttfbMs}ms) | SSR **${p.ssrWordCount}w** | H1:${p.h1Count} H2:${p.h2Count} | Schema: \`${schemas}\` | Links int: ${p.internalLinksCount} | Estado: **${flagStr}**`);
    }
    lines.push("");

    lines.push("## 3. Comparativa En Vivo vs #1 Actual en Google (SERP Benchmark)");
    for (const b of live.serpBenchmarks || []) {
      lines.push(`### Herramienta \`${b.tool}\`:`);
      if (b.yamp) {
        lines.push(`- **YAMP** (\`${b.yamp.url}\`): **${b.yamp.ssrWordCount}w** SSR | ${b.yamp.h2Count} H2 | Schema: \`${b.yamp.jsonLdTypes.join("+") || "none"}\` | TTFB ${b.yamp.ttfbMs}ms`);
      }
      for (const c of b.competitors) {
        lines.push(`- **${c.name}** (\`${c.url}\` HTTP ${c.status}): **${c.ssrWordCount ?? "blocked"}w** SSR | ${c.h2Count ?? "-"} H2 | Schema: \`${c.jsonLdTypes.join("+") || "none"}\` | TTFB ${c.ttfbMs}ms`);
      }
    }
    lines.push("");
  }

  lines.push("## 4. Oportunidades Programáticas Long-Tail & Autoridad (Para Conquistar Top 3 Rápido)");
  for (const lt of src.longTailOpportunities || []) {
    lines.push(`- [${lt.covered ? "CUBIERTO" : "FALTA"}] **${lt.title}** | Competencia: ${lt.competition} | Impacto: ${lt.impact}`);
  }
  lines.push("");

  lines.push("## 5. Top Herramientas con Mayor Respaldo de Enlaces Internos");
  for (const row of src.topBlogSupportedTools) {
    lines.push(`- \`${row.tool}\`: **${row.blogRefs}** referencias en blog/hub`);
  }

  return lines.join("\n");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cfg = JSON.parse(fs.readFileSync(SOURCES_PATH, "utf8"));
  const date = todayIso();

  const yampSourceAudit = auditYampSourceReadOnly(REPO_ROOT);

  const [feedResults, headResults, docResults, yampLiveAudit] = await Promise.all([
    Promise.all((cfg.feeds || []).map(async (f) => ({ meta: f, res: await fetchUrl(f.url) }))),
    Promise.all((cfg.head_watch || []).map(async (h) => ({ meta: h, res: await fetchUrl(h.url, "HEAD") }))),
    Promise.all((cfg.official_docs || []).map(async (d) => ({ meta: d, res: await fetchUrl(d.url) }))),
    auditYampLive(cfg, args, yampSourceAudit),
  ]);

  let docsUpdatesFeed = [];
  let searchBlogFeed = [];
  let seroundtableFeed = [];
  let incidents = [];

  for (const { meta, res } of feedResults) {
    if (!res.ok) continue;
    if (meta.key === "docs_updates") docsUpdatesFeed = parseXmlFeedItems(res.text, 20);
    else if (meta.key === "search_blog") searchBlogFeed = parseXmlFeedItems(res.text, 15);
    else if (meta.key === "seroundtable") seroundtableFeed = parseXmlFeedItems(res.text, 15);
    else if (meta.key === "search_status_incidents") {
      try {
        const arr = JSON.parse(res.text);
        incidents = (Array.isArray(arr) ? arr : []).slice(0, 12).map((inc) => ({
          id: inc.id,
          product: inc.service_name || "Google Search",
          title: inc.external_desc || "Search update",
          begin: String(inc.begin || "").slice(0, 10),
          end: inc.end ? String(inc.end).slice(0, 10) : null,
        }));
      } catch {
        incidents = [];
      }
    }
  }

  const headWatch = headResults.map(({ meta, res }) => {
    const bytes = Number(res.headers["content-length"] || 0);
    return {
      key: meta.key,
      name: meta.name,
      url: meta.url,
      status: res.status,
      lastModified: res.headers["last-modified"] || null,
      etag: res.headers["etag"] || null,
      contentLengthMb: bytes ? Number((bytes / (1024 * 1024)).toFixed(2)) : null,
    };
  });

  const docs = docResults.map(({ meta, res }) => {
    if (!res.ok) {
      return {
        key: meta.key,
        pillar: meta.pillar,
        name: meta.name,
        url: meta.url,
        status: res.status,
        error: res.error || `HTTP_${res.status}`,
      };
    }
    const parsed = extractMainDocSections(res.text);
    return {
      key: meta.key,
      pillar: meta.pillar,
      name: meta.name,
      url: meta.url,
      status: res.status,
      ttfbMs: res.ttfbMs,
      ...parsed,
    };
  });

  const db = loadDb();
  db.runs = (db.runs || 0) + 1;
  db.lastRunAt = new Date().toISOString();

  const docChanges = [];
  for (const d of docs) {
    if (!d.contentHash) continue;
    const prevHash = db.docHashes[d.key];
    const prevSecMap = db.docSections[d.key] || {};
    if (prevHash && prevHash !== d.contentHash) {
      const currSecMap = Object.fromEntries((d.sections || []).map((s) => [s.heading, s.hash]));
      const addedHeadings = Object.keys(currSecMap).filter((h) => !(h in prevSecMap));
      const removedHeadings = Object.keys(prevSecMap).filter((h) => !(h in currSecMap));
      const modifiedHeadings = Object.keys(currSecMap).filter((h) => h in prevSecMap && prevSecMap[h] !== currSecMap[h]);
      docChanges.push({ key: d.key, name: d.name, url: d.url, lastUpdated: d.lastUpdated, addedHeadings, removedHeadings, modifiedHeadings });
    }
    db.docHashes[d.key] = d.contentHash;
    db.docSections[d.key] = Object.fromEntries((d.sections || []).map((s) => [s.heading, s.hash]));
  }

  let qrgChanged = false;
  for (const hw of headWatch) {
    const prev = db.headWatch[hw.key];
    const sig = `${hw.lastModified}|${hw.etag}|${hw.contentLengthMb}`;
    if (prev && prev !== sig) qrgChanged = true;
    db.headWatch[hw.key] = sig;
  }

  const newFeedItems = [];
  for (const [source, list] of [
    ["Docs Updates", docsUpdatesFeed],
    ["Search Blog", searchBlogFeed],
    ["SERoundtable", seroundtableFeed],
  ]) {
    for (const item of list) {
      const id = `${source}:${item.title}:${item.link}`;
      if (!db.seenFeedIds[id]) {
        db.seenFeedIds[id] = date;
        newFeedItems.push({ source, ...item });
      }
    }
  }

  const snapshot = {
    date,
    generatedAt: db.lastRunAt,
    runCount: db.runs,
    headWatch,
    docs,
    docsUpdatesFeed,
    searchBlogFeed,
    seroundtableFeed,
    incidents,
    yampSourceAudit,
    yampLiveAudit,
  };

  const algorithmMd = buildAlgorithmReport(snapshot, { docChanges, newFeedItems, qrgChanged });
  const potentiatorMd = buildPotentiatorReport(snapshot);

  fs.mkdirSync(SNAPSHOTS_DIR, { recursive: true });
  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  fs.mkdirSync(KNOWLEDGE_DIR, { recursive: true });
  fs.writeFileSync(path.join(SNAPSHOTS_DIR, `${date}.json`), JSON.stringify(snapshot, null, 2), "utf8");
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), "utf8");
  fs.writeFileSync(path.join(REPORTS_DIR, "GOOGLE-ALGORITHM-INTELLIGENCE.md"), algorithmMd, "utf8");
  fs.writeFileSync(path.join(REPORTS_DIR, "YAMP-SEO-POTENTIATOR-AUDIT.md"), potentiatorMd, "utf8");

  process.stdout.write(
    JSON.stringify(
      {
        status: "ok",
        version: "3.0.0",
        date,
        auditedBaseUrl: yampLiveAudit.auditedBaseUrl || null,
        docsOk: docs.filter((d) => d.status === 200).length,
        docsTotal: docs.length,
        docsChangesDetected: docChanges.length,
        newFeedItems: newFeedItems.length,
        incidentsLoaded: incidents.length,
        liveSeoScore: yampLiveAudit.score,
        livePagesAudited: yampLiveAudit.pagesAudited || 0,
        thinSsrPages: yampLiveAudit.thinPagesCount || 0,
        crossLocaleLeaksCount: yampLiveAudit.crossLocaleLeaksCount || 0,
        usingLoginWallOverlay: yampSourceAudit.usingLoginWallOverlay.length,
        toolsWithoutBlogLinksCount: yampSourceAudit.toolsWithoutBlogLinksCount,
        missingBreadcrumbSchemaCount: yampSourceAudit.missingBreadcrumbSchemaCount,
        reports: [
          path.join(REPORTS_DIR, "GOOGLE-ALGORITHM-INTELLIGENCE.md"),
          path.join(REPORTS_DIR, "YAMP-SEO-POTENTIATOR-AUDIT.md"),
        ],
      },
      null,
      2
    ) + "\n"
  );
}

main().catch((err) => {
  console.error("Google SEO Algorithm Expert failed:", err);
  process.exit(1);
});
