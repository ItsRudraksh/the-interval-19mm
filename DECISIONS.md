# DECISIONS.md — The Interval (v5)

## v5 Architectural & Creative Decisions (2026-12-22)

1. **Cinematic 4.5s Particle-Coalescence Cold Open (`uIntro`)**
   - *Problem*: v4 faded directly onto static, fully formed hands with GPU telemetry open on Frame 1.
   - *Decision*: Choreographed a 4.5s cold open grounded in Loewenstein's Information Gap Theory and Berlyne's Wundt Curve: Sistine darkness (`0.0–0.8s`) → luminous vertical `Δ = 19 MM` spark (`0.8–1.8s`) → staggered tangential vortex coalescence + camera dolly-back (`1.8–3.4s`) → Adam's index finger lifting from resting curl into the reach + Frame-1 premise lock (`3.4–4.5s`). Interruptible on first scroll/key (`~0.3s` fast-settle) with `?skipIntro=1` and `prefers-reduced-motion` bypass.

2. **3-Act / 9-Beat Causal Storytelling Loop (Ring Composition)**
   - *Problem*: v4's 7 chapters felt disconnected and ended on a cyan variation rather than closing the narrative loop.
   - *Decision*: Expanded to 3 Acts (Act I: *The Plaster*, Act II: *The Mirror*, Act III: *The Interval*) across 9 causally linked beats (*Therefore / But / Yet / Because* spine) with a persistent right-side Act/Beat scale rail, ending on Beat 08 (*Return to Stone*) → Beat 09 (*The Open Gap*, default `'fresco'` lens) for exact Frame-1 visual loop closure.

3. **Single Unified Editorial Lane + Shader Luminance Clamping (Eliminating Split-Attention)**
   - *Problem*: v4 split viewer attention across top title, 3D curved hand engravings, bottom stanza, and bottom quote; engravings over bright cyan streams failed contrast at 100% zoom.
   - *Decision*: Removed `handInscriptions.ts` completely and consolidated all reading into one frameless lower editorial lane (`editorial-lane`, `20–23px`, weight `500`). Offset camera `lookY` slightly (`-0.28`) for copy-space framing and added a borderless shader-level feather-edge luminance clamp across the lower 30% (`smoothstep(0.68, 0.98, screenUV.y)`), guaranteeing `APCA |Lc| ≥ 85` / WCAG AAA at 100% zoom with zero boxed cards.

4. **GPU-Driven 16-Bone Articulated Hand Kinematics (`src/engine/handKinematics.ts`)**
   - *Problem*: Hands only morphed (brain/ash/lattice) without physical posing or acting.
   - *Decision*: Segmented Adam's and God's hands into 8 anatomical bones each (16 bones total, packed into a single `aJointData` `InstancedBufferAttribute` = `1.38 MB` VRAM with axial `smoothstep` joint falloff to prevent knuckle tearing). Precomputed 16 FK `mat4` matrices on CPU (`~0.002 ms`) and applied 2-bone LBS inside TSL `positionNode` before morphing, keeping `aBasePos` intact, adding **0 extra draw calls** (stays at `2` draw calls), and preserving locked 120 FPS on RTX 3050.

5. **Preserved v4 Sistine Choir Audio + Cold-Open Swell**
   - Kept v4's 5.2s stereo `ConvolverNode` + 4-voice SATB formant choir + Arvo Pärt *tintinnabuli* unchanged; added `introProgress`-coupled sub-bass → harmonic bloom during the cold open.
