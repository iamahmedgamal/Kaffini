// Kaffini live-price catalog architecture (lane A).
//
// Purpose: turn continuously refreshed seller price snapshots — rows in the
// data/extracted-prices.json shape ({seller, ingredient, productName,
// priceEgp, pack, sourceUrl, sourceType, observedAt, validFrom, validTo,
// note, extractedAt}, optionally extended with availability/stockPacks) —
// into one canonical, immutable catalog:
//
//   canonical ingredient -> seller products/packs, with availability,
//   unit-normalized pack sizes (kg / L / piece), unit prices, stale
//   demotion past a TTL, and seller + source + observed date preserved on
//   every product. On top of that: per-ingredient cheaper/expensive ranking
//   and a cheapest-basket comparison (split across sellers vs the best
//   single seller), plus an adapter to the engine's store/offer shape.
//
// Honesty rules (same contract as src/price-extract.mjs):
// - No price is ever invented, interpolated or carried forward as "live".
//   A product is only ever the row that was observed, with its sourceUrl
//   and observedAt attached. Missing coverage is reported as missing.
// - Rows without seller/ingredient/price/source/date are rejected with
//   reasons, never silently dropped or repaired.
// - Availability absent from a row stays 'unknown'; it is never upgraded to
//   'available'. Callers choose whether unknown availability may compete
//   (availabilityPolicy), and every line keeps the flag visible.
// - Stale rows (older than the TTL, or past validTo) are demoted, not
//   deleted: they rank after every fresh row and can only be selected as
//   an explicitly flagged fallback (allowStale), so the UI can label them
//   «سعر قديم — اتأكد من المتجر / old price».
// - A newer observation of the same seller product supersedes the older
//   one (continuous refresh accumulates snapshots; the catalog keeps the
//   latest current and marks the rest superseded, still inspectable).
// - Pack dimensions never mix: grams, millilitres and pieces are separate
//   dimensions. Tea by the bag does not compete with tea by the gram, and
//   a need in pieces is never filled from a pack sold by weight.
//
// Money is integer piasters internally (1 EGP = 100 piasters), matching
// src/engine.mjs; EGP figures are derived for display. Ranking compares
// unit prices by cross-multiplication, not rounded floats.
//
// Scale: building is one pass over rows plus a sort per ingredient/seller,
// so 500 recipes / 1000+ products stay trivial. Basket comparison reuses a
// cached per-ingredient index (WeakMap keyed by the frozen catalog), so
// repeated baskets over the same snapshot do not rescan every product.
//
// Internal helpers are pc-prefixed because scripts/build-demo.mjs
// concatenates modules into one scope when a module is wired into the demo.

import { STALE_DAYS } from './price-extract.mjs';

export const PRICE_CATALOG_SCHEMA_VERSION = 'kaffini-price-catalog-0.1';
// Default stale TTL: same 30 days as price-extract.mjs, overridable per build.
export const PRICE_CATALOG_TTL_DAYS = STALE_DAYS;

// Observed ingredient-name drift between extraction rows and the recipe
// catalog (data/recipes.json ids), plus obvious spelling variants. This map
// is deliberately small: distinct products (chicken vs chicken_breast) are
// never merged here. Extend per build via options.aliases, not by guessing.
export const INGREDIENT_ALIASES = Object.freeze({
  cooking_oil: 'oil',
  vegetable_oil: 'oil',
  eggs: 'egg',
  fava_beans: 'fava',
  fava_bean: 'fava',
  ground_meat: 'minced_meat',
});

// Canonical dimension for ingredients whose packs may carry two dimensions
// at once (eggs sold as "30 pieces, 1800 g" are counted, not weighed).
// options.ingredientUnits ({egg: 'unit', oil: 'ml', rice: 'g', ...}, e.g.
// derived from data/recipes.json) overrides and extends this.
const pcDefaultDimensions = new Map([
  ['egg', 'count'],
  ['bread', 'count'],
  ['chicken', 'mass'],
]);

const pcDayMs = 86_400_000;
const pcMaxPriceEgp = 1_000_000; // engine piasters cap is 100_000_000
const pcMaxBaseAmount = 1_000_000; // 1 tonne / 1000 L / 1e6 pieces per pack

const pcFail = (code) => {
  const error = new TypeError(code);
  error.code = code;
  throw error;
};
const pcIsRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
// Locale-independent ordering (host/ICU dependent localeCompare is banned
// in this codebase; see engine.mjs compareCodePoints).
const pcCompareText = (a, b) => {
  const x = [...String(a)];
  const y = [...String(b)];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i].codePointAt(0) - y[i].codePointAt(0);
    if (d) return d;
  }
  return x.length - y.length;
};
const pcRound2 = (n) => Math.round(n * 100) / 100;
const pcEgp = (piasters) => piasters / 100;

// Strict calendar date (YYYY-MM-DD, optionally followed by an ISO time part
// whose literal date part is taken; extraction rows are date-only).
// Returns UTC ms or null; never Date.parse-guesses.
function pcDateMs(value) {
  if (typeof value !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[Tt ].*)?$/.exec(value.trim());
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const d = new Date(ms);
  if (d.getUTCFullYear() !== Number(m[1]) || d.getUTCMonth() !== Number(m[2]) - 1
    || d.getUTCDate() !== Number(m[3])) return null;
  return ms;
}
const pcIsoDate = (ms) => new Date(ms).toISOString().slice(0, 10);

// ---------------------------------------------------------------------------
// Canonical ingredient ids
// ---------------------------------------------------------------------------

function pcNormalizeIngredientToken(raw) {
  return String(raw)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-]+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
}

// 'fava beans' -> 'fava', 'cooking_oil' -> 'oil', 'eggs' -> 'egg'.
// Unknown ingredients keep their normalized id (the catalog is extensible
// past today's 46 recipe ingredients); returns null when nothing usable
// remains (e.g. a purely Arabic label with no alias supplied for it).
export function canonicalIngredientId(raw, aliases) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const extra = pcIsRecord(aliases) ? aliases : null;
  // Own-property lookups only: aliases['constructor'] must not resolve to
  // the inherited Object constructor.
  if (extra && Object.hasOwn(extra, raw) && typeof extra[raw] === 'string') {
    return pcNormalizeIngredientToken(extra[raw]) || null;
  }
  const token = pcNormalizeIngredientToken(raw);
  if (!token) return null;
  if (extra && Object.hasOwn(extra, token) && typeof extra[token] === 'string') {
    return pcNormalizeIngredientToken(extra[token]) || null;
  }
  return Object.hasOwn(INGREDIENT_ALIASES, token) ? INGREDIENT_ALIASES[token] : token;
}

// ---------------------------------------------------------------------------
// Pack parsing: free-text pack -> normalized kg / L / piece
// ---------------------------------------------------------------------------

// [unit token, dimension, base units per token unit]
// Base units: mass = g, volume = ml, count = piece.
const pcUnitTable = [
  ['kilograms', 'mass', 1000], ['kilogram', 'mass', 1000], ['kg', 'mass', 1000],
  ['كيلوجرام', 'mass', 1000], ['كيلو جرام', 'mass', 1000], ['كيلو', 'mass', 1000],
  ['كجم', 'mass', 1000], ['كغ', 'mass', 1000],
  ['grams', 'mass', 1], ['gram', 'mass', 1], ['gm', 'mass', 1], ['g', 'mass', 1],
  ['جرام', 'mass', 1], ['غرام', 'mass', 1], ['جم', 'mass', 1],
  ['milliliters', 'volume', 1], ['millilitres', 'volume', 1],
  ['milliliter', 'volume', 1], ['millilitre', 'volume', 1], ['ml', 'volume', 1],
  ['ملليلتر', 'volume', 1], ['مليلتر', 'volume', 1], ['مل', 'volume', 1],
  ['liters', 'volume', 1000], ['litres', 'volume', 1000],
  ['liter', 'volume', 1000], ['litre', 'volume', 1000], ['l', 'volume', 1000],
  ['لتر', 'volume', 1000], ['ليتر', 'volume', 1000],
  ['pieces', 'count', 1], ['piece', 'count', 1], ['pcs', 'count', 1], ['pc', 'count', 1],
  ['units', 'count', 1], ['unit', 'count', 1], ['eggs', 'count', 1], ['egg', 'count', 1],
  ['bags', 'count', 1], ['bag', 'count', 1],
  ['بيضات', 'count', 1], ['بيضة', 'count', 1], ['قطعة', 'count', 1], ['قطع', 'count', 1],
  ['حبة', 'count', 1],
  // Single-letter Arabic abbreviations last: ك = kilo, غ = gram. The
  // not-a-letter lookahead in the regex keeps them from eating real words.
  ['ك', 'mass', 1000], ['غ', 'mass', 1],
];
const pcUnitByToken = new Map(pcUnitTable.map(([token, dimension, factor]) => [token, { dimension, factor }]));
const pcUnitAlternation = pcUnitTable
  .map(([token]) => token.replace(/ /g, '\\s+'))
  .join('|');
// amount[-amount] unit, with an optional filler word for "100 tea bags".
const pcAmountUnitRe = new RegExp(
  String.raw`(\d+(?:\.\d+)?)(?:\s*[-/]\s*(\d+(?:\.\d+)?))?\s*(?:tea\s+)?(${pcUnitAlternation})(?![a-z\p{L}])`,
  'gu',
);

function pcNormalizePackText(pack) {
  return String(pack)
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, '.')
    .replace(/٬/g, '')
    .replace(/[×✕]/g, 'x')
    .replace(/[–—]/g, '-')
    // Decimal comma only when it cannot be a list separator: "1,5 kg".
    .replace(/(\d),(\d{1,2})(?=\s*(?:kg|g|l|ml|كجم|كيلو|جرام|جم|لتر|مل)\b)/gi, '$1.$2')
    .toLowerCase()
    .trim();
}

function pcFindAmounts(text) {
  const found = [];
  pcAmountUnitRe.lastIndex = 0;
  let m;
  while ((m = pcAmountUnitRe.exec(text)) !== null) {
    const unit = pcUnitByToken.get(m[3].replace(/\s+/g, ' ')) ?? pcUnitByToken.get(m[3]);
    if (!unit) continue;
    const min = Number(m[1]);
    const max = m[2] === undefined ? min : Number(m[2]);
    if (!(min > 0) || !(max >= min)) continue;
    found.push({
      dimension: unit.dimension,
      baseMin: min * unit.factor,
      baseMax: max * unit.factor,
      isRange: m[2] !== undefined && max !== min,
      index: m.index,
    });
  }
  return found;
}

const pcDimensionMeta = {
  mass: { unit: 'kg', baseUnit: 'g', perBase: 1000 },
  volume: { unit: 'L', baseUnit: 'ml', perBase: 1000 },
  count: { unit: 'piece', baseUnit: 'piece', perBase: 1 },
};

// Parse a free-text pack ("5 كيلو", "700g x3", "1 kg (4 x 250 g)",
// "1100-1200 g", "30 بيضة 1800 جم", "100 tea bags") into a normalized size.
// Returns null when no amount+unit can be read ("bag, count not shown", null)
// — such products stay in the catalog but never compete on unit price.
//
// amount/baseAmount are the GUARANTEED minimum of a range (a 1100-1200 g
// chicken guarantees 1100 g); amountMax/baseAmountMax keep the top end and
// approximate flags the range. Unit price therefore never flatters a range.
// options.preferDimension picks the primary dimension when a pack states
// two ("30 pieces, 1000-1080g"); the other is kept as `secondary`.
export function parsePackSize(pack, options = {}) {
  if (typeof pack !== 'string' || !pack.trim()) return null;
  const raw = pack;
  let text = pcNormalizePackText(pack);
  if (/(^|\s)-\d/.test(text)) return null; // negative size is malformed, not 5 kg

  // Parenthetical breakdown: "1 kg (4 x 250 g)" states a total plus its
  // split; multiplying both would double-count. Keep the count, drop the
  // breakdown from amount detection unless it is the only amount present.
  let packCount = 1;
  let breakdown = null;
  const paren = /\(([^)]*)\)/.exec(text);
  if (paren) {
    const inner = /(\d+)\s*x\s*/.exec(paren[1]);
    if (inner) breakdown = Number(inner[1]);
    const outside = (text.slice(0, paren.index) + ' ' + text.slice(paren.index + paren[0].length)).trim();
    if (pcFindAmounts(outside).length) {
      text = outside;
      if (breakdown) packCount = breakdown;
    } else {
      text = paren[1];
    }
  }

  // Multi-pack multipliers: "4 x 250 g" and "700g x3" (not the breakdown
  // case above, where the stated total already includes the split).
  let multiplier = 1;
  if (packCount === 1) {
    const lead = /^(\d+)\s*x\s*/.exec(text);
    const trail = /\bx\s*(\d+)\s*(?:pieces?|pcs?|قطع|قطعة)?\s*$/.exec(text);
    if (lead && Number(lead[1]) > 0) {
      multiplier = Number(lead[1]);
      packCount = multiplier;
      text = text.slice(lead[0].length);
    } else if (trail && Number(trail[1]) > 0 && pcFindAmounts(text.slice(0, trail.index)).length) {
      multiplier = Number(trail[1]);
      packCount = multiplier;
      text = text.slice(0, trail.index);
    }
  }

  const amounts = pcFindAmounts(text);
  if (!amounts.length) return null;

  const prefer = options?.preferDimension;
  const order = prefer && pcDimensionMeta[prefer]
    ? [prefer, 'mass', 'volume', 'count']
    : ['mass', 'volume', 'count'];
  let primary = null;
  for (const dimension of order) {
    primary = amounts.find((a) => a.dimension === dimension) ?? null;
    if (primary) break;
  }
  const secondaryFound = amounts.find((a) => a !== primary && a.dimension !== primary.dimension) ?? null;

  const baseMin = primary.baseMin * multiplier;
  const baseMax = primary.baseMax * multiplier;
  if (!(baseMin > 0) || baseMax > pcMaxBaseAmount) return null;

  const qualifiers = [];
  for (const q of ['small', 'large', 'can', 'dry', 'frozen', 'fresh']) {
    if (new RegExp(`\\b${q}\\b`).test(text)) qualifiers.push(q);
  }
  const meta = pcDimensionMeta[primary.dimension];
  const clean = (n) => Math.round(n * 1e6) / 1e6;
  const shape = (found, mult) => {
    const m = pcDimensionMeta[found.dimension];
    return Object.freeze({
      dimension: found.dimension,
      unit: m.unit,
      amount: clean((found.baseMin * mult) / m.perBase),
      amountMax: clean((found.baseMax * mult) / m.perBase),
      baseUnit: m.baseUnit,
      baseAmount: clean(found.baseMin * mult),
      baseAmountMax: clean(found.baseMax * mult),
      isRange: found.isRange,
    });
  };
  return Object.freeze({
    raw,
    dimension: primary.dimension,
    unit: meta.unit,
    amount: clean(baseMin / meta.perBase),
    amountMax: clean(baseMax / meta.perBase),
    baseUnit: meta.baseUnit,
    baseAmount: clean(baseMin),
    baseAmountMax: clean(baseMax),
    isRange: primary.isRange,
    packCount,
    approximate: primary.isRange || qualifiers.includes('small') || qualifiers.includes('large'),
    // A "small" loaf is not the same piece as a regular loaf: size-qualified
    // packs are excluded from price competition unless the caller opts in
    // (allowSizeQualified), so they can never win "cheapest" by being less.
    sizeQualified: qualifiers.includes('small') || qualifiers.includes('large'),
    qualifier: qualifiers.length ? qualifiers.join(',') : null,
    secondary: secondaryFound ? shape(secondaryFound, multiplier) : null,
  });
}

// ---------------------------------------------------------------------------
// Availability + freshness
// ---------------------------------------------------------------------------

const pcAvailableWords = new Set(['available', 'in_stock', 'in stock', 'yes', 'true', 'متاح', 'متوفر']);
const pcUnavailableWords = new Set([
  'unavailable', 'out_of_stock', 'out of stock', 'sold_out', 'sold out', 'no', 'false',
  'غير متاح', 'غير متوفر', 'نفد',
]);

// Availability is only ever what the row states. stockPacks/stock (integer),
// available/inStock (boolean) and availability/status (word) are accepted
// so future extraction lanes can fill whichever the seller page exposes.
// Contradictions resolve to 'unavailable' and are flagged, never hidden.
export function normalizeAvailability(row) {
  const r = pcIsRecord(row) ? row : {};
  let stockPacks = null;
  for (const key of ['stockPacks', 'stock']) {
    if (Number.isSafeInteger(r[key]) && r[key] >= 0) { stockPacks = r[key]; break; }
  }
  let stated = null;
  for (const key of ['available', 'inStock']) {
    if (typeof r[key] === 'boolean') { stated = r[key] ? 'available' : 'unavailable'; break; }
  }
  if (!stated) {
    for (const key of ['availability', 'status']) {
      if (typeof r[key] !== 'string') continue;
      const word = r[key].trim().toLowerCase();
      if (pcAvailableWords.has(word)) { stated = 'available'; break; }
      if (pcUnavailableWords.has(word)) { stated = 'unavailable'; break; }
    }
  }
  const fromStock = stockPacks === null ? null : stockPacks > 0 ? 'available' : 'unavailable';
  const conflict = Boolean(stated && fromStock && stated !== fromStock);
  const availability = conflict
    ? 'unavailable'
    : stated ?? fromStock ?? 'unknown';
  return Object.freeze({ availability, stockPacks, conflict });
}

// Freshness against a TTL, with demotion reasons. Boundary semantics match
// price-extract.mjs: age == ttlDays is still fresh, validTo == today is
// still valid. A flyer whose validFrom is in the future is 'upcoming'
// (demoted: not buyable at that price yet), a future observedAt or an
// unreadable date is 'unknown' (demoted: cannot prove recency).
export function catalogFreshness(row, todayIso, ttlDays = PRICE_CATALOG_TTL_DAYS) {
  const today = pcDateMs(todayIso);
  const observed = pcDateMs(row?.observedAt);
  const reasons = [];
  if (today === null || observed === null) {
    return Object.freeze({
      freshness: 'unknown', ageDays: null, demoted: true,
      demotionReasons: Object.freeze(['unknown_date']),
    });
  }
  const ageDays = Math.floor((today - observed) / pcDayMs);
  const validFrom = pcDateMs(row?.validFrom);
  const validTo = pcDateMs(row?.validTo);
  if ((row?.validFrom != null && validFrom === null)
    || (row?.validTo != null && validTo === null)) reasons.push('unknown_validity');
  if (ageDays < 0) reasons.push('future_observed');
  if (validFrom !== null && validFrom > today) reasons.push('not_yet_valid');
  if (validTo !== null && validTo < today) reasons.push('expired_validity');
  if (ageDays > ttlDays) reasons.push('stale_ttl');
  let freshness = 'fresh';
  if (reasons.includes('future_observed') || reasons.includes('unknown_validity')) {
    freshness = 'unknown';
  }
  else if (reasons.includes('not_yet_valid')) freshness = 'upcoming';
  else if (reasons.length) freshness = 'stale';
  return Object.freeze({
    freshness,
    ageDays: ageDays < 0 ? null : ageDays,
    demoted: freshness !== 'fresh',
    demotionReasons: Object.freeze(reasons),
  });
}

// ---------------------------------------------------------------------------
// Catalog build
// ---------------------------------------------------------------------------

function pcSellerKey(seller) {
  return seller.trim().replace(/\s+/g, ' ').toLowerCase();
}

// Deterministic content id: same row content => same id regardless of input
// order, so refreshes diff cleanly. FNV-1a over the identity fields.
function pcProductId(parts) {
  const text = parts.join('\u0000');
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `pc_${hash.toString(36)}`;
}

// Display tier: fresh+available first, then fresh+unknown availability,
// stale, fresh-but-unavailable, and unprovable dates last. Within a tier,
// unit price decides (see pcCompareProducts).
function pcTier(p) {
  if (p.supersededBy) return 6;
  if (p.freshness === 'fresh') {
    if (p.availability === 'available') return 0;
    if (p.availability === 'unknown') return 1;
    return 3;
  }
  if (p.freshness === 'stale') return p.availability === 'unavailable' ? 4 : 2;
  return 5; // upcoming / unknown date
}

// Unit-price comparison by cross-multiplication (exact for integer base
// amounts, no rounded-float ordering). Unparsed packs sort last in a tier.
function pcCompareUnitPrice(a, b) {
  if (!a.pack && !b.pack) return 0;
  if (!a.pack) return 1;
  if (!b.pack) return -1;
  if (a.pack.dimension !== b.pack.dimension) {
    return pcCompareText(a.pack.dimension, b.pack.dimension);
  }
  const left = a.pricePiasters * b.pack.baseAmount;
  const right = b.pricePiasters * a.pack.baseAmount;
  if (left !== right) return left < right ? -1 : 1;
  return 0;
}

function pcCompareProducts(a, b) {
  const ageA = a.ageDays ?? Number.MAX_SAFE_INTEGER;
  const ageB = b.ageDays ?? Number.MAX_SAFE_INTEGER;
  return pcTier(a) - pcTier(b)
    || pcCompareUnitPrice(a, b)
    || (ageA === ageB ? 0 : ageA < ageB ? -1 : 1)
    || pcCompareText(a.seller, b.seller)
    || pcCompareText(a.productName ?? '', b.productName ?? '')
    || pcCompareText(a.id, b.id);
}

// Eligibility under a selection policy. Returns every reason a product may
// not compete, so uncovered-basket reporting can name the real blocker.
function pcIneligibility(p, policy) {
  const reasons = [];
  if (p.supersededBy) reasons.push('superseded');
  if (!p.pack) reasons.push('unparsed_pack');
  if (p.pack?.sizeQualified && !policy.allowSizeQualified) reasons.push('size_qualified');
  if (policy.dimension && p.pack && p.pack.dimension !== policy.dimension) {
    reasons.push('dimension_mismatch');
  }
  if (p.freshness === 'stale' && !policy.allowStale) reasons.push('stale');
  if (p.freshness === 'upcoming') reasons.push('not_yet_valid');
  if (p.freshness === 'unknown') reasons.push('unknown_freshness');
  if (p.availability === 'unavailable') reasons.push('unavailable');
  if (p.availability === 'unknown' && policy.availabilityPolicy === 'known-only') {
    reasons.push('unknown_availability');
  }
  if (policy.packsNeeded !== undefined && p.stockPacks !== null) {
    const packs = policy.packsNeeded(p);
    if (packs !== null && packs > p.stockPacks) reasons.push('insufficient_stock');
  }
  return reasons;
}

const pcDefaultPolicy = Object.freeze({
  allowStale: false, allowSizeQualified: false,
  availabilityPolicy: 'known-or-unknown', dimension: null,
});

function pcCheckPolicy(options) {
  const allowStale = options?.allowStale === true;
  const availabilityPolicy = options?.availabilityPolicy ?? 'known-or-unknown';
  if (!['known-or-unknown', 'known-only'].includes(availabilityPolicy)) {
    pcFail('invalid_availability_policy');
  }
  return {
    allowStale,
    allowSizeQualified: options?.allowSizeQualified === true,
    availabilityPolicy,
  };
}

// Build the immutable catalog snapshot from extracted rows (array) or the
// extracted-prices document ({prices: [...]}). options:
//   today            'YYYY-MM-DD' the snapshot is judged against (required
//                    for reproducibility; defaults to today UTC)
//   ttlDays          stale TTL in days (default 30, as price-extract.mjs)
//   aliases          extra ingredient aliases {rawOrToken: canonicalId}
//   ingredientUnits  {canonicalId: 'g'|'ml'|'unit'} from the recipe catalog;
//                    fixes each ingredient's pack dimension
//   catalogIngredientIds  ids known to the recipe catalog; products outside
//                    it are flagged inCatalog:false, never dropped
export function buildPriceCatalog(input, options = {}) {
  const rows = Array.isArray(input) ? input : pcIsRecord(input) ? input.prices : null;
  if (!Array.isArray(rows)) pcFail('invalid_price_rows');
  const today = options.today ?? new Date().toISOString().slice(0, 10);
  if (pcDateMs(today) === null) pcFail('invalid_today');
  const ttlDays = options.ttlDays ?? PRICE_CATALOG_TTL_DAYS;
  if (!Number.isSafeInteger(ttlDays) || ttlDays < 0 || ttlDays > 3650) pcFail('invalid_ttl_days');
  const aliases = pcIsRecord(options.aliases) ? { ...options.aliases } : {};
  const ingredientUnits = pcIsRecord(options.ingredientUnits) ? { ...options.ingredientUnits } : {};
  const catalogIds = Array.isArray(options.catalogIngredientIds)
    ? new Set(options.catalogIngredientIds) : null;

  const dimensionFor = (ingredient) => {
    const unit = Object.hasOwn(ingredientUnits, ingredient)
      ? ingredientUnits[ingredient] : undefined;
    if (unit === 'g' || unit === 'kg') return 'mass';
    if (unit === 'ml' || unit === 'l' || unit === 'L') return 'volume';
    if (unit === 'unit' || unit === 'piece') return 'count';
    return pcDefaultDimensions.get(ingredient) ?? null;
  };

  // Seller display name: one canonical spelling per seller key (the
  // codepoint-smallest variant, so input order cannot flip it).
  const sellerDisplay = new Map();
  for (const row of rows) {
    if (!pcIsRecord(row) || typeof row.seller !== 'string' || !row.seller.trim()) continue;
    const key = pcSellerKey(row.seller);
    const display = row.seller.trim().replace(/\s+/g, ' ');
    const current = sellerDisplay.get(key);
    if (!current || pcCompareText(display, current) < 0) sellerDisplay.set(key, display);
  }

  const rejected = [];
  const duplicates = [];
  const seenExact = new Map();
  const products = [];

  rows.forEach((row, index) => {
    const reasons = [];
    if (!pcIsRecord(row)) {
      rejected.push(Object.freeze({ index, reasons: Object.freeze(['not_a_row']), seller: null, ingredient: null }));
      return;
    }
    const seller = typeof row.seller === 'string' && row.seller.trim()
      ? sellerDisplay.get(pcSellerKey(row.seller)) : null;
    if (!seller) reasons.push('missing_seller');
    const ingredient = canonicalIngredientId(row.ingredient, aliases);
    if (!ingredient) reasons.push('missing_ingredient');
    const priceOk = typeof row.priceEgp === 'number' && Number.isFinite(row.priceEgp)
      && row.priceEgp > 0 && row.priceEgp <= pcMaxPriceEgp;
    if (!priceOk) reasons.push('invalid_price');
    const pricePiasters = priceOk ? Math.round(row.priceEgp * 100) : 0;
    if (priceOk && pricePiasters < 1) reasons.push('price_too_small');
    if (typeof row.sourceUrl !== 'string' || !row.sourceUrl.trim()) reasons.push('missing_source');
    if (pcDateMs(row.observedAt) === null) reasons.push('missing_observed_date');
    if (reasons.length) {
      rejected.push(Object.freeze({
        index,
        reasons: Object.freeze(reasons),
        seller: typeof row.seller === 'string' ? row.seller : null,
        ingredient: typeof row.ingredient === 'string' ? row.ingredient : null,
      }));
      return;
    }

    const productName = typeof row.productName === 'string' && row.productName.trim()
      ? row.productName.trim() : null;
    const packRaw = typeof row.pack === 'string' && row.pack.trim() ? row.pack.trim() : null;
    const exactKey = [seller, ingredient, productName ?? '', packRaw ?? '',
      pricePiasters, row.observedAt, row.sourceUrl].join('\u0000');
    if (seenExact.has(exactKey)) {
      duplicates.push(Object.freeze({ index, duplicateOf: seenExact.get(exactKey) }));
      return;
    }
    seenExact.set(exactKey, index);

    const pack = parsePackSize(packRaw, { preferDimension: dimensionFor(ingredient) });
    const { availability, stockPacks, conflict } = normalizeAvailability(row);
    const fresh = catalogFreshness(row, today, ttlDays);
    const unitPrice = pack ? Object.freeze({
      dimension: pack.dimension,
      per: pack.unit, // EGP per kg / per L / per piece
      egp: pcRound2((pricePiasters / 100) / pack.amount),
      piastersPerBaseUnit: pricePiasters / pack.baseAmount,
      approximate: pack.approximate,
    }) : null;

    products.push({
      id: pcProductId([seller, ingredient, productName ?? '', packRaw ?? '',
        String(pricePiasters), row.observedAt, row.sourceUrl]),
      ingredient,
      rawIngredient: row.ingredient,
      inCatalog: catalogIds ? catalogIds.has(ingredient) : null,
      seller,
      sellerKey: pcSellerKey(seller),
      productName,
      priceEgp: row.priceEgp,
      pricePiasters,
      packRaw,
      pack,
      unitPrice,
      availability,
      stockPacks,
      availabilityConflict: conflict,
      freshness: fresh.freshness,
      ageDays: fresh.ageDays,
      demoted: fresh.demoted,
      demotionReasons: [...fresh.demotionReasons],
      supersededBy: null,
      observedAt: row.observedAt,
      validFrom: typeof row.validFrom === 'string' ? row.validFrom : null,
      validTo: typeof row.validTo === 'string' ? row.validTo : null,
      extractedAt: typeof row.extractedAt === 'string' ? row.extractedAt : null,
      sourceUrl: row.sourceUrl,
      sourceType: typeof row.sourceType === 'string' ? row.sourceType : null,
      note: typeof row.note === 'string' && row.note ? row.note : null,
    });
  });

  // Id collisions (same content hash, different rows): suffix in a stable
  // order so ids stay unique without depending on input order.
  const idGroups = new Map();
  for (const p of products) {
    if (!idGroups.has(p.id)) idGroups.set(p.id, []);
    idGroups.get(p.id).push(p);
  }
  for (const group of idGroups.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => pcCompareText(
      [a.seller, a.ingredient, a.productName ?? '', a.packRaw ?? '', a.observedAt, a.sourceUrl].join('\u0000'),
      [b.seller, b.ingredient, b.productName ?? '', b.packRaw ?? '', b.observedAt, b.sourceUrl].join('\u0000'),
    ));
    group.forEach((p, i) => { if (i > 0) p.id = `${p.id}_${i + 1}`; });
  }

  // Supersede: same seller + ingredient + product + pack observed again —
  // the latest observation is current, earlier ones are demoted history.
  // Ties break deterministically (extractedAt, then price, then source).
  const identityGroups = new Map();
  for (const p of products) {
    const key = [p.sellerKey, p.ingredient,
      (p.productName ?? '').toLowerCase(), (p.packRaw ?? '').toLowerCase()].join('\u0000');
    if (!identityGroups.has(key)) identityGroups.set(key, []);
    identityGroups.get(key).push(p);
  }
  let supersededCount = 0;
  for (const group of identityGroups.values()) {
    if (group.length < 2) continue;
    const ranked = [...group].sort((a, b) =>
      pcCompareText(b.observedAt, a.observedAt)
      || pcCompareText(b.extractedAt ?? '', a.extractedAt ?? '')
      || a.pricePiasters - b.pricePiasters
      || pcCompareText(a.sourceUrl, b.sourceUrl)
      || pcCompareText(a.id, b.id));
    const current = ranked[0];
    for (const old of ranked.slice(1)) {
      old.supersededBy = current.id;
      old.demoted = true;
      if (!old.demotionReasons.includes('superseded')) old.demotionReasons.push('superseded');
      supersededCount++;
    }
  }

  for (const p of products) {
    p.demotionReasons = Object.freeze(p.demotionReasons);
    Object.freeze(p);
  }
  products.sort((a, b) =>
    pcCompareText(a.ingredient, b.ingredient) || pcCompareProducts(a, b));

  // --- ingredient index ---------------------------------------------------
  const byIngredientMap = new Map();
  for (const p of products) {
    if (!byIngredientMap.has(p.ingredient)) byIngredientMap.set(p.ingredient, []);
    byIngredientMap.get(p.ingredient).push(p);
  }
  const byIngredientEntries = [];
  for (const [ingredient, list] of [...byIngredientMap.entries()]
    .sort((a, b) => pcCompareText(a[0], b[0]))) {
    const sorted = [...list].sort(pcCompareProducts);
    const dimensions = [...new Set(list.filter((p) => p.pack).map((p) => p.pack.dimension))]
      .sort(pcCompareText);
    const cheapestByDimension = {};
    const mostExpensiveByDimension = {};
    const spreadByDimension = {};
    for (const dimension of dimensions) {
      // Cheapest means cheapest unit price among eligible offers — display
      // tier (available before unknown-availability) must not let a pricier
      // offer win. Fresh still outranks stale via eligibility + tier here.
      const eligible = sorted.filter((p) =>
        pcIneligibility(p, { ...pcDefaultPolicy, dimension }).length === 0)
        .sort((a, b) =>
          (a.freshness === 'fresh' ? 0 : 1) - (b.freshness === 'fresh' ? 0 : 1)
          || pcCompareUnitPrice(a, b) || pcCompareProducts(a, b));
      const cheapest = eligible[0] ?? null;
      const priciest = eligible.length ? eligible.at(-1) : null;
      cheapestByDimension[dimension] = cheapest;
      mostExpensiveByDimension[dimension] = priciest;
      spreadByDimension[dimension] = cheapest && priciest ? Object.freeze({
        cheapestUnitPriceEgp: cheapest.unitPrice.egp,
        mostExpensiveUnitPriceEgp: priciest.unitPrice.egp,
        per: cheapest.unitPrice.per,
        // How much more the priciest fresh offer costs per unit, as a ratio
        // of exact unit prices (1 = identical, 2 = double).
        ratio: pcRound2(
          (priciest.pricePiasters / priciest.pack.baseAmount)
          / (cheapest.pricePiasters / cheapest.pack.baseAmount)),
        pctAboveCheapest: pcRound2(100 * (
          (priciest.pricePiasters / priciest.pack.baseAmount)
          / (cheapest.pricePiasters / cheapest.pack.baseAmount) - 1)),
      }) : null;
    }
    // Best demoted (stale, not superseded/unavailable) offer per dimension:
    // the labelled «سعر قديم» fallback when nothing fresh exists.
    const cheapestStaleByDimension = {};
    for (const dimension of dimensions) {
      const stale = sorted.filter((p) => p.freshness === 'stale' && !p.supersededBy
        && p.pack?.dimension === dimension && !p.pack.sizeQualified
        && p.availability !== 'unavailable');
      cheapestStaleByDimension[dimension] = stale.length
        ? [...stale].sort(pcCompareUnitPrice)[0] : null;
    }
    const sellerRows = new Map();
    for (const p of list) {
      if (!sellerRows.has(p.seller)) {
        sellerRows.set(p.seller, {
          seller: p.seller, productCount: 0, freshCount: 0,
          staleCount: 0, unavailableCount: 0,
        });
      }
      const s = sellerRows.get(p.seller);
      s.productCount++;
      if (p.freshness === 'fresh' && !p.supersededBy) s.freshCount++;
      if (p.freshness === 'stale' && !p.supersededBy) s.staleCount++;
      if (p.availability === 'unavailable') s.unavailableCount++;
    }
    byIngredientEntries.push([ingredient, Object.freeze({
      ingredient,
      rawIngredients: Object.freeze([...new Set(list.map((p) => p.rawIngredient))]
        .sort(pcCompareText)),
      inCatalog: catalogIds ? catalogIds.has(ingredient) : null,
      dimensions: Object.freeze(dimensions),
      productCount: list.length,
      sellerCount: sellerRows.size,
      freshCount: list.filter((p) => p.freshness === 'fresh' && !p.supersededBy).length,
      staleCount: list.filter((p) => p.freshness === 'stale' && !p.supersededBy).length,
      unavailableCount: list.filter((p) => p.availability === 'unavailable').length,
      unknownAvailabilityCount: list.filter((p) => p.availability === 'unknown').length,
      cheapestByDimension: Object.freeze(cheapestByDimension),
      mostExpensiveByDimension: Object.freeze(mostExpensiveByDimension),
      cheapestStaleByDimension: Object.freeze(cheapestStaleByDimension),
      spreadByDimension: Object.freeze(spreadByDimension),
      sellers: Object.freeze([...sellerRows.values()]
        .sort((a, b) => pcCompareText(a.seller, b.seller))
        .map((s) => Object.freeze(s))),
      products: Object.freeze(sorted),
    })]);
  }
  const byIngredient = Object.fromEntries(byIngredientEntries);

  // --- seller index -------------------------------------------------------
  const bySellerMap = new Map();
  for (const p of products) {
    if (!bySellerMap.has(p.seller)) bySellerMap.set(p.seller, []);
    bySellerMap.get(p.seller).push(p);
  }
  const allIngredientIds = Object.keys(byIngredient).sort(pcCompareText);
  const bySellerEntries = [];
  for (const [seller, list] of [...bySellerMap.entries()]
    .sort((a, b) => pcCompareText(a[0], b[0]))) {
    const ingredientIds = [...new Set(list.map((p) => p.ingredient))].sort(pcCompareText);
    const freshIngredientIds = [...new Set(list
      .filter((p) => p.freshness === 'fresh' && !p.supersededBy
        && p.availability !== 'unavailable')
      .map((p) => p.ingredient))].sort(pcCompareText);
    bySellerEntries.push([seller, Object.freeze({
      seller,
      productCount: list.length,
      ingredientIds: Object.freeze(ingredientIds),
      // Availability differs per seller: what this seller can freshly cover
      // vs what it cannot is first-class, not an afterthought.
      freshIngredientIds: Object.freeze(freshIngredientIds),
      missingIngredientIds: Object.freeze(
        allIngredientIds.filter((id) => !freshIngredientIds.includes(id))),
      freshCount: list.filter((p) => p.freshness === 'fresh' && !p.supersededBy).length,
      staleCount: list.filter((p) => p.freshness === 'stale' && !p.supersededBy).length,
      unavailableCount: list.filter((p) => p.availability === 'unavailable').length,
      unknownAvailabilityCount: list.filter((p) => p.availability === 'unknown').length,
      products: Object.freeze([...list].sort((a, b) =>
        pcCompareText(a.ingredient, b.ingredient) || pcCompareProducts(a, b))),
    })]);
  }
  const bySeller = Object.fromEntries(bySellerEntries);

  const stats = Object.freeze({
    rowsIn: rows.length,
    products: products.length,
    rejected: rejected.length,
    duplicatesRemoved: duplicates.length,
    superseded: supersededCount,
    fresh: products.filter((p) => p.freshness === 'fresh' && !p.supersededBy).length,
    // Freshness counts cover current products only; superseded snapshots
    // are counted separately, so the five counts sum to `products`.
    stale: products.filter((p) => p.freshness === 'stale' && !p.supersededBy).length,
    upcoming: products.filter((p) => p.freshness === 'upcoming' && !p.supersededBy).length,
    unknownFreshness: products.filter((p) => p.freshness === 'unknown' && !p.supersededBy).length,
    unavailable: products.filter((p) => p.availability === 'unavailable').length,
    unknownAvailability: products.filter((p) => p.availability === 'unknown').length,
    unparsedPack: products.filter((p) => !p.pack).length,
    sellers: Object.keys(bySeller).length,
    ingredients: allIngredientIds.length,
  });

  return Object.freeze({
    schemaVersion: PRICE_CATALOG_SCHEMA_VERSION,
    today,
    ttlDays,
    aliases: Object.freeze(aliases),
    ingredientUnits: Object.freeze(ingredientUnits),
    products: Object.freeze(products),
    byIngredient: Object.freeze(byIngredient),
    bySeller: Object.freeze(bySeller),
    rejected: Object.freeze(rejected),
    duplicates: Object.freeze(duplicates),
    stats,
  });
}

// ---------------------------------------------------------------------------
// Per-ingredient ranking (cheaper / expensive)
// ---------------------------------------------------------------------------

// Ranked competing offers for one ingredient, cheapest unit price first.
// Fresh always outranks stale (demotion), even with allowStale: a stale
// bargain never beats a fresh price, it only fills an empty fresh set or
// trails it as a labelled old price. Each entry carries its distance from
// the cheapest unit price so "how much more expensive" is explicit.
export function rankedOffers(catalog, ingredient, options = {}) {
  const policy = pcCheckPolicy(options);
  const id = canonicalIngredientId(ingredient, catalog?.aliases);
  const entry = id && catalog?.byIngredient && Object.hasOwn(catalog.byIngredient, id)
    ? catalog.byIngredient[id] : null;
  if (!entry) return Object.freeze([]);
  const dimension = options.dimension ?? null;
  if (dimension !== null && !pcDimensionMeta[dimension]) pcFail('invalid_dimension');
  const eligible = entry.products.filter((p) =>
    pcIneligibility(p, { ...policy, dimension }).length === 0);
  // Group by dimension (incomparable across), fresh before stale inside.
  eligible.sort((a, b) =>
    pcCompareText(a.pack.dimension, b.pack.dimension)
    || (a.freshness === 'fresh' ? 0 : 1) - (b.freshness === 'fresh' ? 0 : 1)
    || pcCompareUnitPrice(a, b)
    || pcCompareProducts(a, b));
  const cheapestByDimension = new Map();
  for (const p of eligible) {
    if (!cheapestByDimension.has(p.pack.dimension)) cheapestByDimension.set(p.pack.dimension, p);
  }
  const rankByDimension = new Map();
  return Object.freeze(eligible.map((p) => {
    const rank = (rankByDimension.get(p.pack.dimension) ?? 0) + 1;
    rankByDimension.set(p.pack.dimension, rank);
    const cheapest = cheapestByDimension.get(p.pack.dimension);
    const ratio = (p.pricePiasters / p.pack.baseAmount)
      / (cheapest.pricePiasters / cheapest.pack.baseAmount);
    return Object.freeze({
      rank,
      product: p,
      unitPriceEgp: p.unitPrice.egp,
      per: p.unitPrice.per,
      pctAboveCheapest: pcRound2(100 * (ratio - 1)),
      stale: p.freshness === 'stale',
    });
  }));
}

// ---------------------------------------------------------------------------
// Basket comparison: cheapest split vs best single seller
// ---------------------------------------------------------------------------

const pcNeedUnits = new Map([
  ['g', ['mass', 1]], ['kg', ['mass', 1000]], ['gram', ['mass', 1]], ['grams', ['mass', 1]],
  ['جم', ['mass', 1]], ['جرام', ['mass', 1]], ['كجم', ['mass', 1000]], ['كيلو', ['mass', 1000]],
  ['ml', ['volume', 1]], ['l', ['volume', 1000]], ['liter', ['volume', 1000]],
  ['liters', ['volume', 1000]], ['litre', ['volume', 1000]], ['litres', ['volume', 1000]],
  ['مل', ['volume', 1]], ['لتر', ['volume', 1000]],
  ['piece', ['count', 1]], ['pieces', ['count', 1]], ['pc', ['count', 1]], ['pcs', ['count', 1]],
  ['unit', ['count', 1]], ['units', ['count', 1]], ['قطعة', ['count', 1]],
]);

// Cached seller->ingredient index per catalog snapshot, so comparing many
// baskets (e.g. one per recipe plan) never rescans all products.
const pcIndexCache = new WeakMap();
function pcCatalogIndex(catalog) {
  let index = pcIndexCache.get(catalog);
  if (index) return index;
  const byIngredientSeller = new Map();
  for (const p of catalog.products) {
    if (!byIngredientSeller.has(p.ingredient)) byIngredientSeller.set(p.ingredient, new Map());
    const sellers = byIngredientSeller.get(p.ingredient);
    if (!sellers.has(p.seller)) sellers.set(p.seller, []);
    sellers.get(p.seller).push(p);
  }
  index = { byIngredientSeller, sellers: Object.keys(catalog.bySeller) };
  pcIndexCache.set(catalog, index);
  return index;
}

function pcNormalizeNeeds(catalog, needs) {
  if (!Array.isArray(needs) || !needs.length) pcFail('invalid_needs');
  const merged = new Map();
  for (const need of needs) {
    if (!pcIsRecord(need)) pcFail('invalid_need');
    const ingredient = canonicalIngredientId(need.ingredient, catalog.aliases);
    if (!ingredient) pcFail('invalid_need_ingredient');
    const unitEntry = typeof need.unit === 'string'
      ? pcNeedUnits.get(need.unit.trim().toLowerCase()) : undefined;
    if (!unitEntry) pcFail('invalid_need_unit');
    if (typeof need.amount !== 'number' || !Number.isFinite(need.amount) || need.amount <= 0) {
      pcFail('invalid_need_amount');
    }
    const [dimension, factor] = unitEntry;
    const baseAmount = need.amount * factor;
    if (baseAmount > 1_000_000_000) pcFail('invalid_need_amount');
    const existing = merged.get(ingredient);
    if (existing && existing.dimension !== dimension) pcFail('conflicting_need_dimension');
    if (existing) existing.baseAmount += baseAmount;
    else merged.set(ingredient, { ingredient, dimension, baseAmount });
  }
  return [...merged.values()]
    .sort((a, b) => pcCompareText(a.ingredient, b.ingredient))
    .map((n) => Object.freeze({
      ...n,
      baseUnit: pcDimensionMeta[n.dimension].baseUnit,
      unit: pcDimensionMeta[n.dimension].unit,
      amount: Math.round((n.baseAmount / pcDimensionMeta[n.dimension].perBase) * 1e6) / 1e6,
    }));
}

function pcSellerFees(options) {
  const fees = new Map();
  if (options?.sellerFees === undefined) return fees;
  if (!pcIsRecord(options.sellerFees)) pcFail('invalid_seller_fees');
  for (const [seller, fee] of Object.entries(options.sellerFees)) {
    if (!pcIsRecord(fee)) pcFail('invalid_seller_fees');
    const read = (value) => {
      if (value === undefined || value === null) return 0;
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        pcFail('invalid_seller_fees');
      }
      return Math.round(value * 100);
    };
    fees.set(pcSellerKey(seller), Object.freeze({
      deliveryPiasters: read(fee.deliveryEgp),
      minimumPiasters: read(fee.minimumEgp),
    }));
  }
  return fees;
}

// Cheapest way to cover one need from a candidate list: one product type,
// whole packs (ceil), judged by total line cost for the needed amount —
// not unit price, because a cheap-per-kg 5 kg pack can still cost more at
// the till than a 1 kg pack when only 800 g are needed. Fresh beats stale
// regardless of price (demotion); ties break deterministically.
function pcBestLine(candidates, need, policy) {
  let best = null;
  const rejectionReasons = new Set();
  for (const p of candidates) {
    const packs = p.pack && p.pack.dimension === need.dimension
      ? Math.ceil(need.baseAmount / p.pack.baseAmount) : null;
    const reasons = pcIneligibility(p, {
      ...policy,
      dimension: need.dimension,
      packsNeeded: () => packs,
    });
    if (reasons.length) {
      for (const r of reasons) rejectionReasons.add(r);
      continue;
    }
    const line = {
      product: p,
      packs,
      boughtBaseAmount: packs * p.pack.baseAmount,
      leftoverBaseAmount: packs * p.pack.baseAmount - need.baseAmount,
      lineCostPiasters: packs * p.pricePiasters,
      staleTier: p.freshness === 'fresh' ? 0 : 1,
    };
    if (!best
      || line.staleTier < best.staleTier
      || (line.staleTier === best.staleTier
        && (line.lineCostPiasters < best.lineCostPiasters
          || (line.lineCostPiasters === best.lineCostPiasters
            && pcCompareProducts(p, best.product) < 0)))) {
      best = line;
    }
  }
  return { best, rejectionReasons };
}

function pcLineOut(need, line) {
  const p = line.product;
  return Object.freeze({
    ingredient: need.ingredient,
    need: Object.freeze({
      amount: need.amount, unit: need.unit,
      baseAmount: need.baseAmount, baseUnit: need.baseUnit, dimension: need.dimension,
    }),
    productId: p.id,
    seller: p.seller,
    productName: p.productName,
    packRaw: p.packRaw,
    packs: line.packs,
    boughtBaseAmount: line.boughtBaseAmount,
    leftoverBaseAmount: Math.round(line.leftoverBaseAmount * 1e6) / 1e6,
    unitPriceEgp: p.unitPrice.egp,
    per: p.unitPrice.per,
    lineCostPiasters: line.lineCostPiasters,
    lineCostEgp: pcEgp(line.lineCostPiasters),
    freshness: p.freshness,
    stale: p.freshness === 'stale',
    availability: p.availability,
    stockPacks: p.stockPacks,
    observedAt: p.observedAt,
    sourceUrl: p.sourceUrl,
  });
}

function pcBasketTotals(lines, fees) {
  const perSeller = new Map();
  for (const line of lines) {
    if (!perSeller.has(line.seller)) {
      perSeller.set(line.seller, { seller: line.seller, lines: 0, goodsPiasters: 0 });
    }
    const s = perSeller.get(line.seller);
    s.lines++;
    s.goodsPiasters += line.lineCostPiasters;
  }
  let goodsPiasters = 0;
  let deliveryPiasters = 0;
  const sellersUsed = [...perSeller.values()]
    .sort((a, b) => pcCompareText(a.seller, b.seller))
    .map((s) => {
      const fee = fees.get(pcSellerKey(s.seller))
        ?? { deliveryPiasters: 0, minimumPiasters: 0 };
      goodsPiasters += s.goodsPiasters;
      deliveryPiasters += fee.deliveryPiasters;
      return Object.freeze({
        seller: s.seller,
        lines: s.lines,
        goodsPiasters: s.goodsPiasters,
        goodsEgp: pcEgp(s.goodsPiasters),
        deliveryPiasters: fee.deliveryPiasters,
        minimumPiasters: fee.minimumPiasters,
        meetsMinimum: s.goodsPiasters >= fee.minimumPiasters,
      });
    });
  const totalPiasters = goodsPiasters + deliveryPiasters;
  return {
    goodsPiasters,
    goodsEgp: pcEgp(goodsPiasters),
    deliveryPiasters,
    deliveryEgp: pcEgp(deliveryPiasters),
    totalPiasters,
    totalEgp: pcEgp(totalPiasters),
    sellerCount: sellersUsed.length,
    sellersUsed: Object.freeze(sellersUsed),
    meetsAllMinimums: sellersUsed.every((s) => s.meetsMinimum),
  };
}

// Compare covering `needs` ([{ingredient, amount, unit}], unit g/kg/ml/L/
// piece) two ways: cheapest split (each ingredient from its cheapest
// seller) vs the best single seller that covers everything. Sellers that
// cannot cover the whole basket are listed with exactly what they miss —
// availability differs per seller and that difference is the answer, not
// noise. Uncovered needs make the basket incomplete and the comparison
// null; no total is ever padded with an invented price.
//
// options: allowStale, availabilityPolicy (as rankedOffers), and
// sellerFees {seller: {deliveryEgp, minimumEgp}} — without fees the totals
// are goods-only and flagged as such, because split savings can vanish
// once per-seller delivery is charged. Note the split itself is selected
// goods-cheapest per ingredient and fees are applied after; a consolidated
// split that drops a seller to save its delivery fee is not searched, so
// with fees the split total is an upper bound, never an understatement.
export function compareBasket(catalog, needs, options = {}) {
  if (!pcIsRecord(catalog) || !Array.isArray(catalog.products)) pcFail('invalid_catalog');
  const policy = pcCheckPolicy(options);
  const fees = pcSellerFees(options);
  const normalizedNeeds = pcNormalizeNeeds(catalog, needs);
  const index = pcCatalogIndex(catalog);

  const splitLines = [];
  const uncovered = [];
  // Per seller, the line chosen for each need (or null): computed once and
  // reused for the single-seller ranking.
  const perSellerLines = new Map(index.sellers.map((seller) => [seller, new Map()]));

  for (const need of normalizedNeeds) {
    const sellersForIngredient = index.byIngredientSeller.get(need.ingredient);
    const allCandidates = sellersForIngredient
      ? [...sellersForIngredient.values()].flat() : [];
    const { best, rejectionReasons } = pcBestLine(allCandidates, need, policy);
    if (best) splitLines.push(pcLineOut(need, best));
    else {
      uncovered.push(Object.freeze({
        ingredient: need.ingredient,
        need: Object.freeze({
          amount: need.amount, unit: need.unit,
          baseAmount: need.baseAmount, baseUnit: need.baseUnit, dimension: need.dimension,
        }),
        reason: !allCandidates.length ? 'no_products'
          : rejectionReasons.has('dimension_mismatch')
            && [...rejectionReasons].every((r) => r === 'dimension_mismatch' || r === 'unparsed_pack')
            ? 'dimension_mismatch'
            : [...rejectionReasons].sort(pcCompareText)[0] ?? 'no_eligible_product',
        rejectionReasons: Object.freeze([...rejectionReasons].sort(pcCompareText)),
      }));
    }
    for (const seller of index.sellers) {
      const candidates = sellersForIngredient?.get(seller) ?? [];
      const { best: sellerBest } = pcBestLine(candidates, need, policy);
      perSellerLines.get(seller).set(need.ingredient,
        sellerBest ? pcLineOut(need, sellerBest) : null);
    }
  }

  const complete = uncovered.length === 0;
  const split = Object.freeze({
    complete,
    lines: Object.freeze(splitLines),
    ...pcBasketTotals(splitLines, fees),
  });

  const rankedSingle = [];
  const incompleteSingle = [];
  for (const seller of index.sellers) {
    const linesByIngredient = perSellerLines.get(seller);
    const missing = normalizedNeeds
      .filter((n) => !linesByIngredient.get(n.ingredient))
      .map((n) => n.ingredient);
    const lines = normalizedNeeds
      .map((n) => linesByIngredient.get(n.ingredient))
      .filter(Boolean);
    const totals = pcBasketTotals(lines, fees);
    if (!missing.length) {
      rankedSingle.push(Object.freeze({
        seller, complete: true, lines: Object.freeze(lines), ...totals,
      }));
    } else {
      incompleteSingle.push(Object.freeze({
        seller,
        complete: false,
        missingIngredientIds: Object.freeze(missing),
        coveredCount: lines.length,
        goodsPiasters: totals.goodsPiasters,
        goodsEgp: totals.goodsEgp,
      }));
    }
  }
  rankedSingle.sort((a, b) =>
    (a.meetsAllMinimums === b.meetsAllMinimums ? 0 : a.meetsAllMinimums ? -1 : 1)
    || a.totalPiasters - b.totalPiasters
    || pcCompareText(a.seller, b.seller));
  incompleteSingle.sort((a, b) =>
    b.coveredCount - a.coveredCount || pcCompareText(a.seller, b.seller));
  const bestSingle = rankedSingle.find((s) => s.meetsAllMinimums) ?? null;

  const comparison = complete && bestSingle ? Object.freeze({
    splitTotalPiasters: split.totalPiasters,
    splitTotalEgp: split.totalEgp,
    bestSingleSeller: bestSingle.seller,
    bestSingleTotalPiasters: bestSingle.totalPiasters,
    bestSingleTotalEgp: bestSingle.totalEgp,
    // Positive = splitting saves money; negative = one seller is cheaper
    // (possible once delivery fees are charged per split seller).
    savingsPiasters: bestSingle.totalPiasters - split.totalPiasters,
    savingsEgp: pcEgp(bestSingle.totalPiasters - split.totalPiasters),
    savingsPct: bestSingle.totalPiasters > 0
      ? pcRound2(100 * (bestSingle.totalPiasters - split.totalPiasters)
        / bestSingle.totalPiasters)
      : 0,
    cheaper: split.totalPiasters < bestSingle.totalPiasters ? 'split'
      : split.totalPiasters > bestSingle.totalPiasters ? 'single' : 'equal',
    splitSellerCount: split.sellerCount,
    goodsOnly: fees.size === 0,
    splitMeetsAllMinimums: split.meetsAllMinimums,
  }) : null;

  return Object.freeze({
    today: catalog.today,
    ttlDays: catalog.ttlDays,
    needs: Object.freeze(normalizedNeeds),
    complete,
    uncovered: Object.freeze(uncovered),
    split,
    singleSeller: Object.freeze({
      best: bestSingle,
      ranked: Object.freeze(rankedSingle),
      incomplete: Object.freeze(incompleteSingle),
    }),
    comparison,
  });
}

// ---------------------------------------------------------------------------
// Engine adapter
// ---------------------------------------------------------------------------

function pcSellerSlug(seller, taken) {
  let slug = seller.toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
    .replace(/_+$/g, '');
  if (!/^[a-z]/.test(slug)) slug = `seller_${slug}`.slice(0, 40);
  if (!taken.has(slug)) { taken.add(slug); return slug; }
  for (let i = 2; ; i++) {
    const candidate = `${slug.slice(0, 40 - String(i).length - 1)}_${i}`;
    if (!taken.has(candidate)) { taken.add(candidate); return candidate; }
  }
}

// Adapt the catalog to src/engine.mjs stores: one offer per seller +
// ingredient (the cheapest-unit-price eligible product), in the engine's
// exact offer field set — the engine rejects unknown fields, so sourceUrl
// and productName stay in the catalog and join back via seller+ingredient.
//
// Honesty at the boundary:
// - stockPacks is passed through as observed (null when unknown). The
//   engine treats unknown stock as unavailable, which is correct: stock
//   is never invented here. options.assumeStockPacks is the caller's
//   explicit, visible decision to assume a stock level, never a default.
// - validThrough is the row's validTo when stated, otherwise observedAt +
//   TTL (the demotion horizon, also enforced by the engine's
//   maxPriceAgeDays) — a derived expiry, labelled as such in `derived`.
// - Anything that cannot be represented faithfully (ambiguous dimension
//   without ingredientUnits, fractional base pack, invalid validity
//   window) is skipped with a reason, never approximated.
// - Engine caps (5 stores, 100 offers/store, 40 ingredients) are reported
//   as warnings instead of silently truncating sellers or offers.
export function toEngineStores(catalog, options = {}) {
  if (!pcIsRecord(catalog) || !Array.isArray(catalog.products)) pcFail('invalid_catalog');
  const policy = pcCheckPolicy(options);
  const fees = pcSellerFees(options);
  const assumeStockPacks = options.assumeStockPacks ?? null;
  if (assumeStockPacks !== null
    && (!Number.isSafeInteger(assumeStockPacks) || assumeStockPacks < 0
      || assumeStockPacks > 100_000)) pcFail('invalid_assume_stock_packs');
  const onlyIngredients = Array.isArray(options.ingredientIds)
    ? new Set(options.ingredientIds.map((id) => canonicalIngredientId(id, catalog.aliases)))
    : null;

  const index = pcCatalogIndex(catalog);
  const takenSlugs = new Set();
  const sellerIdEntries = [];
  const stores = [];
  const skipped = [];
  const derived = [];

  for (const seller of index.sellers) {
    const sellerEntry = Object.hasOwn(catalog.bySeller, seller)
      ? catalog.bySeller[seller] : null;
    if (!sellerEntry) continue;
    const offers = [];
    for (const ingredient of sellerEntry.ingredientIds) {
      if (onlyIngredients && !onlyIngredients.has(ingredient)) continue;
      if (!/^[a-z][a-z0-9_-]{0,39}$/.test(ingredient)) {
        skipped.push(Object.freeze({ seller, ingredient, reason: 'invalid_engine_ingredient_id' }));
        continue;
      }
      const candidates = index.byIngredientSeller.get(ingredient)?.get(seller) ?? [];
      const wantedUnit = Object.hasOwn(catalog.ingredientUnits, ingredient)
        ? catalog.ingredientUnits[ingredient] : undefined;
      const wantedDimension = wantedUnit === 'g' || wantedUnit === 'kg' ? 'mass'
        : wantedUnit === 'ml' || wantedUnit === 'l' || wantedUnit === 'L' ? 'volume'
          : wantedUnit === 'unit' || wantedUnit === 'piece' ? 'count'
            : pcDefaultDimensions.get(ingredient) ?? null;
      const eligible = candidates.filter((p) =>
        pcIneligibility(p, { ...policy, dimension: wantedDimension }).length === 0);
      if (!eligible.length) {
        skipped.push(Object.freeze({ seller, ingredient, reason: 'no_eligible_product' }));
        continue;
      }
      const dimensions = [...new Set(eligible.map((p) => p.pack.dimension))];
      if (!wantedDimension && dimensions.length > 1) {
        skipped.push(Object.freeze({ seller, ingredient, reason: 'ambiguous_dimension' }));
        continue;
      }
      const best = [...eligible].sort((a, b) =>
        (a.freshness === 'fresh' ? 0 : 1) - (b.freshness === 'fresh' ? 0 : 1)
        || pcCompareUnitPrice(a, b) || pcCompareProducts(a, b))[0];
      if (!Number.isSafeInteger(best.pack.baseAmount)) {
        skipped.push(Object.freeze({ seller, ingredient, reason: 'fractional_pack_amount' }));
        continue;
      }
      const observedMs = pcDateMs(best.observedAt);
      const validToMs = pcDateMs(best.validTo);
      const validThroughMs = validToMs ?? observedMs + catalog.ttlDays * pcDayMs;
      if (validThroughMs < observedMs) {
        skipped.push(Object.freeze({ seller, ingredient, reason: 'invalid_validity_window' }));
        continue;
      }
      if (validToMs === null) {
        derived.push(Object.freeze({
          seller, ingredient, field: 'validThrough',
          value: pcIsoDate(validThroughMs), from: 'observedAt+ttlDays',
        }));
      }
      offers.push(Object.freeze({
        ingredient,
        packAmount: best.pack.baseAmount,
        unit: best.pack.baseUnit === 'piece' ? 'unit' : best.pack.baseUnit,
        pricePiasters: best.pricePiasters,
        stockPacks: best.stockPacks ?? assumeStockPacks,
        observedOn: pcIsoDate(observedMs),
        validThrough: pcIsoDate(validThroughMs),
      }));
    }
    offers.sort((a, b) => pcCompareText(a.ingredient, b.ingredient));
    const id = pcSellerSlug(seller, takenSlugs);
    sellerIdEntries.push([seller, id]);
    const fee = fees.get(pcSellerKey(seller)) ?? { deliveryPiasters: 0, minimumPiasters: 0 };
    stores.push(Object.freeze({
      id,
      minimumPiasters: fee.minimumPiasters,
      deliveryPiasters: fee.deliveryPiasters,
      offers: Object.freeze(offers),
    }));
  }

  const warnings = [];
  if (stores.length > 5) warnings.push('engine_store_cap_exceeded');
  if (stores.some((s) => s.offers.length > 100)) warnings.push('engine_offer_cap_exceeded');
  const ingredientCount = new Set(stores.flatMap((s) => s.offers.map((o) => o.ingredient))).size;
  if (ingredientCount > 40) warnings.push('engine_ingredient_cap_exceeded');

  return Object.freeze({
    stores: Object.freeze(stores),
    sellerIds: Object.freeze(Object.fromEntries(sellerIdEntries)),
    skipped: Object.freeze(skipped),
    derived: Object.freeze(derived),
    warnings: Object.freeze(warnings),
  });
}
