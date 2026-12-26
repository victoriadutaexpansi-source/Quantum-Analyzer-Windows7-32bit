import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';

interface LandscapeStageProps {
  baseWidth: number;
  baseHeight: number;
  children: ReactNode;
}

export function LandscapeStage({ baseWidth, baseHeight, children }: LandscapeStageProps) {
  const outerRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ cw: baseWidth, ch: baseHeight });

  useLayoutEffect(() => {
    const el = outerRef.current;
    if (!el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setBox({ cw: rect.width, ch: rect.height });
      }
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    window.addEventListener('orientationchange', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('orientationchange', measure);
    };
  }, []);

  // Ensure the virtual stage fits 100% inside the visible viewport with zero clipping,
  // while expanding its logical width/height to fill edge-to-edge without black bars.
  useEffect(() => {
    if (window.screen?.orientation && 'lock' in window.screen.orientation) {
      // Best-effort lock; silently ignored on browsers that restrict it outside fullscreen
      (window.screen.orientation.lock as (o: string) => Promise<void>)('landscape').catch(() => {});
    }
  }, []);

  const scale = Math.min(box.cw / baseWidth, box.ch / baseHeight);
  const stageW = box.cw / Math.max(scale, 0.1);
  const stageH = box.ch / Math.max(scale, 0.1);

  return (
    <div
      ref={outerRef}
      className="landscape-stage-outer relative w-full h-full overflow-hidden"
    >
      <div
        className="landscape-stage-inner origin-top-left"
        style={{
          width: `${stageW}px`,
          height: `${stageH}px`,
          transform: `scale(${scale})`,
        }}
      >
        {children}
      </div>
    </div>
  );
}
