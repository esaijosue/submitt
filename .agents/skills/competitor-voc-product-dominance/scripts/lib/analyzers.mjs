import fs from "node:fs";
import path from "node:path";

export const PAIN_RULES = [
  {
    category: "surprise_billing_dark_pattern",
    label: "Cobros sorpresa / Trial trampa / Difícil cancelar / Caro",
    patterns: [
      /\bpaywall\b/i, /\bsubscription/i, /\bsuscripci[oó]n/i, /\bassinatura/i,
      /\bcancel/i, /\brefund/i, /\breembolso\b/i, /\bcobr[oóa]/i, /\bcharged?\b/i,
      /\bcredit card\b/i, /\btarjeta\b/i, /\bcart[aã]o\b/i, /\bfree trial\b/i,
      /\bprueba gratis\b/i, /\bscam\b/i, /\bestafa\b/i, /\bfraud/i, /\bengañ/i,
      /\bpagar\b/i, /\bpaid\b/i, /\bpago\b/i, /\bpremium\b/i, /\bpro version\b/i,
      /\bexpensive\b/i, /\bcaro\b/i, /\bcar[ií]simo\b/i, /\bmoney\b/i, /\bdinero\b/i,
      /\bbilling\b/i, /\bfactur/i, /\bupgrade\b/i, /\bunsubscribe\b/i, /\bcobran/i,
      /\bpurchase/i, /\bcomprar\b/i, /\bplano\b/i, /\btrial\b/i, /\bunethical\b/i
    ],
  },
  {
    category: "aggressive_free_limits",
    label: "Límites diarios / Topes MB o páginas / Esperas",
    patterns: [
      /\blimit/i, /\bl[ií]mite/i, /\bdaily\b/i, /\bdiario\b/i,
      /\bonly \d+ (?:file|task|doc|page)/i, /\bsolo \d+/i, /\bmb\b/i,
      /\bfile size\b/i, /\btamaño\b/i, /\brestrict/i, /\bcap\b/i,
      /\bquota\b/i, /\bpor d[ií]a\b/i, /\bper day\b/i, /\btoo many/i, /\bcredit/i
    ],
  },
  {
    category: "forced_login_or_watermark",
    label: "Registro obligatorio / Marca de agua inesperada",
    patterns: [
      /\bwatermark/i, /\bmarca de agua\b/i, /\bmarca d'?[aá]gua\b/i,
      /\blogin\b/i, /\bsign ?in\b/i, /\bsign ?up\b/i, /\bregister\b/i,
      /\bcreate an account\b/i, /\bcrear cuenta\b/i, /\biniciar sesi[oó]n\b/i,
      /\bfazer login\b/i, /\baccount required\b/i
    ],
  },
  {
    category: "conversion_quality_broken",
    label: "Calidad rota / Formato descuadrado (Word, Excel, OCR)",
    patterns: [
      /\bformat/i, /\bmess(?:ed)? up\b/i, /\bbroke/i, /\bdescuadr/i, /\bcut off\b/i,
      /\bcorta/i, /\bocr\b/i, /\bblurry\b/i, /\bborros/i, /\bquality\b/i, /\bcalidad\b/i,
      /\bqualidade\b/i, /\bword\b/i, /\bexcel\b/i, /\btable/i, /\btabla/i,
      /\bcolumn/i, /\balignment\b/i, /\bfont\b/i, /\bfuente\b/i, /\bpixel/i,
      /\bconvert/i, /\bconvirt/i, /\btransfor/i
    ],
  },
  {
    category: "performance_freeze_crash",
    label: "Cuelgues / Lentitud / Cierre inesperado / Pérdida de archivo",
    patterns: [
      /\bcrash/i, /\bbug\b/i, /\berror\b/i, /\bfail/i, /\bfalla/i, /\bno funciona\b/i,
      /\bn[aã]o funciona\b/i, /\bslow\b/i, /\blent[oa]/i, /\bdevagar\b/i,
      /\bfreeze/i, /\bhang\b/i, /\bdoesn'?t work\b/i, /\bstopped working\b/i,
      /\bblank\b/i, /\blost\b/i, /\bperd[ií]/i, /\btraba/i, /\bcongela/i,
      /\bglitch/i, /\bmemory leak\b/i, /\bunusable\b/i, /\bno abre\b/i, /\bwon'?t open\b/i
    ],
  },
  {
    category: "privacy_cloud_fear",
    label: "Privacidad / Miedo a subir a la nube / Exige internet",
    patterns: [
      /\bprivacy\b/i, /\bprivacidad/i, /\bprivacidade\b/i, /\bupload/i, /\bsubir\b/i,
      /\boffline\b/i, /\blocal\b/i, /\bconfidential\b/i, /\bsensitive\b/i,
      /\bsecurity\b/i, /\bseguridad\b/i, /\bcloud\b/i, /\bnube\b/i, /\bdata\b/i, /\btracking\b/i
    ],
  },
  {
    category: "ui_clutter_annoyance",
    label: "Anuncios invasivos / UX confusa / Molesto guardar o editar",
    patterns: [
      /\bads?\b/i, /\banuncio/i, /\bpropaganda/i, /\bpublicidad/i, /\bclunky\b/i,
      /\bconfus/i, /\bcomplicad/i, /\bcomplicated\b/i, /\bannoy/i, /\bmolest/i,
      /\bnotification/i, /\bnotificaci/i, /\bpop-?up/i, /\brename\b/i, /\brenombrar\b/i,
      /\bsave\b/i, /\bguardar\b/i, /\bmenu/i, /\binterface\b/i, /\binterfaz\b/i,
      /\bux\b/i, /\bui\b/i, /\bhard to\b/i, /\bdif[ií]cil\b/i, /\bworse\b/i, /\bpeor\b/i,
      /\bruined\b/i, /\barruin/i, /\bupdate\b/i, /\bactualiz/i
    ],
  },
  {
    category: "missing_critical_feature",
    label: "Funciones faltantes o incompletas pedidas por clientes",
    patterns: [
      /\bfalta/i, /\bmissing\b/i, /\bneed\b/i, /\bwish\b/i, /\bshould\b/i, /\bplease add\b/i,
      /\bcan'?t\b/i, /\bno puedo\b/i, /\bno permite\b/i, /\bn[aã]o consigo\b/i,
      /\bcertificado\b/i, /\bfirmar\b/i, /\bsign\b/i, /\bquitar fondo\b/i, /\bbackground\b/i,
      /\bbatch\b/i, /\blote\b/i, /\bedit/i, /\beditar\b/i, /\bcompress/i, /\bcomprimir\b/i,
      /\bfaltam\b/i, /\btemplate\b/i, /\bplantilla\b/i
    ],
  },
];

const FEATURE_NUGGETS = [
  { key: "ocr", regex: /\bocr\b|escanead|scanned|searchable|reconocimiento/i },
  { key: "certificate_signature", regex: /certificado|digital signature|assinatura digital|e-?sign|firma electr|\bfirmar\b|\bsign\b/i },
  { key: "excel_tables", regex: /\bexcel\b|xlsx|spreadsheet|tabla|column/i },
  { key: "word_formatting", regex: /\bword\b|docx|formatting|formato/i },
  { key: "batch_multi_format", regex: /\bbatch\b|lote|multiple|varios archivos|bulk/i },
  { key: "offline_privacy", regex: /\boffline\b|sin internet|privacy|privacidad|local|no upload/i },
  { key: "edit_text", regex: /edit text|editar texto|text editor|modify text|\beditar\b|\bedit\b/i },
  { key: "compression", regex: /compress|comprimir|reducir peso|file size/i },
  { key: "merge_split", regex: /\bmerge\b|\bunir\b|\bjuntar\b|\bsplit\b|\bdividir\b|extraer p[aá]ginas/i },
  { key: "search_navigation", regex: /\bsearch\b|\bbuscar\b|two page|zoom|cursor|highlight|annotate|anotar/i },
  { key: "ai_chat_summary", regex: /\bai\b|copilot|summar|traduc|translate|resum/i },
  { key: "remove_bg_image", regex: /quitar fondo|remove background|imagen|image/i },
  { key: "pdfa_compliance", regex: /pdf\/?a|archival/i },
];

export function classifyComplaint(text) {
  const safe = (text || "").trim();
  const categories = [];
  for (const rule of PAIN_RULES) {
    if (rule.patterns.some((p) => p.test(safe))) {
      categories.push(rule.category);
    }
  }
  if (categories.length === 0) categories.push("unclassified_other");

  const features = [];
  for (const feat of FEATURE_NUGGETS) {
    if (feat.regex.test(safe)) features.push(feat.key);
  }
  return { categories, features };
}

export function extractLocUrls(xml) {
  const urls = [];
  const re = /<loc>([^<]+)<\/loc>/gi;
  let m;
  while ((m = re.exec(xml)) !== null) {
    urls.push(m[1].trim());
  }
  return urls;
}

export function extractHomepageHrefOrder(html, baseUrl = "") {
  const hrefs = [];
  const seen = new Set();
  const re = /<a\b[^>]+href=["']([^"'#]+)["']/gi;
  let m;
  while ((m = re.exec(html || "")) !== null) {
    let href = m[1].trim();
    if (!href || href.startsWith("mailto:") || href.startsWith("javascript:")) continue;
    if (href.startsWith("/") && baseUrl) {
      try {
        href = new URL(href, baseUrl).toString();
      } catch {
        // ignore invalid URL
      }
    }
    const clean = href.split("?")[0].toLowerCase();
    if (!seen.has(clean)) {
      seen.add(clean);
      hrefs.push(clean);
    }
  }
  return hrefs.slice(0, 220);
}

function scanYampGaInstrumentation(repoRoot) {
  const srcDir = path.join(repoRoot, "src");
  const appLangDir = path.join(repoRoot, "src/app/[lang]");
  const toolStartSlugs = new Set();
  const toolCompleteSlugs = new Set();

  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
        const content = fs.readFileSync(full, "utf8");
        const isInsideAppLang = full.startsWith(appLangDir + path.sep);
        const relFolder = isInsideAppLang
          ? path.relative(appLangDir, path.dirname(full)).split(path.sep)[0]
          : null;

        if (content.includes("tool_started")) {
          if (relFolder) toolStartSlugs.add(relFolder);
          for (const m of content.matchAll(/trackGaEvent\(\s*['"]tool_started['"][\s\S]{0,160}?tool_slug:\s*['"]([a-z0-9-]+)['"]/g)) {
            toolStartSlugs.add(m[1]);
          }
        }
        if (content.includes("tool_completed") || content.includes("DocumentResultCard")) {
          if (relFolder) toolCompleteSlugs.add(relFolder);
          for (const m of content.matchAll(/trackGaEvent\(\s*['"]tool_completed['"][\s\S]{0,160}?tool_slug:\s*['"]([a-z0-9-]+)['"]/g)) {
            toolCompleteSlugs.add(m[1]);
          }
        }
      }
    }
  }
  walk(srcDir);

  return {
    toolStartedFolders: Array.from(toolStartSlugs).sort(),
    toolCompletedOrResultCardFolders: Array.from(toolCompleteSlugs).sort(),
  };
}

export function auditYampProductCapabilities(repoRoot) {
  const pkgPath = path.join(repoRoot, "package.json");
  let deps = {};
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
      deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    } catch {
      deps = {};
    }
  }

  const comprimirPath = path.join(repoRoot, "src/app/[lang]/comprimir-pdf/ComprimirPdfClient.tsx");
  const comprimirRaw = fs.existsSync(comprimirPath) ? fs.readFileSync(comprimirPath, "utf8") : "";

  return {
    hasPdfLib: Boolean(deps["pdf-lib"]),
    hasPdfJs: Boolean(deps["pdfjs-dist"]),
    hasSharp: Boolean(deps["sharp"]),
    hasTesseractOcr: Boolean(deps["tesseract.js"] || deps["tesseract-wasm"]),
    hasMuPdfWasm: Boolean(deps["mupdf"]),
    hasTargetSizeCompression: /100\s?KB|200\s?KB|500\s?KB|targetSize|maxSizeMb/i.test(comprimirRaw),
    hasChromeExtension: fs.existsSync(path.join(repoRoot, "chrome-extension")) || fs.existsSync(path.join(repoRoot, "extension")),
  };
}

export function readYampCatalog(repoRoot, nonToolRoutes = []) {
  const routesPath = path.join(repoRoot, "src/lib/routes.ts");
  const postsPath = path.join(repoRoot, "src/app/[lang]/blog/postsData.json");
  const nonToolSet = new Set(nonToolRoutes);

  const routeKeys = [];
  const localizedSlugs = new Set();
  if (fs.existsSync(routesPath)) {
    const raw = fs.readFileSync(routesPath, "utf8");
    const entryRe = /'([^']+)':\s*\{\s*es:\s*'([^']+)',\s*en:\s*'([^']+)',\s*pt:\s*'([^']+)'\s*\}/g;
    let m;
    while ((m = entryRe.exec(raw)) !== null) {
      routeKeys.push({ key: m[1], es: m[2], en: m[3], pt: m[4], isTool: !nonToolSet.has(m[1]) });
      localizedSlugs.add(m[1]);
      localizedSlugs.add(m[2]);
      localizedSlugs.add(m[3]);
      localizedSlugs.add(m[4]);
    }
  }

  let blogPosts = [];
  if (fs.existsSync(postsPath)) {
    try {
      blogPosts = JSON.parse(fs.readFileSync(postsPath, "utf8"));
    } catch {
      blogPosts = [];
    }
  }

  const realTools = routeKeys.filter((r) => r.isTool);
  const telemetry = scanYampGaInstrumentation(repoRoot);
  const missingToolStarted = realTools
    .map((r) => r.key)
    .filter((k) => !telemetry.toolStartedFolders.includes(k));

  return {
    totalRouteMapEntries: routeKeys.length,
    toolCount: realTools.length,
    nonToolCount: routeKeys.length - realTools.length,
    routeKeys,
    localizedSlugs: Array.from(localizedSlugs),
    blogCount: blogPosts.length,
    blogSlugs: blogPosts.map((p) => p.slug),
    telemetry: {
      toolStartedCount: telemetry.toolStartedFolders.length,
      toolStartedFolders: telemetry.toolStartedFolders,
      missingToolStartedCount: missingToolStarted.length,
      missingToolStarted,
    },
  };
}

export function analyzeCompetitorCatalog(competitors, taxonomy, yampCatalog) {
  const yampKeySet = new Set(yampCatalog.routeKeys.map((r) => r.key));
  const featureMatrix = [];

  for (const item of taxonomy) {
    const coveredByYamp = (item.yampKeys || []).some((k) => yampKeySet.has(k));
    const foundInCompetitors = [];
    let homepageHits = 0;
    let earliestRankSum = 0;

    for (const comp of competitors) {
      const locs = comp.sitemap?.allUrls || [];
      const pageUrls = (comp.pages || []).map((p) => p.url || "");
      const homeLinks = [];
      for (const p of comp.pages || []) {
        if ((p.pageKey === "home_en" || p.pageKey === "home_es" || p.pageKey === "online_tools") && Array.isArray(p.homepageHrefs)) {
          homeLinks.push(...p.homepageHrefs);
        }
      }

      const pool = [...locs, ...pageUrls, ...homeLinks];
      const matches = pool.filter((u) => {
        const lower = u.toLowerCase();
        return item.slugPatterns.some((pat) => lower.includes(pat));
      });

      let bestHomeRank = null;
      for (let idx = 0; idx < homeLinks.length; idx++) {
        if (item.slugPatterns.some((pat) => homeLinks[idx].includes(pat))) {
          bestHomeRank = idx + 1;
          break;
        }
      }
      if (bestHomeRank !== null) {
        homepageHits += 1;
        earliestRankSum += Math.max(1, 35 - bestHomeRank);
      }

      if (matches.length > 0) {
        foundInCompetitors.push({
          slug: comp.slug,
          name: comp.name,
          matchCount: matches.length,
          homepageRank: bestHomeRank,
          sampleUrl: matches[0],
        });
      }
    }

    const marketDemandScore =
      homepageHits * 30 +
      earliestRankSum +
      foundInCompetitors.length * 15;

    const opportunityScore =
      (coveredByYamp ? 0 : 45) +
      foundInCompetitors.length * 25 +
      homepageHits * 15;

    featureMatrix.push({
      key: item.key,
      name: item.name,
      coveredByYamp,
      yampKeys: item.yampKeys || [],
      competitorCount: foundInCompetitors.length,
      homepageHits,
      marketDemandScore,
      competitors: foundInCompetitors,
      opportunityScore,
    });
  }

  const missingFromYamp = featureMatrix
    .filter((f) => !f.coveredByYamp && f.competitorCount > 0)
    .sort((a, b) => b.opportunityScore - a.opportunityScore);

  const marketDemandRanking = featureMatrix
    .slice()
    .sort((a, b) => b.marketDemandScore - a.marketDemandScore);

  const seoKeywordClusters = {};
  const clusterMatchers = [
    { cluster: "ocr-searchable-pdf", re: /\bocr\b|searchable|scan-to/i },
    { cluster: "ai-pdf-chat-summary", re: /ai-pdf|chat-pdf|summar|copilot|translate/i },
    { cluster: "excel-spreadsheet-pdf", re: /excel|xlsx|csv-to-pdf|pdf-to-csv/i },
    { cluster: "word-docx-pdf", re: /word|docx/i },
    { cluster: "esign-certificates", re: /sign|signature|certificate|fill-pdf|form/i },
    { cluster: "repair-flatten-pdfa", re: /repair|flatten|pdfa|pdf-a/i },
    { cluster: "compare-diff-redact", re: /compare|redact|remove-metadata|metadata/i },
    { cluster: "image-background-convert", re: /background|png|webp|heic|svg|tiff/i },
  ];

  for (const comp of competitors) {
    const pool = [...(comp.sitemap?.allUrls || [])];
    if (pool.length === 0) {
      for (const p of comp.pages || []) {
        if (Array.isArray(p.homepageHrefs)) pool.push(...p.homepageHrefs);
      }
    }
    for (const u of pool) {
      for (const cm of clusterMatchers) {
        if (cm.re.test(u)) {
          if (!seoKeywordClusters[cm.cluster]) {
            seoKeywordClusters[cm.cluster] = { totalUrls: 0, byCompetitor: {}, examples: [] };
          }
          const entry = seoKeywordClusters[cm.cluster];
          entry.totalUrls += 1;
          entry.byCompetitor[comp.slug] = (entry.byCompetitor[comp.slug] || 0) + 1;
          if (entry.examples.length < 5 && !entry.examples.includes(u)) {
            entry.examples.push(u);
          }
        }
      }
    }
  }

  return {
    missingFromYamp,
    marketDemandRanking,
    yampUpgradeOpportunities: featureMatrix.filter((f) => f.coveredByYamp),
    seoKeywordClusters,
  };
}

export function loadIntelDb(dbPath) {
  if (!fs.existsSync(dbPath)) {
    return {
      createdAt: new Date().toISOString(),
      runs: 0,
      reviewsById: {},
      issuesById: {},
      painCounts: {},
      painByCompetitor: {},
      featureDemandCounts: {},
      discoveredRepos: {},
    };
  }
  try {
    const j = JSON.parse(fs.readFileSync(dbPath, "utf8"));
    return {
      reviewsById: {},
      issuesById: {},
      painCounts: {},
      painByCompetitor: {},
      featureDemandCounts: {},
      discoveredRepos: {},
      ...j,
    };
  } catch {
    return {
      createdAt: new Date().toISOString(),
      runs: 0,
      reviewsById: {},
      issuesById: {},
      painCounts: {},
      painByCompetitor: {},
      featureDemandCounts: {},
      discoveredRepos: {},
    };
  }
}

export function rebuildAggregateCounters(db) {
  const painCounts = {};
  const painByCompetitor = {};
  const featureDemandCounts = {};

  for (const r of Object.values(db.reviewsById || {})) {
    if (Number(r.rating) > 3) continue;
    const comp = r.app || "unknown";
    if (!painByCompetitor[comp]) {
      painByCompetitor[comp] = { name: r.name, totalCritical: 0, categories: {}, features: {} };
    }
    painByCompetitor[comp].totalCritical += 1;
    for (const cat of r.categories || []) {
      painCounts[cat] = (painCounts[cat] || 0) + 1;
      painByCompetitor[comp].categories[cat] = (painByCompetitor[comp].categories[cat] || 0) + 1;
    }
    for (const f of r.features || []) {
      featureDemandCounts[f] = (featureDemandCounts[f] || 0) + 1;
      painByCompetitor[comp].features[f] = (painByCompetitor[comp].features[f] || 0) + 1;
    }
  }

  db.painCounts = painCounts;
  db.painByCompetitor = painByCompetitor;
  db.featureDemandCounts = featureDemandCounts;
}

export function mergeIntoIntelDb(db, snapshot) {
  db.runs = (db.runs || 0) + 1;
  db.lastRunAt = snapshot.generatedAt;

  // Deduplication index by competitor + normalized text snippet so iOS/Android or cross-store duplicates don't double-count identical reviews
  const existingSnippetKeys = new Set(
    Object.values(db.reviewsById || {}).map((r) => `${r.app}:${(r.body || "").trim().toLowerCase().slice(0, 90)}`)
  );

  let newComplaintsCount = 0;
  for (const app of snapshot.vocSources || []) {
    for (const r of app.reviews || []) {
      const ratingNum = Number(r.rating || 5);
      const bodyClean = (r.body || "").trim();
      const snippetKey = `${app.slug}:${bodyClean.toLowerCase().slice(0, 90)}`;
      const uid = `${app.slug}:${r.store || "appstore"}:${r.country}:${r.id}`;
      if (!db.reviewsById[uid] && !existingSnippetKeys.has(snippetKey)) {
        existingSnippetKeys.add(snippetKey);
        const cls = classifyComplaint(`${r.title || ""} ${bodyClean}`);
        db.reviewsById[uid] = {
          app: app.slug,
          name: app.name,
          store: r.store || "appstore",
          country: r.country,
          rating: ratingNum,
          date: r.date,
          title: r.title || "",
          body: bodyClean,
          categories: cls.categories,
          features: cls.features,
          firstSeenDate: snapshot.date,
        };
        if (ratingNum <= 3) newComplaintsCount += 1;
      } else if (db.reviewsById[uid]) {
        // Re-classify existing records cleanly with latest PAIN_RULES
        const cls = classifyComplaint(`${db.reviewsById[uid].title || ""} ${db.reviewsById[uid].body || ""}`);
        db.reviewsById[uid].categories = cls.categories;
        db.reviewsById[uid].features = cls.features;
      }
    }
  }

  rebuildAggregateCounters(db);

  let newIssuesCount = 0;
  for (const group of snapshot.githubIssues || []) {
    for (const iss of group.issues || []) {
      const uid = `${group.repo}#${iss.number}`;
      if (!db.issuesById[uid]) newIssuesCount += 1;
      db.issuesById[uid] = {
        repo: group.repo,
        number: iss.number,
        title: iss.title,
        comments: iss.comments,
        reactions: iss.reactions,
        updatedAt: iss.updatedAt,
        url: iss.url,
      };
    }
  }

  for (const q of snapshot.githubDiscovery || []) {
    for (const repo of q.items || []) {
      db.discoveredRepos[repo.fullName] = {
        ...repo,
        lastSeenDate: snapshot.date,
      };
    }
  }

  return { newComplaintsCount, newIssuesCount };
}

export function buildDominanceReportMarkdown(snapshot, db, gapAnalysis, diff, cfg = {}) {
  const lines = [];
  const labelMap = Object.fromEntries(PAIN_RULES.map((r) => [r.category, r.label]));

  lines.push(`# YAMP — Dossier de Dominancia Competitiva & Voz del Cliente (${snapshot.date})`);
  lines.push(`Actualizado: ${snapshot.generatedAt} | Competidores auditados: **${snapshot.competitors.length}** | Quejas móviles acumuladas: **${Object.values(db.reviewsById || {}).filter((r) => r.rating <= 3).length}** | Señales Web/PC verificadas: **${(snapshot.webVocVerified || []).length}**`);
  lines.push("");

  lines.push("## 1. Canal Web / Escritorio (Chrome Web Store + Trustpilot + Reddit — Donde Vive el Tráfico de Google)");
  for (const cws of snapshot.chromeWebStore || []) {
    if (cws.error) lines.push(`- Chrome Extension **${cws.name}**: error ${cws.error}`);
    else lines.push(`- Chrome Extension **${cws.name}**: **${cws.rating?.toFixed(2) ?? "n/a"}★** (${cws.reviewCount ?? "?"} reseñas) | **${(cws.users || 0).toLocaleString()} usuarios Chrome** — ${cws.url}`);
  }
  lines.push("");
  lines.push("### Dolores Web Críticos Verificados (Por qué los Usuarios Abandonan a los Líderes en PC):");
  for (const wv of snapshot.webVocVerified || []) {
    lines.push(`- **[${wv.competitor} | ${wv.channel} | ${wv.affectedTool}]** (\`${wv.painCategory}\`): ${wv.summary}`);
  }
  lines.push("");

  lines.push("## 2. Matriz Mystery-Shopper de Fricción & Superioridad (YAMP vs Competencia)");
  lines.push("| Competidor | Límite Gratis | Trampa Tarjeta | Muro Cuenta | Privacidad Local WASM | Word+PDF Mix | Compresión Peso Exacto | OCR Gratis | Extensión Chrome |");
  lines.push("|---|---|---|---|---|---|---|---|---|");
  for (const row of cfg.mystery_shopper_matrix || []) {
    lines.push(`| **${row.name}** | ${row.freeLimit} | ${row.cardTrap} | ${row.accountWall} | ${row.localPrivacy} | ${row.mixedWordPdf} | ${row.targetSizeCompress} | ${row.freeOcr} | ${row.chromeExtension} |`);
  }
  lines.push("");

  lines.push("## 3. Radiografía Canal Móvil (App Store 6 países + Google Play MX/ES/BR/US, 1★–3★ deduplicadas)");
  const painSorted = Object.entries(db.painCounts || {}).sort((a, b) => b[1] - a[1]);
  for (const [cat, count] of painSorted) {
    lines.push(`- **${labelMap[cat] || cat}** (\`${cat}\`): **${count}** quejas`);
  }
  lines.push("");

  lines.push("## 4. Battlecards por Competidor");
  const criticalReviews = Object.values(db.reviewsById || {}).filter((r) => r.rating <= 3);
  for (const comp of snapshot.competitors) {
    const stat = (db.painByCompetitor || {})[comp.slug];
    const pricingPage = (comp.pages || []).find((p) => p.pageKey === "pricing" || p.pageKey === "home_en");
    const cws = (snapshot.chromeWebStore || []).find((x) => x.slug === comp.slug);
    lines.push(`### ${comp.name} (\`${comp.domain}\` — ${comp.tier})`);
    lines.push(`- **Huella Web:** ${comp.sitemap?.urlCount ? `${comp.sitemap.urlCount} URLs en sitemap` : `${(comp.pages?.[0]?.homepageHrefs || []).length} links en home`}${cws && !cws.error ? ` | Chrome Web Store: ${cws.rating?.toFixed(2)}★ (${cws.users?.toLocaleString()} users)` : ""} | Señales Web: ${(pricingPage?.pricingAndLimitSignals || []).slice(0, 8).join(" | ") || "revisar web"}`);
    if (stat && stat.totalCritical > 0) {
      const topCats = Object.entries(stat.categories)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([k, v]) => `\`${k}\`: ${v}`)
        .join(" | ");
      const topFeats = Object.entries(stat.features)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([k, v]) => `${k} (${v})`)
        .join(", ");
      lines.push(`- **Quejas móviles acumuladas (${stat.totalCritical}):** ${topCats}`);
      if (topFeats) lines.push(`- **Funciones/formatos implicados:** ${topFeats}`);

      const samples = criticalReviews
        .filter((r) => r.app === comp.slug && (r.body || "").length >= 30)
        .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")))
        .slice(0, 3);
      for (const s of samples) {
        lines.push(`  - *[${s.store || "app"} | ${s.country.toUpperCase()} | ${s.rating}★ | ${String(s.date).slice(0, 10)}]* "${s.title}" — ${s.body.replace(/\s+/g, " ").slice(0, 210)}`);
      }
    }
    lines.push("");
  }

  lines.push("## 5. Auditoría Interna de YAMP & Specs para Superar a la Competencia");
  const caps = snapshot.yampCapabilities || {};
  lines.push(`- Motores en \`package.json\`: \`pdf-lib\`=${caps.hasPdfLib ? "SÍ" : "NO"}, \`pdfjs-dist\`=${caps.hasPdfJs ? "SÍ" : "NO"}, \`sharp\`=${caps.hasSharp ? "SÍ" : "NO"}, **OCR (` + "`tesseract`" + `)**=${caps.hasTesseractOcr ? "SÍ" : "**NO (GAP CRÍTICO)**"}, **MuPDF WASM**=${caps.hasMuPdfWasm ? "SÍ" : "NO"}`);
  lines.push(`- Compresión por peso exacto (\`<200KB / <1MB / <2MB\`): **${caps.hasTargetSizeCompression ? "SÍ" : "FALTA (Oportunidad #1 en Comprimir PDF)"}** | Extensión Chrome propia: **${caps.hasChromeExtension ? "SÍ" : "FALTA (Moat directo + backlink)"}**`);
  lines.push("");
  lines.push("### Herramientas faltantes con mayor score de mercado:");
  for (const gap of (gapAnalysis.missingFromYamp || []).slice(0, 10)) {
    lines.push(`- **[Score ${gap.opportunityScore}] ${gap.name}** (\`${gap.key}\`) — En **${gap.competitorCount}** rivales: ${gap.competitors.map((c) => c.name).join(", ")}`);
  }
  lines.push("");

  lines.push(`- Diff 24h: pageChanges=${diff.pageChanges?.length || 0}, sitemapChanges=${diff.sitemapChanges?.length || 0}, repoChanges=${diff.repoChanges?.length || 0}.`);
  return lines.join("\n");
}

export function buildBacklogMarkdown(snapshot, db, gapAnalysis, diff) {
  const lines = [];
  lines.push(`# YAMP — Backlog Vivo de Producto & SEO de Producto (${snapshot.date})`);
  lines.push(`Actualizado: ${snapshot.generatedAt} | Corridas acumuladas: ${db.runs}`);
  lines.push("");

  lines.push("## 0. Demanda de Mercado (Prominencia en Home/Menús de Rivales + Sitemaps)");
  for (const item of (gapAnalysis.marketDemandRanking || []).slice(0, 15)) {
    const status = item.coveredByYamp ? `EN YAMP (\`${item.yampKeys.join(", ")}\`)` : "**FALTA EN YAMP**";
    lines.push(`- **[Demanda ${item.marketDemandScore}] ${item.name}** — ${status} | Home rivales: ${item.homepageHits} | Total rivales: ${item.competitorCount}`);
  }
  lines.push("");

  lines.push("## 1. Gaps Reales de Herramientas (Lo que tus rivales ofrecen y YAMP aún NO tiene)");
  for (const gap of (gapAnalysis.missingFromYamp || []).slice(0, 12)) {
    const compNames = gap.competitors.map((c) => `${c.name} (${c.matchCount})`).join(", ");
    lines.push(`- **[Score ${gap.opportunityScore}] ${gap.name}** (\`${gap.key}\`) — Presente en ${gap.competitorCount} rivales: ${compNames}`);
    if (gap.competitors[0]?.sampleUrl) {
      lines.push(`  - Referencia observada: ${gap.competitors[0].sampleUrl}`);
    }
  }
  lines.push("");

  lines.push("## 2. Cobertura YAMP y Puntos Ciegos de Telemetría GA4");
  const tel = snapshot.yampCatalog.telemetry || {};
  lines.push(
    `- Catálogo YAMP real (solo lectura): **${snapshot.yampCatalog.toolCount} herramientas** (+ ${snapshot.yampCatalog.nonToolCount} páginas generales en \`ROUTE_MAP\`) y **${snapshot.yampCatalog.blogCount} artículos** en \`postsData.json\`.`
  );
  lines.push(
    `- Tracking \`tool_started\` en código: **${tel.toolStartedCount || 0}/${snapshot.yampCatalog.toolCount}** herramientas instrumentadas. Sin evento \`tool_started\`: \`${(tel.missingToolStarted || []).slice(0, 14).join("`, `")}\`${(tel.missingToolStarted || []).length > 14 ? "…" : ""}`
  );
  lines.push("");

  lines.push("## 3. Demanda Real de Usuarios Técnicos (Top Feature Requests en GitHub)");
  const topIssues = Object.values(db.issuesById || {})
    .sort((a, b) => (b.reactions + b.comments) - (a.reactions + a.comments))
    .slice(0, 12);
  for (const iss of topIssues) {
    lines.push(`- \`${iss.repo}\` (#${iss.number} | 👍 ${iss.reactions}, 💬 ${iss.comments}): **${iss.title}** — ${iss.url}`);
  }
  lines.push("");

  lines.push("## 4. Cobertura SEO por Clúster (Rivales vs YAMP)");
  for (const [cluster, info] of Object.entries(gapAnalysis.seoKeywordClusters || {})) {
    const breakdown = Object.entries(info.byCompetitor).map(([k, v]) => `${k}:${v}`).join(", ");
    lines.push(`- \`${cluster}\`: **${info.totalUrls} URLs** en rivales (${breakdown})`);
  }
  lines.push("");

  lines.push("## 5. Diff Últimas 24 h");
  if (!diff.hasBaseline) {
    lines.push(`- ${diff.note}`);
  } else {
    lines.push(`- Comparado vs \`${diff.comparedAgainst}\`: ${diff.pageChanges.length} cambios en páginas/pricing, ${diff.sitemapChanges.length} cambios de sitemap, ${diff.repoChanges.length} cambios en repositorios.`);
  }

  return lines.join("\n");
}
