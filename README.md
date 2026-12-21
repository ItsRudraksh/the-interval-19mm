# The Interval — *The Creation of Adam* (v5)

An interactive, philosophy-centered **WebGPU** live-sculpture scrollytelling experience translating Michelangelo's *The Creation of Adam* (Sistine Chapel, 1511) into a unified 3-Act / 9-Beat causal narrative loop.

## What's New in v5
- **4.5-Second Cinematic Particle-Coalescence Cold Open**: Opens in Sistine darkness (`0.0–0.8s`), ignites the luminous `Δ = 19 MM` gap hairline (`0.8–1.8s`), swirls 72,000 lime-plaster glyphs inward into the sculpted hands while dollying back from the macro gap (`1.8–3.4s`), and lifts Adam's index finger from a resting curl into the iconic reach as the Frame-1 premise locks (`3.4–4.5s`). Interruptible on first scroll/key; supports `?skipIntro=1` and `prefers-reduced-motion`.
- **Complete 3-Act / 9-Beat Causally Linked Storytelling Loop**:
  - **Act I · The Plaster**: `01 The Interval` → `02 By Subtraction` → `03 The Chiasm`
  - **Act II · The Mirror**: `04 The Crimson Shroud` → `05 The Mute Plaster` → `06 The Borrowed Spark`
  - **Act III · The Interval**: `07 The Unclosed Seam` → `08 Return to Stone` → `09 The Open Gap` (returns visually to Frame 1 with unlocked lens switcher)
- **ONE Unified High-Contrast Editorial Lane (Zero Split-Attention, Zero Boxed Cards)**: All competing 3D hand engravings and duplicate stacked quotes are removed. Copy sits in one frameless lower negative-space lane with copy-space camera framing and shader-level feather-edge luminance clamping (`APCA |Lc| ≥ 85` / WCAG AAA at 100% zoom).
- **GPU-Driven 16-Bone Articulated Hand Kinematics (0 Extra Draw Calls)**: 8 anatomical bones per hand (`Forearm → Wrist → Palm → Thumb Prox/Dist → Index Prox/Dist → Lower Fingers`) precomputed via hierarchical FK on CPU (`~0.002 ms`) and applied via 2-bone Linear Blend Skinning in Three.js TSL `positionNode` (`1.38 MB` VRAM, preserving `2` draw calls and locked 120 FPS on RTX 3050).
- **Sistine Cathedral Choir Audio (`M` key)**: Preserves v4's 5.2s stereo `ConvolverNode` + 4-voice SATB formant choir + Arvo Pärt *tintinnabuli* harmony, adding a synchronized cold-open sub-bass → harmonic bloom.

## Running Locally (Windows 11 · PowerShell 7+)
```powershell
pwsh -File .\run.ps1
```
Or manually:
```bash
npm install
npm run build
npm run preview -- --host 127.0.0.1 --port 4173
```
Open `http://127.0.0.1:4173` in **Desktop Brave** or **Google Chrome** with hardware acceleration and WebGPU enabled.

## Controls
- **Scroll / Wheel / Right 3-Act Rail**: Scrub through Acts I–III (9 beats)
- **Pointer Move / Click**: Fluid curl-vortex dust displacement & 19 mm gap shockwave
- **`M` key**: Toggle procedural Sistine cathedral choir audio
- **`D` key**: Toggle live GPU / FPS telemetry overlay (hidden by default on load)
