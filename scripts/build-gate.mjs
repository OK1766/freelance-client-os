#!/usr/bin/env node
/**
 * CI gate for static GitHub Pages site (freelance.beeseenbyai.com).
 * - parse5 every *.html in repo root
 * - JSON.parse inline JSON-LD / JSON scripts and every *.json file
 * - internal href/src targets must exist on disk (GitHub Pages resolution)
 * - CNAME must be freelance.beeseenbyai.com
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "parse5";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CNAME_EXPECTED = "freelance.beeseenbyai.com";

const EXTERNAL_PREFIX = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i;

function attr(node, name) {
  if (!node.attrs) return undefined;
  const a = node.attrs.find((x) => x.name === name);
  return a?.value;
}

function walk(node, visit) {
  visit(node);
  for (const child of node.childNodes ?? []) walk(child, visit);
}

function sitePathExists(urlPath) {
  let p = decodeURIComponent(urlPath.split("?")[0].split("#")[0]);
  if (p.startsWith("/")) p = p.slice(1);
  if (p === "") p = "index.html";

  const candidates = [];
  candidates.push(p);
  if (!path.posix.basename(p).includes(".")) candidates.push(`${p}.html`);
  if (!p.endsWith("/index.html")) candidates.push(path.posix.join(p, "index.html"));

  for (const rel of new Set(candidates)) {
    const abs = path.join(ROOT, rel);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return true;
  }
  return false;
}

function resolveInternalTarget(href, htmlDir) {
  const raw = href.trim();
  const pathPart = raw.split("?")[0].split("#")[0];
  if (!pathPart || pathPart === "#") return null;

  let sitePath;
  if (pathPart.startsWith("/")) {
    sitePath = pathPart;
  } else {
    const joined = path.posix.normalize(path.posix.join(path.relative(ROOT, htmlDir), pathPart));
    sitePath = `/${joined}`;
  }
  return sitePath;
}

function rootHtmlFiles() {
  return fs
    .readdirSync(ROOT, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith(".html"))
    .map((d) => path.join(ROOT, d.name))
    .sort();
}

function jsonFiles() {
  const out = [];
  function scan(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name === ".git" || ent.name === "node_modules") continue;
      const abs = path.join(dir, ent.name);
      if (ent.isDirectory()) scan(abs);
      else if (ent.name.endsWith(".json")) out.push(abs);
    }
  }
  scan(ROOT);
  return out.sort();
}

const errors = [];

function checkCname() {
  const cnamePath = path.join(ROOT, "CNAME");
  if (!fs.existsSync(cnamePath)) {
    errors.push("CNAME: file missing");
    return;
  }
  const text = fs.readFileSync(cnamePath, "utf8").trim();
  if (text !== CNAME_EXPECTED) {
    errors.push(`CNAME: expected exactly "${CNAME_EXPECTED}", got "${text}"`);
  }
}

function checkRootHtml() {
  const files = rootHtmlFiles();
  assert.ok(files.length > 0, "expected at least one root *.html");
  for (const file of files) {
    const rel = path.relative(ROOT, file);
    const htmlDir = path.dirname(file);
    let doc;
    try {
      doc = parse(fs.readFileSync(file, "utf8"));
    } catch (e) {
      errors.push(`${rel}: HTML parse error: ${e instanceof Error ? e.message : String(e)}`);
      continue;
    }

    walk(doc, (node) => {
      if (node.nodeName === "script") {
        const type = (attr(node, "type") ?? "").toLowerCase();
        const isJsonScript =
          type === "application/ld+json" ||
          type === "application/json" ||
          type.endsWith("+json");
        if (!isJsonScript) return;
        const text = (node.childNodes ?? [])
          .filter((n) => n.nodeName === "#text")
          .map((n) => n.value)
          .join("")
          .trim();
        if (!text) return;
        try {
          JSON.parse(text);
        } catch (e) {
          errors.push(
            `${rel}: inline JSON parse error (${type || "json"}): ${e instanceof Error ? e.message : String(e)}`
          );
        }
        return;
      }

      for (const name of ["href", "src"]) {
        const val = attr(node, name);
        if (!val || !isInternalHref(val)) continue;
        const sitePath = resolveInternalTarget(val, htmlDir);
        if (!sitePath || !sitePathExists(sitePath)) {
          errors.push(`${rel}: broken internal ${name} "${val}" (resolved ${sitePath ?? "?"})`);
        }
      }
    });
  }
}

function isInternalHref(href) {
  const h = href.trim();
  if (!h || h.startsWith("#")) return false;
  return !EXTERNAL_PREFIX.test(h);
}

function checkJsonFiles() {
  for (const file of jsonFiles()) {
    const rel = path.relative(ROOT, file);
    try {
      JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (e) {
      errors.push(`${rel}: JSON.parse failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

checkCname();
checkRootHtml();
checkJsonFiles();

if (errors.length) {
  console.error("BUILD GATE FAILED:");
  for (const err of errors) console.error(" -", err);
  process.exit(1);
}

console.log(
  JSON.stringify(
    {
      ok: true,
      rootHtml: rootHtmlFiles().map((f) => path.relative(ROOT, f)),
      jsonFiles: jsonFiles().map((f) => path.relative(ROOT, f)),
      cname: CNAME_EXPECTED,
    },
    null,
    2
  )
);