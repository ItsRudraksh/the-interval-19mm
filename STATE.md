# STATE.md — The Interval (v5)

- **Version**: v5 (Built, Visually Verified, Packaged & Synced — 2026-12-22)
- **Hardware Target**: Windows 11, Ryzen 5 5600H, NVIDIA RTX 3050 Laptop (4 GB VRAM), 1920×1080 @ 120 Hz, Desktop Brave / Chrome WebGPU.
- **Verified Hardware Baseline (v4 RTX 3050 Recording)**: `120 fps (8.34 ms)`, `WebGPU`, `nvidia · ampere`, `86,096` particles, `2` draw calls, `DPR 1.25×`. v5 adds `0` draw calls, `1.38 MB` VRAM (`0.035%` of 4 GB), and `1,024 B` bone UBO.
- **VM Automated Verification (v5 Pass 2)**:
  - `npm run typecheck`: PASS (0 errors)
  - `npm run lint`: PASS (0 errors, 0 warnings)
  - `npm run build`: PASS (`55` modules, `dist/assets/index-Y4DSmB9Q.js` `357.05 kB` gzip)
  - `node scripts/verify.mjs`: PASS (exit 0, strict WebGPU gate verified, `0` `<article>` boxes, `0` console errors, `0` page errors across Cold Open spark, Cold Open coalescence, all 9 Beats, and Coda Reliquary + Debug toggle; editorial lane strictly in lower `857px–928px` band on 1080p).
- **Visual Audit Checks Passed**:
  - Cold open (`00a_cold_open_spark.png`): Deep Sistine darkness + luminous vertical 19 mm spark + crisp `Δ = 19 MM`.
  - Coalescence (`00b_cold_open_coalesce.png`): Swirling lime-plaster glyph assembly.
  - Articulated hand acting: Visible recoil in Beat 04 (`04_act2_crimson_shroud.png`), solitude curl in Beat 05 (`05_act2_mute_plaster.png`), palm-up offering vs. synthetic counter-reach in Beat 06 (`06_act2_borrowed_spark.png`).
  - Loop closure (`09_act3_coda_open_gap.png`): Exact Frame-1 sunlit fresco return with frameless `01 FRESCO · 02 SHROUD · 03 ASH · 04 RELIQUARY` switcher.
- **Pending**: User hardware test on RTX 3050 (Desktop Brave) to verify live 120 FPS telemetry, 4.5s cold open pacing, articulated hand acting, and single-lane legibility at 100% zoom.
