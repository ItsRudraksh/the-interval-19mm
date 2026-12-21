import React, { useEffect, useRef, useState, useCallback } from 'react';
import Lenis from 'lenis';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { CreationSceneController, type TelemetrySnapshot } from './engine/sceneController';
import { UnsupportedWebGPU } from './components/UnsupportedWebGPU';
import { DebugOverlay } from './components/DebugOverlay';
import { ChapterHUD } from './components/ChapterHUD';
import { StoryOverlay } from './components/StoryOverlay';
import { CHAPTERS, type LensMode } from './data/chapters';

gsap.registerPlugin(ScrollTrigger);

const INITIAL_TELEMETRY: TelemetrySnapshot = {
  fps: 0,
  frameMs: 0,
  gpuName: 'Initializing...',
  backend: 'WebGPU',
  particles: 86096,
  scrollProgress: 0,
  chapterIndex: 0,
  dpr: 1,
};

export const App: React.FC = () => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<CreationSceneController | null>(null);
  const lenisRef = useRef<Lenis | null>(null);

  const [ready, setReady] = useState(false);
  const [unsupportedReason, setUnsupportedReason] = useState<string | null>(null);
  const [debugVisible, setDebugVisible] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(INITIAL_TELEMETRY);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [introProgress, setIntroProgress] = useState(0);
  const [activeChapter, setActiveChapter] = useState(0);
  // Default Coda lens is 'fresco' so Beat 09 closes the loop visually back to Frame 1
  const [activeLens, setActiveLens] = useState<LensMode>('fresco');

  const handleSelectLens = useCallback((lens: LensMode) => {
    setActiveLens(lens);
    controllerRef.current?.setLensOverride(lens);
  }, []);

  const handleToggleAudio = useCallback(() => {
    const next = controllerRef.current?.toggleAudio() ?? false;
    setAudioEnabled(next);
  }, []);

  const handleJumpToChapter = useCallback((idx: number) => {
    controllerRef.current?.accelerateIntro();
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const total = CHAPTERS.length;
    const targetProgress = idx <= 0 ? 0 : idx >= total - 1 ? 1 : (idx + 0.5) / total;
    const targetY = targetProgress * maxScroll;

    if (lenisRef.current) {
      lenisRef.current.scrollTo(targetY, { duration: 1.2 });
    } else {
      window.scrollTo({ top: targetY, behavior: 'smooth' });
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'd' || e.key === 'D') {
        setDebugVisible((v) => !v);
      } else if (e.key === 'm' || e.key === 'M') {
        const next = controllerRef.current?.toggleAudio() ?? false;
        setAudioEnabled(next);
      } else if (e.key === ' ' || e.key === 'ArrowDown' || e.key === 'PageDown') {
        controllerRef.current?.accelerateIntro();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!stageRef.current) return;
    let cancelled = false;

    const params = new URLSearchParams(window.location.search);
    const auditSoftwareMode = params.get('audit') === 'sw';
    const skipIntro = params.get('skipIntro') === '1';

    const controller = new CreationSceneController({
      container: stageRef.current,
      auditSoftwareMode,
      skipIntro,
      onTelemetry: (snap) => {
        if (!cancelled) setTelemetry(snap);
      },
      onIntroProgress: (p) => {
        if (!cancelled) setIntroProgress(p);
      },
    });
    controllerRef.current = controller;

    controller
      .init()
      .then((res) => {
        if (cancelled) return;
        if (!res.ok) {
          setUnsupportedReason(res.reason);
          setReady(true);
          return;
        }
        controller.setLensOverride('fresco');
        setReady(true);
      })
      .catch((err) => {
        if (cancelled) return;
        setUnsupportedReason(err instanceof Error ? err.message : String(err));
        setReady(true);
      });

    const lenis = new Lenis({
      duration: 1.2,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
    });
    lenisRef.current = lenis;

    const syncScroll = () => {
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const p = Math.max(0, Math.min(1, window.scrollY / maxScroll));
      controller.setScrollProgress(p);
      setScrollProgress(p);
      setActiveChapter(Math.min(CHAPTERS.length - 1, Math.floor(p * CHAPTERS.length)));
    };

    const onFirstWheelOrTouch = () => {
      controller.accelerateIntro();
    };
    window.addEventListener('wheel', onFirstWheelOrTouch, { passive: true });
    window.addEventListener('touchstart', onFirstWheelOrTouch, { passive: true });

    lenis.on('scroll', () => {
      ScrollTrigger.update();
      syncScroll();
    });

    const onNativeScroll = () => syncScroll();
    window.addEventListener('scroll', onNativeScroll, { passive: true });

    const tickerFn = (t: number) => {
      lenis.raf(t * 1000);
    };
    gsap.ticker.add(tickerFn);
    gsap.ticker.lagSmoothing(0);

    syncScroll();

    return () => {
      cancelled = true;
      window.removeEventListener('wheel', onFirstWheelOrTouch);
      window.removeEventListener('touchstart', onFirstWheelOrTouch);
      window.removeEventListener('scroll', onNativeScroll);
      gsap.ticker.remove(tickerFn);
      lenis.destroy();
      controller.dispose();
    };
  }, []);

  if (unsupportedReason) {
    return <UnsupportedWebGPU reason={unsupportedReason} />;
  }

  const currentChapter = CHAPTERS[activeChapter] ?? CHAPTERS[0];
  const isCoda = activeChapter === CHAPTERS.length - 1;
  // Adaptive ink polarity: deep sepia on sunlit lime plaster (Beats 01, 02, 08, 09-Fresco),
  // warm ivory during dark cold-open & dark Acts (Beats 03-07 or dark Coda lenses)
  const isLightSurface =
    introProgress > 0.65 &&
    (isCoda ? activeLens === 'fresco' : currentChapter.surface === 'light');

  return (
    <div data-surface={isLightSurface ? 'light' : 'dark'}>
      <div className={`loading-veil ${ready ? 'loading-veil--done' : ''}`} aria-hidden={ready}>
        <span className="loading-title">The Interval</span>
        <span className="loading-sub">Preparing the Sistine fresco…</span>
      </div>

      <div ref={stageRef} className="canvas-stage" aria-hidden="true" />

      <ChapterHUD
        activeChapter={activeChapter}
        scrollProgress={scrollProgress}
        introProgress={introProgress}
        debugVisible={debugVisible}
        audioEnabled={audioEnabled}
        onToggleDebug={() => setDebugVisible((v) => !v)}
        onToggleAudio={handleToggleAudio}
        onJumpToChapter={handleJumpToChapter}
      />

      <DebugOverlay visible={debugVisible} telemetry={telemetry} />

      <StoryOverlay
        scrollProgress={scrollProgress}
        introProgress={introProgress}
        activeLens={activeLens}
        onSelectLens={handleSelectLens}
      />
    </div>
  );
};

export default App;
