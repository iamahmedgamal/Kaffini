# PWA icon — proposal for Ahmed's approval (NOT wired in)

Status: **proposal only.** `web/manifest.webmanifest` still ships
`"icons": []` and nothing here is precached or referenced by the app.
No install prompt should be claimed until Ahmed approves an icon.

## The mark, from the existing identity only

- Full-bleed olive `#324B32` (manifest `theme_color`, `--green`).
- The initial **ك** of كفّيني in warm cream `#F9F2E3`
  (manifest `background_color`, `--cream`), set in a Kufi-style bold
  face to match the ledger character of the UI.
- One tomato `#B94135` shadda ( ّ ) above the glyph — the shadda in
  كفّيني itself, using the identity's sparse accent exactly once.
- No new colour, no invented logo system, no external asset: the PNGs
  were rendered locally from these three identity colours.
- Glyph + shadda sit inside the central 80% so the same artwork is
  safe as a maskable icon (circle/squircle crops keep the ك whole).
- Cream on olive contrast is the same pair the app already uses for
  its primary surfaces; the tomato shadda is decorative accent, the
  ك carries recognition alone at 192px (checked visually at 192).

## Files

- `icon-192.png.b64`, `icon-512.png.b64`, `icon-maskable-512.png.b64`
  — base64 text of the 192/512/maskable PNGs (snapshot push is UTF-8
  only; decode with `base64 -d` to recover the exact PNGs).
- `icon.svg` — editable source sketch (text-based; the PNGs are the
  authoritative rendering because SVG text depends on local fonts).

## If Ahmed approves — exact wiring (one small commit)

1. Decode the three `.b64` files and copy the PNGs to `web/` (`icon-192.png`, `icon-512.png`,
   `icon-maskable-512.png`).
2. Manifest: replace `"icons": []` with

   ```json
   "icons": [
     {"src": "./icon-192.png", "sizes": "192x192", "type": "image/png"},
     {"src": "./icon-512.png", "sizes": "512x512", "type": "image/png"},
     {"src": "./icon-maskable-512.png", "sizes": "512x512",
      "type": "image/png", "purpose": "maskable"}
   ]
   ```
3. Add the three paths to the SW `PRECACHE` allowlist, add `.png` to
   `SHELL_CONTENT_TYPES` (`image/png`), and bump SW `VERSION`.
4. Update the icon-gate tests (`pwa.test.mjs`, `pwa-round7`,
   `pwa-build-round8`, `docs-round5`) from `icons == []` to the
   declared set, and regenerate the standalone demo.
5. Verify a real install prompt + home-screen icon on a device —
   still unproven until then.
