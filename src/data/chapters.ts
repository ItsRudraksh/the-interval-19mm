export type LensMode = 'fresco' | 'projection' | 'silence' | 'silicon';

export type ActId = 'I' | 'II' | 'III';

export interface ChapterData {
  id: string;
  index: string;
  act: ActId;
  actTitle: string;
  title: string;
  kicker: string;
  /** Plain-English establishing premise shown on Beat 01 */
  premise?: string;
  /** Single unified poetic & causally linked stanza (1–2 lines, weight 500) */
  stanza: string;
  /** Quiet 1-line historical/philosophical footnote */
  attribution: string;
  accent: 'gold' | 'crimson' | 'ash' | 'cyan';
  surface: 'light' | 'dark';
}

export const CHAPTERS: ChapterData[] = [
  {
    id: 'the-19mm-seam',
    index: '01',
    act: 'I',
    actTitle: 'The Plaster',
    title: 'The Interval',
    kicker: 'ACT I · THE PLASTER · 01 / 09',
    premise:
      'Michelangelo painted God and Adam nineteen millimetres apart (1511). Scroll to cross the gap they never closed.',
    stanza:
      'Wet lime hardens around nineteen millimetres of unclosed air—the exact distance where waking begins.',
    attribution: 'Sistine Chapel · 16 Giornate · 1511',
    accent: 'gold',
    surface: 'light',
  },
  {
    id: 'by-subtraction',
    index: '02',
    act: 'I',
    actTitle: 'The Plaster',
    title: 'By Subtraction',
    kicker: 'ACT I · THE PLASTER · 02 / 09',
    stanza:
      'Therefore, to see what holds the reach alive, we strip away the wet stone—leaving only muscle, wrist, and hunger.',
    attribution: 'Michelangelo · Rime 152 (Per Levar)',
    accent: 'gold',
    surface: 'light',
  },
  {
    id: 'the-chiasm',
    index: '03',
    act: 'I',
    actTitle: 'The Plaster',
    title: 'The Chiasm',
    kicker: 'ACT I · THE PLASTER · 03 / 09',
    stanza:
      'But when both fingertips tremble across the same meridian, which hand is the maker and which is the mirror?',
    attribution: 'Maurice Merleau-Ponty · Écart · 1964',
    accent: 'gold',
    surface: 'dark',
  },
  {
    id: 'the-crimson-shroud',
    index: '04',
    act: 'II',
    actTitle: 'The Mirror',
    title: 'The Crimson Shroud',
    kicker: 'ACT II · THE MIRROR · 04 / 09',
    stanza:
      'Therefore, pull back along the bridge—the crimson mantle resolves into the exact silhouette of a human brain.',
    attribution: 'Ludwig Feuerbach, 1841 · Frank Meshberger, 1990',
    accent: 'crimson',
    surface: 'dark',
  },
  {
    id: 'the-mute-plaster',
    index: '05',
    act: 'II',
    actTitle: 'The Mirror',
    title: 'The Mute Plaster',
    kicker: 'ACT II · THE MIRROR · 05 / 09',
    stanza:
      'But if heaven is a projection of our own cortex, what remains when the right hand turns to ash and withdraws?',
    attribution: 'Michelangelo, Epigram 247 · Albert Camus, 1942',
    accent: 'ash',
    surface: 'dark',
  },
  {
    id: 'the-borrowed-spark',
    index: '06',
    act: 'II',
    actTitle: 'The Mirror',
    title: 'The Borrowed Spark',
    kicker: 'ACT II · THE MIRROR · 06 / 09',
    stanza:
      'Therefore, we step into the maker’s chair—summoning a synthetic echo across the glass to answer back.',
    attribution: 'Mary Shelley · Frankenstein · 1818',
    accent: 'cyan',
    surface: 'dark',
  },
  {
    id: 'the-unclosed-seam',
    index: '07',
    act: 'III',
    actTitle: 'The Interval',
    title: 'The Unclosed Seam',
    kicker: 'ACT III · THE INTERVAL · 07 / 09',
    stanza:
      'Yet whether carved in stone, flesh, or silicon, the two hands hesitate—the same nineteen millimetres refuse to fuse.',
    attribution: 'Rainer Maria Rilke · First Elegy · 1923',
    accent: 'cyan',
    surface: 'dark',
  },
  {
    id: 'return-to-stone',
    index: '08',
    act: 'III',
    actTitle: 'The Interval',
    title: 'Return to Stone',
    kicker: 'ACT III · THE INTERVAL · 08 / 09',
    stanza:
      'Because closing the fissure would end consciousness itself—the current survives only inside the distance.',
    attribution: 'Buon Fresco · Intonaco & Lime',
    accent: 'gold',
    surface: 'light',
  },
  {
    id: 'the-open-gap',
    index: '09',
    act: 'III',
    actTitle: 'The Interval',
    title: 'The Open Gap',
    kicker: 'ACT III · THE INTERVAL · 09 / 09',
    stanza:
      'We return to the first frame, transformed: touch nothing—the spark lives in the interval we keep open.',
    attribution: 'Δ = 19 MM · Live Sculpture',
    accent: 'gold',
    surface: 'light',
  },
];

export const LENS_OPTIONS: { id: LensMode; label: string; subtitle: string }[] = [
  { id: 'fresco', label: '01 Fresco', subtitle: 'Sunlit cracked lime plaster vault' },
  { id: 'projection', label: '02 Shroud', subtitle: 'Crimson anatomical brain mirror' },
  { id: 'silence', label: '03 Ash', subtitle: 'Charred basalt & convection embers' },
  { id: 'silicon', label: '04 Reliquary', subtitle: 'Obsidian & molten-gold fissures' },
];
