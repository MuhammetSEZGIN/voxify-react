import React, { useEffect, useRef } from 'react';
import desktopIcon from '../../../src-tauri/icons/icon.png';
import '../../styles/update-logo.css';

// The coordinates follow the headphone band and pulse in the 512 × 512 app icon.
const signal = new Path2D(`
  M90 280 H190
  C233 280 214 225 238 225 C254 225 247 294 266 294
  C289 294 283 168 304 168 C326 168 317 338 341 338
  C361 338 353 235 372 235 C387 235 377 280 402 280 H423
`);
const bandStart = Math.PI + 0.18;
const bandSweep = Math.PI - 0.36;

function drawSignal(ctx, phase, fraction) {
  ctx.clearRect(0, 0, 512, 512);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.shadowBlur = 22;
  ctx.shadowColor = '#5fffe4';

  const band = ctx.createLinearGradient(32, 0, 480, 0);
  band.addColorStop(0, '#918bff');
  band.addColorStop(0.5, '#7eeaff');
  band.addColorStop(1, '#54ffcd');
  ctx.strokeStyle = band;
  ctx.lineWidth = 12;
  ctx.beginPath();
  const start = fraction === null ? 0.36 * (1 - Math.cos(phase * 2 * Math.PI)) : 0;
  const end = fraction ?? start + 0.28;
  ctx.arc(256, 270, 222, bandStart + bandSweep * start, bandStart + bandSweep * end);
  ctx.stroke();

  // A narrow white crest runs along the original waveform, with a fading tail.
  const x = phase * 580 + 40;
  const pulse = ctx.createLinearGradient(x - 190, 0, x + 40, 0);
  pulse.addColorStop(0, '#90deff33');
  pulse.addColorStop(0.5, '#70dfff');
  pulse.addColorStop(0.82, '#ffffff');
  pulse.addColorStop(1, '#90deff33');
  ctx.strokeStyle = pulse;
  ctx.lineWidth = 13;
  ctx.stroke(signal);
}

function UpdateLogo({ active, progress }) {
  const canvasRef = useRef(null);
  const target = useRef(null);

  useEffect(() => {
    target.current = progress == null ? null : progress / 100;
  }, [progress]);

  useEffect(() => {
    if (!active) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const startedAt = performance.now();
    let fraction = target.current;
    let frame;
    let lastTime = 0;

    const animate = (time) => {
      if (time - lastTime >= 1000 / 30 && ctx.canvas.offsetWidth > 0) {
        lastTime = time;
        const goal = target.current;
        fraction = goal === null || fraction === null ? goal : fraction + (goal - fraction) * 0.25;
        drawSignal(ctx, ((time - startedAt) % 1600) / 1600, fraction);
      }
      frame = requestAnimationFrame(animate);
    };
    const start = () => {
      cancelAnimationFrame(frame);
      ctx.clearRect(0, 0, 512, 512);
      if (!reducedMotion.matches) frame = requestAnimationFrame(animate);
    };
    start();
    reducedMotion.addEventListener('change', start);
    return () => {
      cancelAnimationFrame(frame);
      reducedMotion.removeEventListener('change', start);
    };
  }, [active]);

  return (
    <div className="update-logo" data-active={active} aria-hidden="true">
      <img src={desktopIcon} alt="" />
      {active && <canvas ref={canvasRef} width="512" height="512" />}
    </div>
  );
}

export default UpdateLogo;
