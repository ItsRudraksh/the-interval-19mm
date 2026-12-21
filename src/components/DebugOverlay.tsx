import React from 'react';
import type { TelemetrySnapshot } from '../engine/sceneController';

interface DebugOverlayProps {
  visible: boolean;
  telemetry: TelemetrySnapshot;
}

export const DebugOverlay: React.FC<DebugOverlayProps> = ({ visible, telemetry }) => {
  if (!visible) return null;

  const isNvidia = /nvidia|rtx|geforce/i.test(telemetry.gpuName);
  const fpsClass = telemetry.fps >= 60 ? 'debug-val--ok' : 'debug-val--warn';

  return (
    <aside className="debug-panel" aria-label="Performance and GPU diagnostics">
      <div className="debug-header">
        <span>GPU Telemetry</span>
        <span>Press D to hide</span>
      </div>
      <div className="debug-row">
        <span className="debug-key">FPS</span>
        <span className={`debug-val ${fpsClass}`}>
          {telemetry.fps} fps ({telemetry.frameMs.toFixed(2)} ms)
        </span>
      </div>
      <div className="debug-row">
        <span className="debug-key">Backend</span>
        <span className="debug-val">{telemetry.backend}</span>
      </div>
      <div className="debug-row">
        <span className="debug-key">Active GPU</span>
        <span className={`debug-val ${isNvidia ? 'debug-val--ok' : 'debug-val--warn'}`}>
          {telemetry.gpuName}
        </span>
      </div>
      <div className="debug-row">
        <span className="debug-key">Particles</span>
        <span className="debug-val">{telemetry.particles.toLocaleString()} (2 draw calls)</span>
      </div>
      <div className="debug-row">
        <span className="debug-key">DPR</span>
        <span className="debug-val">{telemetry.dpr.toFixed(2)}×</span>
      </div>
      <div className="debug-row">
        <span className="debug-key">Scroll</span>
        <span className="debug-val">
          {(telemetry.scrollProgress * 100).toFixed(1)}% · Ch 0{telemetry.chapterIndex + 1}
        </span>
      </div>
    </aside>
  );
};
