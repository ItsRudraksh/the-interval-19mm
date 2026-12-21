import React from 'react';
import { CHAPTERS } from '../data/chapters';

interface ChapterHUDProps {
  activeChapter: number;
  scrollProgress: number;
  introProgress: number;
  debugVisible: boolean;
  audioEnabled: boolean;
  onToggleDebug: () => void;
  onToggleAudio: () => void;
  onJumpToChapter: (index: number) => void;
}

export const ChapterHUD: React.FC<ChapterHUDProps> = ({
  activeChapter,
  scrollProgress,
  introProgress,
  debugVisible,
  audioEnabled,
  onToggleDebug,
  onToggleAudio,
  onJumpToChapter,
}) => {
  const current = CHAPTERS[activeChapter] ?? CHAPTERS[0];
  // Fade HUD chrome in cleanly only after the cold-open hands coalesce (prevents Frame-1 clutter)
  const hudOpacity = Math.max(0, Math.min(1, (introProgress - 0.72) / 0.24));

  return (
    <>
      <header
        className="hud-top"
        style={{ opacity: hudOpacity, pointerEvents: hudOpacity > 0.5 ? 'none' : 'none' }}
      >
        <div className="hud-brand">
          <span className="hud-brand-title">The Interval</span>
          <span className="hud-brand-sub">
            ACT {current.act} · {current.index} / 09 · {current.title}
          </span>
        </div>

        <div className="hud-status" style={{ pointerEvents: hudOpacity > 0.5 ? 'auto' : 'none' }}>
          <span>{(scrollProgress * 100).toFixed(0)}%</span>
          <button
            type="button"
            className={`hud-pill ${audioEnabled ? 'hud-pill--active' : ''}`}
            onClick={onToggleAudio}
            aria-pressed={audioEnabled}
          >
            {audioEnabled ? 'SOUND ON [M]' : 'SOUND [M]'}
          </button>
          <button
            type="button"
            className={`hud-pill ${debugVisible ? 'hud-pill--active' : ''}`}
            onClick={onToggleDebug}
            aria-pressed={debugVisible}
          >
            GPU [D]
          </button>
        </div>
      </header>

      {/* Persistent 3-Act / 9-Beat Scale Rail */}
      <nav
        className="chapter-rail"
        aria-label="Act and beat navigation"
        style={{ opacity: hudOpacity, pointerEvents: hudOpacity > 0.5 ? 'auto' : 'none' }}
      >
        {CHAPTERS.map((ch, idx) => {
          const isActive = idx === activeChapter;
          const isActStart = idx === 0 || CHAPTERS[idx - 1].act !== ch.act;
          return (
            <React.Fragment key={ch.id}>
              {isActStart && (
                <span className="rail-act-tag" aria-hidden="true">
                  ACT {ch.act}
                </span>
              )}
              <button
                type="button"
                className={`rail-dot ${isActive ? 'rail-dot--active' : ''} ${
                  ch.accent === 'cyan'
                    ? 'rail-dot--cyan'
                    : ch.accent === 'crimson'
                      ? 'rail-dot--crimson'
                      : ''
                }`}
                onClick={() => onJumpToChapter(idx)}
                aria-label={`Jump to Act ${ch.act}, beat ${ch.index}: ${ch.title}`}
                aria-current={isActive ? 'step' : undefined}
              >
                <span>{ch.index}</span>
                <span className="rail-dot-bar" />
              </button>
            </React.Fragment>
          );
        })}
      </nav>

      <div
        className={`scroll-cue ${scrollProgress > 0.03 || introProgress < 0.85 ? 'scroll-cue--hidden' : ''}`}
        aria-hidden="true"
      >
        <span>Scroll to enter the gap</span>
        <span className="scroll-cue-line" />
      </div>
    </>
  );
};
