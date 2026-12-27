# Source-only ingestion review gate — 95038a5
The existing public Worker has real AI binding code, but per-IP/concurrency
limits apply only inside one isolate; the text and vision routes share the
account Workers AI quota. That is not an account-wide application spend cap.
No deployment, no new provider, no key, no change to existing endpoint.
This is a separate trusted ingestion adapter, not a public arbitrary-input
endpoint. Call only after the existing official/public source extraction
has acquired an observed listing and verified the publisher URL and terms.
No seller pages or user account data were accessed for this implementation.

`createPriceMatchReview({taxonomy,catalog,sourceAllowed,quota,provider})`
receives the actual recipe ingredient set and taxonomy from committed
catalog data. Proven source policy is mandatory. Reject malformed cents,
HTTPS URL, absent provenance/date and stale/upcoming prices, unproven
packs, incompatible unit dimensions, ambiguous labels, imitations, and
conflicting identity. Exact source label + exact normalized product name
or alias (optionally with the exact observed pack suffix removed) is the
only automatic acceptance. Price, source, seller, date, pack and any
other observed metadata remain byte-equivalent in JSON values; only
the ingredient field may be canonicalized. This does not verify a new
listing's authenticity, restriction eligibility, stock or allergens.

For unresolved product names, the existing deterministic token matcher
can supply at most 5 canonical current recipe ingredient candidates.
Only product name and those bounded candidate names/aliases go into
the existing match_product prompt. AI candidates never enter pricing,
recipe substitution, or allergy logic. Output is an explicit review
record with acceptedRow=null; no price, seller URL, dates, or pack
arithmetic is accepted from AI. A human/source verification must provide
independent documentary evidence before promotion; no automatic
promotion API is included. Unknown/unmatched input stays hold.

No provider call without a server-owned authoritative quota reservation:
reserve({scope:'kaffini',task:'price_match_review',maxNeurons:100,day})
must use the actual server UTC day rather than trust caller time, and
atomically reserve a verified conservative per-request neuron cost
within both app and shared account free budgets (at minimum all text,
vision and other app Workers AI callers). 100 is a proposed upper
reservation, not a measured provider cost. Provider.run must be bound
to that single-use reservation, reviewed fixed free model, hard prompt
and output budget, and no retry; abort if any bound is unproved. Do
not enable it against existing /api/ai directly, which accepts
caller-supplied candidates and only guards each isolate. Consumed
reservations include failures/timeouts; no refund or replay. A shared
Cloudflare D1/DO ledger can enforce one atomic daily counter/attempt ID,
but no account ledger or provider configuration is provisioned here.
If the quota binding or provider is absent/denied/throws, leave the
observation on hold. The returned candidates include no price or
allergy assurance. A true free-tier plan and aggregate account budget
must also be verified before activation; no cost promises on an
unverified paid account.

Meal explanations already have buildAiRequest('explain_suggestion') and
fallbackExplainSuggestion in src/ai-layer.mjs. They accept verified
engine facts only and reject price/allergy claims. A future UI may
label the template explanation honestly and keep deterministic exact
math; no web UI changes here, to avoid collision with the ongoing
calendar/price integration. Real model quality, image inference, shared
quota, review queue and source promotion remain unverified/HOLD.

Tests: node --test test/price-match-review.test.mjs (6 synthetic cases
passed); no real model call or live price writes. Source-only additive
branch, no deployment.
