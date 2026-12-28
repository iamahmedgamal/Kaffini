# Kaffini native shopping-list sharing — internal build verification (2026-12-28)

Tested code commit `96726d63256bcde57b865eb80131fe28fc677f03`, review branch `dot/kaffini-native-share-20261228`, parent `995514addfe0130db0e95681985bf377e34dbf80`. Previous checklist build retained; this source includes it plus native sharing parity.

## Behavior
An eligible basket exposes Arabic/English Share full list and, when some items are ticked, Share remaining items. Android ACTION_SEND text/plain opens the normal chooser **only on explicit user tap**; app never sends automatically or selects a recipient. Sharing includes the fictional-fixture label and fixture date, fictional store groups, checklist state, ingredient names, original needed quantity, pack count/size and leftovers. No prices, totals, personal data, identifiers, credentials, merchant URLs or account data are passed. Remaining mode removes checked lines and empty groups. No list is generated if all requested items are completed in remaining mode or if the shopping basket is empty. Control characters in labels flattened. English digits remain in both languages. Share chooser failure displays a local error. Existing solver, pricing, recipe facts and stock semantics unchanged.

## Verified exact source build
- Dedicated Windows checkout with `core.autocrlf=false`.
- Actual Gradle `--offline --no-daemon --max-workers=1 testDebugUnitTest assembleDebug` completed in 1m05s, BUILD SUCCESSFUL, 43 tasks executed; no paid network or new provider.
- 18/18 JUnit methods across six suites: date labels 1, planner inputs 4, exact parity 1 (65 full-result JS goldens), base rules 4, checklist 4, shopping export 4. Zero failures/errors/skips. Export checks full list, remaining group removal, empty/all-complete, Arabic digits/line sanitization.
- Asset generation provenance passed: three current JS goldens, 176 exact original catalog drafts, 43 verified photos and 14 recipe mappings. Native priced solver still bounded fictional fixture only.
- Produced internal APK `Kaffini-Native-Share-96726d63-INTERNAL-DEBUG.apk` 9,755,937 bytes, SHA256 `e47e5684a647d0029615dc7741cf3e257180fc32b74d6efb655f519b4a9b71f2`.
- Manifest `eg.kaffini.lab`, versionCode 1, versionName 0.1-lab, minSDK23, targetSDK35, compileSDK36; sole declared permission `eg.kaffini.lab.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`; no INTERNET. APK signature verifies v1/v2; debug signer SHA256 `055504ab44a70a70c2dc486ff0af173fe90ad6b531701d92bf5e10af788b8adc`. Same as checklist-only APK. Not signed for production. Do not overwrite/delete other installations with unlike signer.

## Before product release
Not installed or visually exercised on a device; empty-basket and note visibility, actual share sheet, chooser cancellation, rotation/tab/theme changes, 320dp and accessibility remain runtime QA. Native pricing remains fictional; stale CAPMAS/FPMA observations remain research-only and never determine checkout. No production release, account, payment, real order, analytics, main, scheduler or backend change. APK delivered privately outside Git.
