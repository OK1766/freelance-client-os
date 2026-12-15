#!/usr/bin/env node
/**
 * Assert Product JSON-LD on index.html matches refund.html (case-by-case refunds).
 * Run: node scripts/ci_product_jsonld.mjs
 * Self-tests verify misleading return-window markups fail.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseHTML } from "linkedom";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ORIGIN = "https://freelance.beeseenbyai.com";
const REFUND_LINK = ORIGIN + "/refund";

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function refundPageText(html) {
  const { document } = parseHTML(html);
  const wrap = document.querySelector(".wrap");
  assert(wrap, "refund.html must include .wrap");
  return wrap.textContent.replace(/\s+/g, " ").trim();
}

function parseProductJsonLd(html) {
  const { document } = parseHTML(html);
  const blocks = [...document.querySelectorAll('script[type="application/ld+json"]')].map((el) =>
    el.textContent.trim(),
  );
  assert(blocks.length, "No JSON-LD blocks on index.html");
  for (const raw of blocks) {
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      throw new Error(`Invalid JSON-LD: ${e.message}`);
    }
    if (data && data["@type"] === "Product") return data;
  }
  throw new Error("No Product JSON-LD on index.html");
}

function refundPageOffersRefundPaths(refundText) {
  return (
    /refund the \$39 in full/i.test(refundText) ||
    /within 7 days of purchase/i.test(refundText) ||
    /we (?:will )?refund/i.test(refundText)
  );
}

function refundPageIsDiscretionary(refundText) {
  return (
    /consider those requests individually/i.test(refundText) ||
    /consider these requests one by one/i.test(refundText) ||
    /case[- ]by[- ]case/i.test(refundText) ||
    /not automatic/i.test(refundText)
  );
}

const NOT_PERMITTED_CATEGORY = /MerchantReturnNotPermitted$/;
const FINITE_WINDOW_CATEGORY = /MerchantReturnFiniteReturnWindow$/;

/**
 * @param {string} refundText plain text of refund policy page
 * @param {Record<string, unknown>} rp hasMerchantReturnPolicy object
 */
function assertRefundPolicyMarkup(refundText, rp) {
  assert(rp && rp["@type"] === "MerchantReturnPolicy", "hasMerchantReturnPolicy @type");

  assert(rp.merchantReturnLink === REFUND_LINK, `merchantReturnLink must be exactly ${REFUND_LINK}`);
  assert(!rp.returnPolicyUrl, "use merchantReturnLink only, not returnPolicyUrl");
  assert(!rp.returnFees, "do not claim returnFees in structured data");
  assert(!rp.returnMethod, "do not claim returnMethod in structured data");

  const cat = String(rp.returnPolicyCategory || "");
  if (FINITE_WINDOW_CATEGORY.test(cat)) {
    assert(false, `returnPolicyCategory (${cat}) claims a fixed return window; use link-only markup`);
  }
  if (rp.merchantReturnDays != null && rp.merchantReturnDays !== "") {
    assert(false, `merchantReturnDays (${rp.merchantReturnDays}) claims a fixed return window`);
  }

  if (refundPageOffersRefundPaths(refundText)) {
    assert(
      !cat || !NOT_PERMITTED_CATEGORY.test(cat),
      "MerchantReturnNotPermitted contradicts /refund, which offers refund paths",
    );
  }

  if (refundPageIsDiscretionary(refundText)) {
    if (cat) {
      assert(
        false,
        `returnPolicyCategory (${cat}) contradicts case-by-case / not-automatic /refund; use link-only markup`,
      );
    }
  }

  const allowed = new Set(["@type", "applicableCountry", "merchantReturnLink"]);
  const extra = Object.keys(rp).filter((k) => !allowed.has(k));
  assert(!extra.length, `unexpected return policy fields: ${extra.join(", ")}`);
  assert(rp.applicableCountry === "US", "applicableCountry US");
}

function assertOfferBasics(product) {
  assert(product["@context"] === "https://schema.org", "Product @context");
  assert(product.name === "Freelance Client OS", "Product name");
  const images = Array.isArray(product.image) ? product.image : product.image ? [product.image] : [];
  assert(
    images.some((u) => String(u).startsWith("https://freelance.beeseenbyai.com/")),
    "Product image must be on freelance.beeseenbyai.com",
  );
  const offer = product.offers;
  assert(offer && offer["@type"] === "Offer", "offers @type Offer");
  assert(offer.price === "39" && offer.priceCurrency === "USD", "offer price");
  assert(offer.validFrom, "offers.validFrom");
  assert(offer.priceValidUntil, "offers.priceValidUntil");
  const validUntil = new Date(String(offer.priceValidUntil));
  assert(!Number.isNaN(validUntil.getTime()), "offers.priceValidUntil must be a parseable date");
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  assert(validUntil >= today, "offers.priceValidUntil must not be in the past");
  assert(offer.availability, "offers.availability must be present");
  assert(String(offer.availability).includes("schema.org/"), "offers.availability must be a schema.org URL");
  const ship = offer.shippingDetails;
  assert(ship && ship["@type"] === "OfferShippingDetails", "shippingDetails");
  assert(String(ship.shippingRate?.value) === "0", "digital shipping rate 0");
  assert(!product.aggregateRating && !product.review, "must not fabricate reviews or ratings");
  return offer;
}

function runSelftest(refundText) {
  const base = { "@type": "MerchantReturnPolicy", applicableCountry: "US", merchantReturnLink: REFUND_LINK };
  const cases = [
    {
      name: "old 7-day finite window",
      rp: {
        ...base,
        returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
        merchantReturnDays: 7,
      },
    },
    {
      name: "MerchantReturnNotPermitted",
      rp: { ...base, returnPolicyCategory: "https://schema.org/MerchantReturnNotPermitted" },
    },
    {
      name: "FiniteReturnWindow without merchantReturnDays",
      rp: { ...base, returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow" },
    },
    {
      name: "wrong merchantReturnLink",
      rp: { ...base, merchantReturnLink: "https://freelance.beeseenbyai.com/terms" },
    },
    {
      name: "returnPolicyUrl instead of merchantReturnLink",
      rp: {
        "@type": "MerchantReturnPolicy",
        applicableCountry: "US",
        returnPolicyUrl: REFUND_LINK,
      },
    },
  ];

  for (const { name, rp } of cases) {
    let failed = false;
    try {
      assertRefundPolicyMarkup(refundText, rp);
    } catch {
      failed = true;
    }
    assert(failed, `selftest expected failure for: ${name}`);
  }
  assertRefundPolicyMarkup(refundText, base);
  console.log(JSON.stringify({ ok: true, ci_product_jsonld_selftest: { cases: cases.length, refundLink: REFUND_LINK } }));
}

function runOfferMutationSelftest(product, refundText) {
  const offer = product.offers;
  const mutations = [
    {
      name: "priceValidUntil in the past",
      patch: (o) => {
        o.priceValidUntil = "2020-01-01";
      },
    },
    {
      name: "missing availability",
      patch: (o) => {
        delete o.availability;
      },
    },
  ];
  for (const { name, patch } of mutations) {
    const clone = structuredClone(product);
    patch(clone.offers);
    let failed = false;
    try {
      assertOfferBasics(clone);
    } catch {
      failed = true;
    }
    assert(failed, `selftest expected failure for offer mutation: ${name}`);
  }
  assertOfferBasics(product);
  assertRefundPolicyMarkup(refundText, offer.hasMerchantReturnPolicy);
}

const refundHtml = readFileSync(join(root, "refund.html"), "utf8");
const refundText = refundPageText(refundHtml);
assert(refundPageOffersRefundPaths(refundText), "refund fixture must describe refund paths");
assert(refundPageIsDiscretionary(refundText), "refund fixture must describe discretionary refunds");

try {
  runSelftest(refundText);
} catch (e) {
  console.error("ci_product_jsonld selftest failed:", e.message || e);
  process.exit(1);
}

const indexHtml = readFileSync(join(root, "index.html"), "utf8");
const product = parseProductJsonLd(indexHtml);

try {
  runOfferMutationSelftest(product, refundText);
} catch (e) {
  console.error("ci_product_jsonld failed:", e.message || e);
  process.exit(1);
}

console.log(
  JSON.stringify(
    {
      ok: true,
      ci_product_jsonld: {
        product: "Freelance Client OS",
        validFrom: product.offers.validFrom,
        priceValidUntil: product.offers.priceValidUntil,
        hasMerchantReturnPolicy: product.offers.hasMerchantReturnPolicy,
      },
    },
    null,
    2,
  ),
);