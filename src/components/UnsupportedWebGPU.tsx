import React from 'react';

interface UnsupportedWebGPUProps {
  reason: string;
}

export const UnsupportedWebGPU: React.FC<UnsupportedWebGPUProps> = ({ reason }) => {
  return (
    <main className="unsupported-screen" role="alert">
      <section className="unsupported-box">
        <p className="unsupported-kicker">WebGPU Required · No Downgraded Fallback</p>
        <h1 className="unsupported-title">This work requires hardware WebGPU.</h1>
        <p className="unsupported-copy">{reason}</p>
        <div className="unsupported-note">
          <strong>Required Browser:</strong> Desktop Brave or Google Chrome (Chromium 120+) on Windows 11 with
          hardware acceleration enabled and assigned to your NVIDIA RTX 3050 GPU.
        </div>
      </section>
    </main>
  );
};
