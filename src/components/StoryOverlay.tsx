import React from 'react';
import { CHAPTERS, LENS_OPTIONS, type LensMode } from '../data/chapters';

interface StoryOverlayProps {
  scrollProgress: number;
  introProgress: number;
  activeLens: LensMode;
  onSelectLens: (lens: LensMode) => void;
}

interface BandState {
  opacity: number;
  localP: number;
  active: boolean;
}

function computeChapterBand(scrollProgress: number, idx: number, total: number): BandState {
  const slice = 1 / total;
  const start = idx * slice;
  const end = (idx + 1) * slice;
  const mid = (start + end) * 0.5;
  // Strict non-overlapping dissolve (hard-zero crossing gap) -> zero double-exposed text collisions!
  const gap = slice * 0.045;
  const fade = slice * 0.16;

  let alpha = 0;

  if (idx === 0) {
    const exitEnd = end - gap;
    const exitStart = exitEnd - fade;
    if (scrollProgress <= exitStart) {
      alpha = 1;
    } else if (scrollProgress < exitEnd) {
      alpha = 1 - (scrollProgress - exitStart) / fade;
    }
  } else if (idx === total - 1) {
    const enterStart = start + gap;
    const enterEnd = enterStart + fade;
    if (scrollProgress >= enterEnd) {
      alpha = 1;
    } else if (scrollProgress > enterStart) {
      alpha = (scrollProgress - enterStart) / fade;
    }
  } else {
    const enterStart = start + gap;
    const enterEnd = enterStart + fade;
    const exitEnd = end - gap;
    const exitStart = exitEnd - fade;

    if (scrollProgress >= enterEnd && scrollProgress <= exitStart) {
      alpha = 1;
    } else if (scrollProgress > enterStart && scrollProgress < enterEnd) {
      alpha = (scrollProgress - enterStart) / fade;
    } else if (scrollProgress > exitStart && scrollProgress < exitEnd) {
      alpha = 1 - (scrollProgress - exitStart) / fade;
    }
  }

  const clampedAlpha = Math.max(0, Math.min(1, alpha));
  const localP = Math.max(-1.2, Math.min(1.2, (scrollProgress - mid) / (slice * 0.5)));

  return {
    opacity: clampedAlpha,
    localP,
    active: clampedAlpha > 0.35,
  };
}

export const StoryOverlay: React.FC<StoryOverlayProps> = ({
  scrollProgress,
  introProgress,
  activeLens,
  onSelectLens,
}) => {
  // Cold-open text lock: quiet 19mm spark caption during 0.14..0.60,
  // then the single unified editorial lane fades cleanly in once hands settle (0.68..0.95).
  const sparkCaptionOpacity =
    Math.max(0, Math.min(1, (introProgress - 0.10) / 0.12)) *
    Math.max(0, Math.min(1, (0.43 - introProgress) / 0.10));

  const laneReveal = Math.max(0, Math.min(1, (introProgress - 0.68) / 0.24));

  return (
    <>
      {/* Scrollable runway driving Lenis & scrub progress across 9 beats */}
      <div className="scroll-track" aria-hidden="true">
        {CHAPTERS.map((ch, idx) => (
          <section key={ch.id} id={ch.id} data-chapter-index={idx} className="chapter-section" />
        ))}
      </div>

      {/* Cold-Open Information Gap Trigger (0.8s - 2.6s): purely the 19 mm gap before hands assemble */}
      {sparkCaptionOpacity > 0.01 && (
        <div
          className="cold-open-spark-label"
          style={{ opacity: sparkCaptionOpacity }}
          aria-hidden="true"
        >
          <span className="cold-open-measure">Δ = 19 MM</span>
          <span className="cold-open-sub">SISTINE CHAPEL · 1511</span>
        </div>
      )}

      {/* ONE UNIFIED EDITORIAL LANE — zero split-attention, zero 3D hand engravings, zero boxed cards.
          Strictly anchored in the calm lower 26% negative space with APCA |Lc| >= 85 contrast. */}
      <main className="kinetic-stage">
        {CHAPTERS.map((ch, idx) => {
          const isOpening = idx === 0;
          const isCoda = idx === CHAPTERS.length - 1;
          const { opacity, localP, active } = computeChapterBand(
            scrollProgress,
            idx,
            CHAPTERS.length,
          );

          const effectiveOpacity = isOpening ? opacity * laneReveal : opacity;
          const driftY = localP * -12;
          const visible = effectiveOpacity > 0.01;

          // Ensure each beat's surface ink matches its exact luminance (even mid-transition)
          const effectiveSurface =
            isCoda && activeLens !== 'fresco' ? 'dark' : ch.surface;

          return (
            <div
              key={ch.id}
              data-chapter-layer={idx}
              data-chapter-theme={effectiveSurface}
              aria-hidden={!active || effectiveOpacity < 0.2}
              className="kinetic-chapter"
              style={{
                opacity: effectiveOpacity,
                visibility: visible ? 'visible' : 'hidden',
              }}
            >
              <div
                className="editorial-lane"
                style={{
                  transform: `translate3d(-50%, ${driftY.toFixed(1)}px, 0)`,
                }}
              >
                <div className="editorial-kicker">
                  <span className={`kinetic-index--${ch.accent}`}>{ch.kicker}</span>
                  <span className="editorial-sep" aria-hidden="true">·</span>
                  <span className="editorial-beat-name">{ch.title}</span>
                </div>

                {isOpening ? (
                  <>
                    <h1 className="editorial-hero-title">{ch.title}</h1>
                    <p className="editorial-stanza">{ch.premise}</p>
                  </>
                ) : (
                  <p className="editorial-stanza">{ch.stanza}</p>
                )}

                <p className="editorial-attribution">{ch.attribution}</p>

                {isCoda && (
                  <div
                    className="lens-rail"
                    role="group"
                    aria-label="Explore philosophical lens"
                    style={{ pointerEvents: active ? 'auto' : 'none' }}
                  >
                    {LENS_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={`lens-link ${opt.id === 'silicon' ? 'lens-link--silicon' : ''} ${
                          activeLens === opt.id ? 'lens-link--active' : ''
                        }`}
                        onClick={() => onSelectLens(opt.id)}
                        title={opt.subtitle}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </main>
    </>
  );
};
