'use client';

import { useEffect, useLayoutEffect, useRef } from 'react';
import { useParticles } from './engine/store';

// Shrinks a single-line heading until it fits the layer's content box.
function fitText(el: HTMLElement) {
  el.style.fontSize = '';
  const parent = el.parentElement;
  const ps = parent ? getComputedStyle(parent) : null;
  const inner = parent && ps ? parent.clientWidth - parseFloat(ps.paddingLeft) - parseFloat(ps.paddingRight) : window.innerWidth;
  const max = inner * 0.95;
  if (el.scrollWidth > max) {
    el.style.fontSize = `${parseFloat(getComputedStyle(el).fontSize) * (max / el.scrollWidth)}px`;
  }
}

// The real DOM content. Particles sample its exact box, then it fades in on top once they settle ("crystallize").
export default function StageOverlay() {
  const request = useParticles((s) => s.request);
  const version = useParticles((s) => s.version);
  const phase = useParticles((s) => s.phase);
  const stageRef = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    let cancelled = false;
    const el = stageRef.current;
    const publish = async () => {
      if (el && request.kind === 'text') {
        fitText(el);
        const cs = getComputedStyle(el);
        await document.fonts.load(`${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`, el.textContent ?? '');
        fitText(el);
      }
      if (!cancelled) useParticles.getState().setStage(version, request.kind === 'idle' || request.kind === 'points' ? null : el);
    };
    publish();
    return () => {
      cancelled = true;
    };
  }, [request, version]);

  useEffect(() => {
    let timer: number | undefined;
    const onResize = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        const el = stageRef.current;
        if (el && request.kind === 'text') fitText(el);
        useParticles.getState().setStage(version, request.kind === 'idle' || request.kind === 'points' ? null : el);
      }, 150);
    };
    window.addEventListener('resize', onResize);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', onResize);
    };
  }, [request, version]);

  // Feeds the cursor position to the CSS mask that lets particles show through the crystallized content.
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const el = stageRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${e.clientX - r.left}px`);
      el.style.setProperty('--my', `${e.clientY - r.top}px`);
    };
    window.addEventListener('pointermove', move);
    return () => window.removeEventListener('pointermove', move);
  }, []);

  const setStage = (node: HTMLElement | null) => {
    stageRef.current = node;
  };

  return (
    <div className="stage-layer" data-phase={phase}>
      {request.kind === 'text' && (
        <h1 key={version} ref={setStage} className="stage-text stage-crystal">
          {request.value}
        </h1>
      )}
      {request.kind === 'image' && (
        <div key={version} ref={setStage} className="stage-media stage-crystal" style={{ aspectRatio: request.aspect }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={request.src} alt={request.alt} />
        </div>
      )}
      {request.kind === 'video' && (
        <div
          key={version}
          ref={setStage}
          className="stage-media is-video"
          style={{ aspectRatio: request.aspect }}
          role="img"
          aria-label={request.caption}
        />
      )}
      {'caption' in request && request.caption && (
        <p key={`caption-${version}`} className="stage-caption">
          {request.caption}
        </p>
      )}
    </div>
  );
}
