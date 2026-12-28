# Kaffini native recipe browse improvements (2026-12-28)

Exact tested source `c4e862edace4fc5e478a2f292683a49cf8002bda`, branch `dot/kaffini-native-recipe-browse-20261228`, parent `e63fa1c67097d408cbfc395e8084fc606faedc0f`. Includes earlier checklist, quantity-only sharing, and price-provenance UX.

## Product function
Native recipe notebook previously supported name search only. It now supports actual catalog meal tags (all, breakfast, lunch, dinner), estimated cooking time (any, up to 15/30/45/60 minutes), cross-language title search with Arabic diacritic/normalization handling, combined filters, result count, clear-all and no-match empty state. Selected filters persist across recipe detail and tab/back navigation via saved state. The controls and list scroll together rather than shrinking the results region. Time is explicitly a cooking estimate, not total preparation; no time is invented if missing. Recipe rows show existing meal tags and estimated cooking duration. Browse-only filter; never changes planner constraints or assumes verified nutrition, allergy safety, market prices or cook-tested recipes. No catalog expansion needed.

Actual unchanged 176-draft catalog has 57 breakfast, 117 lunch and 169 dinner matches (overlapping tags); 24/63/134/174 are within cooking estimates 15/30/45/60 min respectively. This is catalog metadata coverage, not measured cooking time. No new recipe, ingredient, price or external data was imported.

## Exact build
Dedicated Windows LF Git checkout, JDK17/Gradle8.11.1/SDK36/build tools35.0.0. `gradle --offline --no-daemon --max-workers=1 testDebugUnitTest assembleDebug`: BUILD SUCCESSFUL in 36s, 43 tasks executed. 26/26 JUnit methods: price evidence 4, browse 4, date labels 1, planner inputs 4, parity 1 (65 exact full-result JS goldens), base rules 4, checklist 4, share 4; zero failures/errors/skips. Asset gate passed 3 current JS goldens, 176 exact original catalog drafts and 43 canonical photos/14 mappings. New browse tests cover both languages/Arabic diacritics, accepted exact meal tags, unknown and boundary cooking times, combined filters without relaxation.

APK `Kaffini-Native-Recipe-Browse-c4e862ed-INTERNAL-DEBUG.apk` 9,772,323 bytes, SHA256 `b228b155da88a7956ffc067a9ac7e161b0d616bb672d52dc9339f60012e90f63`. Verified v1/v2 debug signature, cert SHA256 `055504ab44a70a70c2dc486ff0af173fe90ad6b531701d92bf5e10af788b8adc`; manifest eg.kaffini.lab, version 0.1-lab code1, min23 target35 compile36, only declared internal receiver permission, no INTERNET. Internal debug build only; no install or production signature. Do not overwrite/uninstall different signed packages.

No physical UI/visual accessibility test, 320dp/high-font interaction and state restoration remain next QA. No solver, backend, live prices, stock, payment, network, main or deployment changes. APK privately delivered outside Git.
