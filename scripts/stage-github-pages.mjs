#!/usr/bin/env node
/**
 * Stage a GitHub Pages artifact directory mirroring the legacy branch publish
 * (public site files only) and verify every live URL path resolves in the staging dir.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const ORIGIN = "https://freelance.beeseenbyai.com";
const STAGING = process.env.PAGES_STAGING_DIR
  ? path.resolve(process.env.PAGES_STAGING_DIR)
  : path.join(ROOT, "_site");

/** Top-level / single-segment paths excluded from the public artifact (repo tooling). */
const EXCLUDE_TOP = new Set([
  ".git",
  ".github",
  "scripts",
  "node_modules",
  "_site",
  "README.md",
  ".gitignore",
]);

function shouldPublishRelative(relPosix) {
  if (!relPosix || relPosix.startsWith(".")) return false;
  const top = relPosix.split("/")[0];
  if (EXCLUDE_TOP.has(top)) return false;
  if (relPosix.startsWith("drafts/")) return false;
  return true;
}

function walkPublishableFiles(dir = ROOT, rel = "") {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const relPosix = rel ? `${rel}/${ent.name}` : ent.name;
    if (!shouldPublishRelative(relPosix)) continue;
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkPublishableFiles(abs, relPosix));
    else if (ent.isFile()) out.push(relPosix);
  }
  return out.sort();
}

function copyFile(relPosix) {
  const src = path.join(ROOT, relPosix);
  const dest = path.join(STAGING, relPosix);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

function artifactPathExists(urlPath) {
  let p = decodeURIComponent(urlPath.split("?")[0].split("#")[0]);
  if (p.startsWith("/")) p = p.slice(1);
  if (p === "") p = "index.html";

  const candidates = new Set([p]);
  if (!path.posix.basename(p).includes(".")) candidates.add(`${p}.html`);
  if (!p.endsWith("/index.html")) candidates.add(path.posix.join(p, "index.html"));

  for (const rel of candidates) {
    const abs = path.join(STAGING, rel);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return true;
  }
  return false;
}

function sitemapLocPaths() {
  const xml = fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8");
  const locs = [...xml.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/g)].map((m) => m[1].trim());
  const paths = [];
  for (const loc of locs) {
    if (!loc.startsWith(ORIGIN)) {
      throw new Error(`sitemap loc not on ${ORIGIN}: ${loc}`);
    }
    paths.push(loc.slice(ORIGIN.length) || "/");
  }
  return paths;
}

function canonicalAndAssetPaths() {
  const paths = new Set();
  for (const rel of walkPublishableFiles()) {
    if (rel.endsWith(".html")) {
      const html = fs.readFileSync(path.join(ROOT, rel), "utf8");
      for (const m of html.matchAll(
        /(?:rel="canonical"|property="og:url")\s+content="(https:\/\/freelance\.beeseenbyai\.com[^"]*)"/g
      )) {
        const u = m[1];
        paths.add(u.slice(ORIGIN.length) || "/");
      }
      for (const m of html.matchAll(/property="og:image"\s+content="(https:\/\/freelance\.beeseenbyai\.com\/[^"]+)"/g)) {
        paths.add(m[1].slice(ORIGIN.length));
      }
    }
    if (rel === "robots.txt") paths.add("/robots.txt");
    if (rel === "sitemap.xml") paths.add("/sitemap.xml");
    if (rel === "product-og.png") paths.add("/product-og.png");
    if (rel === "CNAME") paths.add("/CNAME");
    if (rel.startsWith("lead-magnet/")) paths.add(`/${rel}`);
    if (rel === "llms.txt") paths.add("/llms.txt");
    if (rel === "llms-full.txt") paths.add("/llms-full.txt");
    if (/^[a-f0-9]{32}\.txt$/.test(rel)) paths.add(`/${rel}`);
  }
  return [...paths].sort();
}

function requiredLivePaths() {
  const required = new Set([...sitemapLocPaths(), ...canonicalAndAssetPaths()]);
  return [...required].sort();
}

function stageSite() {
  if (fs.existsSync(STAGING)) fs.rmSync(STAGING, { recursive: true, force: true });
  fs.mkdirSync(STAGING, { recursive: true });
  const files = walkPublishableFiles();
  for (const rel of files) copyFile(rel);
  return files;
}

function verifyLivePaths() {
  const missing = [];
  for (const urlPath of requiredLivePaths()) {
    if (!artifactPathExists(urlPath)) missing.push(urlPath);
  }
  return missing;
}

const files = stageSite();
const missing = verifyLivePaths();

console.log(`Staged ${files.length} files under ${STAGING}`);
console.log("Publishable files:");
for (const f of files) console.log(`  ${f}`);

if (missing.length) {
  console.error("LIVE URL PATH CHECK FAILED (missing in artifact):");
  for (const p of missing) console.error(`  ${p}`);
  process.exit(1);
}

console.log(`All ${requiredLivePaths().length} required live URL paths resolve in the artifact.`);