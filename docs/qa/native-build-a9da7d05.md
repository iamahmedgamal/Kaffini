# Native Android build verification — 2026-12-27

## Scope and reproducibility

- Source commit: `a9da7d05837c735e48155319703a38ecffb06463`, tree `9e68c384be0c881fd0e053ea12166411e49d0255` (local checkout tree matched before and after build; no source modifications).
- Official JDK 17, Gradle 8.11.1, Android SDK 36/build-tools 35.0.0, Node 24. The exact pinned Compose BOM 2024.12.01 and Activity Compose 1.10.0 were fetched from configured official repositories after an offline cache miss. No version substitutions.
- From `android/`: `gradle --no-daemon --max-workers=2 testDebugUnitTest assembleDebug`.
- Result: BUILD SUCCESSFUL (1m45s, 43 tasks; 42 executed, 1 up-to-date).

## Observed verification

- JUnit: 10 tests, zero failures/errors/skips. PlannerParityTest (1 test, 65 full-result JS/Kotlin golden cases), RulesTest (4), PlannerInputRulesTest (4), PlannerDateLabelsTest (1: English/Arabic, calendar boundaries and invalid date fallback).
- Actual Android asset generation: 3 current JS goldens, 176 exact original catalog drafts, 41 canonical photos and 12 recipe mappings. No retailer data bundled.
- Previous web validation of the identical source tree: 943/943 Node tests and actual synthetic RTL browser review (390/320/1366 CSS px, light/dark, reduced motion). Native build does not independently prove web or device UI behavior.

## Internal APK receipt

- Package `eg.kaffini.lab`, versionCode 1, versionName `0.1-lab`; min SDK 23, target SDK 35, compile SDK 36.
- Size 9,718,848 bytes; SHA-256 `74175dc39a28ee0aa0981f07a5b6e1e986e40dcef969ba32244c7c00a0a67d86`.
- ABIs arm64-v8a, armeabi-v7a, x86, x86_64. APK signature v1/v2 verified; 16 KiB APK ZIP alignment check passed (does not establish ELF/device compatibility).
- Debug certificate SHA-256 `d54f40006fe6dbdb6baeea243a27e22dfeeddf0bdfc92952e12793837f01d7a9`. Different debug signer from earlier lab builds. Do not uninstall or overwrite existing installed data merely to test this artifact. Keep a distinct test device/profile or compatible signing configuration.
- Native compile and host tests are verified; installation, device UI interaction and visual runtime are **not** verified (cloud KVM unavailable). No production key, account, live price or ordering checks, release, or deployment. The planner still uses clearly fictional offers; observed product references are not checkout quotes.

This documentation-only follow-up records the exact tested parent; no binary, signing material, or private artifact links are included.
