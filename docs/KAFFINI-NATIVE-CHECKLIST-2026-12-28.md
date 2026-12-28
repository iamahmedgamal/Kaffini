# Kaffini native shopping checklist — verified internal build (2026-12-28)

Tested source commit `0380419098d336a3a0e1177513283ca549225235` on dedicated branch `dot/kaffini-native-checklist-20261228`. Parent `b830376bdbde149f9808c25fe92d2554852193ae` is research-only FPMA parser; no actual price rows or CAPMAS data integrated.

## Product change
The Android shopping receipt is now an interactive checklist in Egyptian Arabic/English. A full item row is a minimum 56dp toggle target and uses checkbox semantics; the filter row is minimum 48dp. Checkbox state is scoped by a collision-free store+ingredient ID, survives navigation and saved instance state, and resets after a new successful calculation. The checked count and progress, only-unticked filter, clear action, explicit completed state and no-purchases state do not modify any ingredient quantities, cost, merchant availability, solver output or checkout. Totals remain the fictional fixture totals. Existing typography/colors remain.

## Exact validation
- Windows checkout with `core.autocrlf=false` preserved exact original file hashes (the initial converted CRLF checkout was correctly refused by the provenance checker, not bypassed).
- JDK17, Gradle 8.11.1, Android SDK36/build tools35.0.0, Node 26.13.1. Initial offline build correctly refused missing Compose dependencies. A normal retrieval of the configured free dependencies allowed full build.
- Command `gradle --no-daemon --max-workers=1 testDebugUnitTest assembleDebug`: BUILD SUCCESSFUL in 2m06s, 43 tasks (42 executed, 1 up-to-date).
- 14/14 JUnit methods across five suites, zero failures/skips/errors, including 65 exact full-result JavaScript parity goldens. Additional direct Kotlin/JVM 2.0.20 compiler invocation & JUnit 4.13.2: 4/4 checklist tests.
- Actual asset generation: 3 current JS goldens, 176 original reviewed-as-draft catalog recipes, 43 canonical verified photos /14 mappings. This does NOT imply all recipes are priced. The native solver remains the bounded fictional fixture.
- APK `Kaffini-Native-Checklist-03804190-INTERNAL-DEBUG.apk`: 9,739,548 bytes, SHA256 `9f92f30a2c4a8c10b49c0c1a891dd21621dc512a856f8d3d0f05efa6acb24fdf`. Verify using your own SHA256 and apksigner. Manifest package `eg.kaffini.lab`, versionCode 1, versionName 0.1-lab, minSdk 23, targetSdk 35, compileSdk 36, only declared receiver permission `eg.kaffini.lab.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`, no INTERNET request. v1/v2 signing verified; Android debug cert SHA256 `055504ab44a70a70c2dc486ff0af173fe90ad6b531701d92bf5e10af788b8adc`. Debug certificate may differ from earlier builds; do not replace or uninstall existing installations. No private key included.
- Not installed or tested on an actual device. No visual/touch/screen-reader runtime assertion. Next internal QA: tap every checklist state, switch tabs/language/rotation, calculate new basket, inspect 320dp/large font and both themes. Actual live retailer pricing still unresolved, and FPMA monthly CAPMAS averages remain research-only/stale/nonmerchant. No release, billing, network, scheduler, production or `main` change.

APK deliberately not committed to Git. Private user delivery is separate.
