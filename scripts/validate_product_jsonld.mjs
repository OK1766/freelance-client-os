#!/usr/bin/env node
/**
 * Validate Product JSON-LD on the Freelance Client OS landing page (static index.html).
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseHTML } from "linkedom";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(join(root, "index.html"), "utf8");
const { document } = parseHTML(html);
const scripts = [...document.querySelectorAll('script[type="application/ld+json"]')];
let product;
for (const el of scripts) {
  const data = JSON.parse(el.textContent.trim());
  if (data["@type"] === "Product") product = data;
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

assert(product, "Product JSON-LD block missing");
assert(product.image?.length && String(product.image[0]).startsWith("https://freelance.beeseenbyai.com/"), "product image on freelance host");
const offer = product.offers;
assert(offer.priceValidUntil, "offers.priceValidUntil");
assert(offer.validFrom, "offers.validFrom");
assert(offer.hasMerchantReturnPolicy?.returnPolicyUrl?.includes("/refund"), "returnPolicyUrl");
assert(String(offer.shippingDetails?.shippingRate?.value) === "0", "shipping rate 0");
assert(!product.aggregateRating && !product.review, "no fabricated reviews");

console.log(JSON.stringify({ ok: true, product: product.name, image: product.image[0] }, null, 2));