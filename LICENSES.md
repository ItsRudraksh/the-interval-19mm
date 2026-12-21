# Font & Asset Licenses

All fonts are self-hosted in `public/fonts/` and licensed under the **SIL Open Font License 1.1 (OFL-1.1)**, which permits commercial and non-commercial redistribution, self-hosting, and derivative SDF/MSDF texture atlas generation.

## 1. Instrument Serif
- **Designer / Foundry**: Rodrigo Fuenzalida / Instrument
- **Source**: https://github.com/Instrument/instrument-serif
- **License**: SIL Open Font License 1.1 (`public/fonts/InstrumentSerif-OFL.txt`)
- **Usage**: Primary display headlines and the 2048×2048 SDF typographic particle atlas used to render the reaching hands.

## 2. Uncut Sans
- **Designer / Foundry**: Kasper Nordkvist / UNCUT.wtf
- **Source**: https://github.com/kaspernordkvist/uncut_sans
- **License**: SIL Open Font License 1.1 (`public/fonts/UncutSans-LICENSE.txt`)
- **Usage**: Editorial body copy, philosophical essays, and chapter captions.

## 3. Geist Mono
- **Designer / Foundry**: Vercel & Basement Studio
- **Source**: https://github.com/vercel/geist-font
- **License**: SIL Open Font License 1.1 (`public/fonts/GeistMono-OFL.txt`)
- **Usage**: Fresco coordinates, chapter indices, citations, and the toggleable FPS/GPU performance debug overlay.

## 4. Reference Artwork Source
- **Work**: Michelangelo Buonarroti, *The Creation of Adam* (detail of the hands), Sistine Chapel ceiling, c. 1511–1512.
- **Source File**: Wikimedia Commons `File:Creation_of_Adam_(Michelangelo)_Detail.jpg` (1400×1047).
- **Status**: Public Domain (`PD-Art`). Used exclusively offline at build time to compute Sobel edge contours, chiaroscuro luminance, and plaster fracture coordinates for the 72,000-particle point cloud.
