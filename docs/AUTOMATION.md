# أتمتة كفّيني — تحديث الأسعار بيشتغل لوحده

قرار أحمد (2026-12-27): الأسعار تتجاب بأتمتة/APIs مجدولة، مش بوكيل وقت
الطلب. لو Muse اختفت، التطبيق والأتمتة يفضلوا شغالين. الملف ده بيشرح
إيه اللي بيشتغل لوحده، وإيه الخطوات اللي أحمد يعملها مرة واحدة بس عشان
يوصّلها، وكل ده بصفر تكلفة.

**بديل Cloudflare (اتنفذ في الـ worker):** نفس منطق التحديث بالظبط
(`src/price-refresh-core.mjs` — الـ runner بقى مجرد غلاف Node حواليه)
بيشتغل كمان من Cron الـ Cloudflare Worker الاتنين والخميس أربع شرائح في اليوم
(04:17/10:17/16:17/22:17 UTC، trigger واحد)،
وبيكتب الداتا المدمجة + تقرير الصحة في KV (`PRICES_KV`) بدل commit في
الريبو. تشغيل الاتنين مع بعض آمن (نفس قواعد الدمج)، وتشغيل واحد بس
كفاية. التفاصيل وخطوات النشر: `docs/PRICE-API-DEPLOY.md`. مفتاح إيقاف
الـ cron: `PRICE_REFRESH_ENABLED=0` في `worker/wrangler.toml`.

## إيه اللي بيشتغل لوحده

```
GitHub Actions (cron: الاتنين والخميس 04:17 UTC ≈ 06:17 القاهرة شتا / 07:17 صيف)
  └─ scripts/price-refresh-runner.mjs
       ├─ المستخرج المدمج: يراجع صفحات المصدر العامة المسجلة أصلًا في
       │  data/extracted-prices.json، بائع بائع، وبمعدل طلبات عادي
       │  (طلب ورا طلب، تأخير بين طلبات نفس الموقع، احترام robots.txt،
       │  User-Agent صريح باسم KaffiniPriceRefresh)
       ├─ مستخرجات إضافية اختيارية: أي ملف scripts/extractors/*.mjs
       └─ النتيجة:
            ├─ data/extracted-prices.json يتحدّث بس لو سعر اتغيّر فعلًا
            │  أو تأكيد أسبوعي جدّد تاريخ صف — غير كده مفيش commit
            ├─ data/price-refresh-health.json لقطة حالة البائعين، تتكتب
            │  بس لو حالة بائع اتغيّرت (مفيش commits على الفاضي)
            ├─ تقرير صحة JSON كامل كـ artifact + ملخص في صفحة الـ run
            └─ لو حصل فشل أو تدهور: issue واحدة مفتوحة تتحدّث في مكانها
               (+ webhook اختياري) بدل ما المشكلة تعدي في صمت
```

ميزانية الجلب (مهم): خطة Workers Free بتسمح بـ 50 subrequest بس في
التشغيلة الواحدة، والتشغيلة الكاملة كانت هتطلب ~134 (114 صفحة + robots).
عشان كده كل شريحة cron ليها سقف 40 جلبة خام (robots والتحويلات
والمحاولات بتتحسب)، والصفوف بتتفحص من الأقدم للأحدث، والبائعين اللي
الميزانية خلصت قبلهم بيتسجلوا skipped والشريحة اللي بعدها تكمل من
الأقدم. التفاصيل والأدلة: `docs/PRICE-COVERAGE-AUDIT-2026-12-27.md`
والتقرير المحلي: `node scripts/price-coverage.mjs`.

قواعد ثابتة في كل تشغيلة:

- **مفيش سعر متخترع.** الصف بيتجدّد بس لو الصفحة العامة فيها سعر منظّم
  (JSON-LD Product offers أو og:price meta أو microdata) بعملة EGP واسم
  منتج مطابق بثقة للمنتج المسجل. أرقام سايبة في نص الصفحة مش سعر.
  قفزة سعر أكبر من 5 أضعاف المسجل بتترفض كمشتبه فيها (اختلاف عبوة غالبًا).
- **الصف اللي محدش جدّده يفضل زي ما هو** بتاريخه المسجل، والتطبيق
  بينزّله لمرتبة «سعر قديم» بعد 30 يوم (`src/price-extract.mjs`)، ولو مفيش
  سعر مستخرج صالح التطبيق يرجع للسعر الافتراضي المُعلَّم. مفيش سعر قديم
  بيتلبس لبس السعر الحي.
- **عزل لكل بائع.** بائع وقع أو اتأخر أو اتحظر مش بيوقف الباقيين.
- **وقوف فوري عند الحظر (stop-on-block).** رد 401/403/429 أو صفحة
  captcha/تحدي = البائع والموقع كله يقفوا في التشغيلة دي فورًا، من غير
  إعادة محاولة ومن غير أي التفاف: مفيش تسجيل دخول، مفيش تجاوز captcha
  أو paywall، مفيش صفحات سوشيال (فيسبوك/إنستجرام ما بتتفتحش أصلًا).
  الحظر بيظهر في تقرير الصحة والـ issue، وده دليل موثّق مش تخمين.
- **إعادة محاولة بس للأعطال المؤقتة** (شبكة، timeout، 408/425/5xx)
  بتراجع أسي (exponential backoff) مع احترام `Retry-After`.
- **قبل أي commit** اختبارات عقد البيانات بتشتغل
  (`test/price-refresh-runner.test.mjs` + `test/price-extract.test.mjs`)؛
  لو وقعت، مفيش commit والـ issue تتفتح.
- **مفيش أسرار في الريبو.** الـ workflow بيستخدم `GITHUB_TOKEN` المدمج
  بصلاحيات أقل ما يمكن (`contents: write` + `issues: write`).

ملحوظة صدق مهمة: المستخرج المدمج بيجدّد الصفوف اللي صفحاتها فيها سعر
منظّم. بائعين العروض/الفلايرز اللي أسعارهم جت من مجمّعات نصية غالبًا مش
هيتجدّدوا تلقائيًا بنفس الطريقة — صفوفهم هتقدم وتتعلّم «قديم» لحد ما
يتكتب لهم مستخرج مخصص في `scripts/extractors/` (العقد تحت). التدهور ده
بيبان في تقرير الصحة والـ issue، مش بيستخبى.

## خطوات أحمد — مرة واحدة، صفر تكلفة

1. **وصّل الملفات للفرع الافتراضي (default branch).** GitHub ما بيشغّلش
   جدول `schedule` إلا من الفرع الافتراضي للريبو (main عادة). طول ما
   الـ workflow على `muse/working` بس، الجدول مش هيشتغل لوحده. ادمج
   `muse/working` في main (أو خلّي الفرع الافتراضي هو اللي عليه الشغل).
2. **اتأكد إن Actions شغالة:** في الريبو على GitHub ← Settings ← Actions
   ← General: اختار "Allow all actions" (أو على الأقل actions بتاعة
   GitHub)، وفي "Workflow permissions" اختار "Read and write permissions"
   عشان الـ bot يقدر يعمل commit ويفتح issue.
3. **أول تشغيلة تجريبية (dry run):** تبويب Actions ← Price refresh ←
   Run workflow ← سيب Dry run مفعّلة ← Run. دي بتجلب وبتطلّع تقرير صحة
   من غير ما تعمل commit. افتح الـ run وشوف الملخص، ونزّل artifact
   `price-refresh-health-…` لو عايز التفاصيل بائع بائع.
4. **تشغيلة حقيقية:** نفس الخطوة بس اقفل Dry run. لو فيه أسعار اتغيّرت
   هتلاقي commit من `github-actions[bot]` بعنوان
   `data(prices): scheduled refresh …` على الفرع. لو مفيش تغيير، مفيش
   commit — ده الطبيعي مش عطل.
5. **(اختياري) تنبيه webhook:** لو عايز التنبيه يوصلك برّه GitHub، حط
   سر ريبو اسمه `PRICE_ALERT_WEBHOOK_URL` (Settings ← Secrets and
   variables ← Actions) فيه رابط POST بيستقبل JSON. من غيره التنبيه
   issue بس. السر بيتحط في إعدادات GitHub، عمره ما بيتحط في الكود.
6. **لو main محمي بقواعد فرع (branch protection)** بتطلب PR قبل الدمج،
   الـ bot مش هيعرف يدفع مباشرة والتشغيلة هتقع في خطوة الـ commit
   (والـ issue هتقول). الحل: اسمح لـ `github-actions[bot]` يتجاوز القاعدة
   في إعدادات الحماية، أو شيل شرط الـ PR عن الفرع ده.

بعد الخطوات دي مفيش حاجة تتعمل يدويًا: الجدول بيشتغل الاتنين والخميس،
وكل تشغيلة بتسيب أثر (commit لو فيه تغيير، artifact دايمًا، issue لو فيه
مشكلة).

## التكلفة

صفر. الريبو العام على GitHub Actions دقايقه مجانية بلا حد للرنرز
العادية؛ ولو الريبو بقى خاص، الخطة المجانية فيها 2000 دقيقة/شهر
والأتمتة دي ~8–9 تشغيلات/شهر، كل واحدة سقفها 20 دقيقة وشغلها الفعلي
دقايق قليلة (صفحات محدودة لكل بائع، طلب ورا طلب). مفيش سيرفر، مفيش
قاعدة بيانات، مفيش API مدفوع، ومفيش مفاتيح مدفوعة.

## حدود لازم تتعرف

- **الجدول بيقف لو الريبو ساكت 60 يوم** (قاعدة GitHub للريبو العام).
  commits الـ bot بتتحسب نشاط، بس لو الأسعار ما اتغيّرتش فترة طويلة
  ممكن الجدول يتعطّل؛ إعادة تفعيله زرار في تبويب Actions. الـ issue
  المفتوحة أو أي نشاط في الريبو بيمنع ده عمليًا.
- **commits الـ `GITHUB_TOKEN` ما بتشغّلش workflows تانية.** لو التطبيق
  بيتنشر بـ workflow نشر منفصل، تحديث البيانات مش هيشغّله لوحده؛ النشر
  من الفرع مباشرة (زي GitHub Pages من branch) بياخد التحديث عادي.
  الريبو حاليًا مفيهوش نشر تلقائي أصلًا — الأتمتة بتحدّث بيانات الريبو،
  والتطبيق بياخدها لما يتبني/يتنشر من الفرع المحدّث.
- **بائع جديد أو موقع غيّر شكله** محتاج مستخرج جديد/تعديل من بني آدم
  (أو وكيل) — الأتمتة بتبلّغ بالتدهور بس مش بتخترع حل. ده مقصود.
- **مواعيد cron بتتأخر أحيانًا** عند ضغط GitHub، وممكن تشغيلة تتخطى؛
  مرتين أسبوعيًا + نافذة حداثة 30 يوم بيستحملوا ده.

## إضافة مستخرج بائع جديد

حط ملف `scripts/extractors/<seller>.mjs` بيصدّر `seller` و`extract`:

```js
export const seller = 'Seller Name';
export async function extract({ today, fetchPage, log }) {
  const page = await fetchPage('https://seller.example/public-page');
  if (page.status !== 200) return [];
  // ارجع صفوف بنفس شكل data/extracted-prices.json:
  // { seller, ingredient, productName, priceEgp, pack, sourceUrl,
  //   observedAt: today, validFrom, validTo }
  return [/* … */];
}
```

`fetchPage` بيدّي نفس سياسة المعدل العادي وrobots والوقوف عند الحظر
(بيرمي `BlockedError` عند الحظر — سيبه يطلع، الـ runner هيعلّم البائع
محظور ويكمل الباقيين). كل صف راجع بيعدي تحقق صارم: سعر موجب معقول،
رابط HTTPS عام، تاريخ مش في المستقبل، والبائع مطابق. الصف الغلط بيترفض
وبيتحسب في تقرير الصحة، عمره ما بيتكتب. المستخرج له مهلة 10 دقايق
ووقوعه مش بيوقع التشغيلة.

تشغيل يدوي محلي (من غير commit، للتجربة):

```sh
node scripts/price-refresh-runner.mjs --dry-run
node scripts/price-refresh-runner.mjs --dry-run --only "Carrefour Egypt"
node --test test/price-refresh-runner.test.mjs
```

## لو الـ issue اتفتحت

اقرا ملخص الـ run اللي في الـ issue: كل بائع حالته (ok / blocked /
error / skipped) وعدد الصفوف المجددة والمرفوضة. `blocked` يعني الموقع
رفضنا — ما بنلتفش، يا إما نستنى التشغيلة الجاية يا إما البائع يتشال من
التجديد التلقائي وصفوفه تقدم بعلامة «قديم». `error` متكرر لبائع واحد
غالبًا معناه شكل الموقع اتغيّر ومستخرجه محتاج تعديل. اقفل الـ issue بعد
المعالجة؛ فشل جديد بعدها هيفتح واحدة جديدة.

## Workflow file (pending Ahmed: integration cannot write .github/workflows)
```yaml
# Kaffini price refresh — self-running automation (docs/AUTOMATION.md).
# Runs on free GitHub Actions minutes: no server, no agent, no paid service.
# NOTE: GitHub only fires `schedule` from the repository's DEFAULT branch,
# so this file must reach the default branch (main) before the cron lives.
name: Price refresh

on:
  schedule:
    # Mon + Thu 04:17 UTC (~06:17 Cairo winter / 07:17 summer). Twice a week
    # keeps prices inside the app's 30-day freshness window at an ordinary
    # request rate; flyer prices turn over weekly.
    - cron: '17 4 * * 1,4'
  workflow_dispatch:
    inputs:
      dry_run:
        description: 'Dry run (fetch + health report, commit nothing)'
        type: boolean
        default: true
      only:
        description: 'Only these sellers (comma-separated, empty = all)'
        type: string
        default: ''

# Least privilege: commit refreshed data, open a failure issue. Nothing else.
permissions:
  contents: write
  issues: write

# Never two refreshes at once (ordinary rate + no push races); queue instead.
concurrency:
  group: price-refresh
  cancel-in-progress: false

jobs:
  refresh:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    env:
      # Optional alert hook: set the PRICE_ALERT_WEBHOOK_URL repo secret to
      # POST the health summary somewhere (Telegram/Discord/etc. bridge).
      # Unset = no webhook, issue-only alerts. No secret lives in the repo.
      PRICE_ALERT_WEBHOOK_URL: ${{ secrets.PRICE_ALERT_WEBHOOK_URL }}
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0 # push-retry rebase needs history

      - uses: actions/setup-node@v4
        with:
          node-version: '20' # runner needs global fetch; zero npm dependencies

      - name: Refresh prices (per-seller isolation, stop-on-block)
        id: refresh
        timeout-minutes: 20
        env:
          DRY_RUN: ${{ inputs.dry_run }}
          ONLY: ${{ inputs.only }}
        run: |
          set +e
          args=(--health-out price-refresh-health.json --summary-md price-refresh-summary.md)
          if [ "$DRY_RUN" = "true" ]; then args+=(--dry-run); fi
          if [ -n "$ONLY" ]; then args+=(--only "$ONLY"); fi
          node scripts/price-refresh-runner.mjs "${args[@]}"
          rc=$?
          set -e
          if [ -f price-refresh-health.json ]; then
            echo "degraded=$(jq -r '.degraded' price-refresh-health.json)" >> "$GITHUB_OUTPUT"
            echo "data_changed=$(jq -r '.dataChanged' price-refresh-health.json)" >> "$GITHUB_OUTPUT"
          else
            echo "degraded=true" >> "$GITHUB_OUTPUT"
            echo "data_changed=false" >> "$GITHUB_OUTPUT"
          fi
          exit "$rc"

      - name: Health summary
        if: always()
        run: |
          if [ -f price-refresh-summary.md ]; then
            cat price-refresh-summary.md >> "$GITHUB_STEP_SUMMARY"
          fi

      - name: Upload health report
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: price-refresh-health-${{ github.run_id }}
          path: |
            price-refresh-health.json
            price-refresh-summary.md
          if-no-files-found: ignore
          retention-days: 30

      # Refreshed data must still satisfy the app's price contract before
      # anything is committed.
      - name: Verify data contract
        id: tests
        if: always()
        timeout-minutes: 5
        run: node --test test/price-refresh-runner.test.mjs test/price-extract.test.mjs

      - name: Commit changed data only
        if: >-
          steps.refresh.outcome == 'success' && steps.tests.outcome == 'success'
          && inputs.dry_run != true
        timeout-minutes: 5
        run: |
          git config user.name 'github-actions[bot]'
          git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
          git add data/extracted-prices.json data/price-refresh-health.json
          if git diff --cached --quiet; then
            echo 'No price or health-status change; nothing to commit.'
            exit 0
          fi
          git commit -m "data(prices): scheduled refresh $(date -u +%F)"
          # Push with rebase retries/backoff in case the branch moved.
          for attempt in 1 2 3; do
            if git push origin "HEAD:${GITHUB_REF_NAME}"; then
              echo "Pushed on attempt ${attempt}."
              exit 0
            fi
            echo "Push failed (attempt ${attempt}); rebasing and backing off."
            git pull --rebase origin "${GITHUB_REF_NAME}" || exit 1
            sleep $((attempt * 15))
          done
          echo 'Push failed after 3 attempts.'
          exit 1

      # Failure/degraded alert: one open issue, updated in place — never a
      # new issue per run. Closing it re-arms the alert for the next failure.
      - name: Open or update failure issue
        if: >-
          always() && (steps.refresh.outcome == 'failure'
          || steps.tests.outcome == 'failure'
          || steps.refresh.outputs.degraded == 'true')
        timeout-minutes: 5
        env:
          GH_TOKEN: ${{ github.token }}
        run: |
          title='Price refresh needs attention'
          body_file="$(mktemp)"
          {
            echo "Scheduled price refresh reported a problem on $(date -u +%F)."
            echo
            echo "Run: ${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}"
            echo
            if [ -f price-refresh-summary.md ]; then cat price-refresh-summary.md; fi
            echo
            echo 'Blocked sellers are stopped on purpose (no bypass). Rows nobody'
            echo 'refreshed keep their recorded date and stale-demote in the app.'
            echo 'See docs/AUTOMATION.md for what to check. Close this issue once'
            echo 'handled; a later failure opens a fresh one.'
          } > "$body_file"
          existing="$(gh issue list --state open --search "in:title ${title}" \
            --json number,title --jq "[.[] | select(.title == \"${title}\")][0].number // empty")"
          if [ -n "$existing" ]; then
            gh issue edit "$existing" --body-file "$body_file"
            echo "Updated issue #${existing}."
          else
            gh issue create --title "$title" --body-file "$body_file"
          fi

      - name: Optional webhook alert
        if: >-
          always() && env.PRICE_ALERT_WEBHOOK_URL != ''
          && (steps.refresh.outcome == 'failure' || steps.refresh.outputs.degraded == 'true')
        timeout-minutes: 2
        run: |
          payload='{"text":"Kaffini price refresh degraded or failed — see GitHub issue and Actions run."}'
          if [ -f price-refresh-health.json ]; then
            payload="$(jq -c '{text: "Kaffini price refresh degraded or failed", health: {today, degraded, totals}}' price-refresh-health.json)"
          fi
          curl --fail --silent --show-error --max-time 20 \
            -H 'Content-Type: application/json' \
            -d "$payload" "$PRICE_ALERT_WEBHOOK_URL"
```
