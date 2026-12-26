import { useEffect, useState } from 'react';
import { Usb } from 'lucide-react';
import {
  QrmaHidState,
  autoReconnectQrmaHid,
  connectQrmaHid,
  getQrmaHidState,
  subscribeQrmaHid,
} from '../lib/qrmaHid';

interface IntroSplashProps {
  onDone: () => void;
}

export function IntroSplash({ onDone }: IntroSplashProps) {
  const [fading, setFading] = useState(false);
  const [hid, setHid] = useState<QrmaHidState>(() => getQrmaHidState());
  const [holdOpen, setHoldOpen] = useState(false);
  const [connecting, setConnecting] = useState(false);

  useEffect(() => {
    const unsub = subscribeQrmaHid(setHid);
    autoReconnectQrmaHid();
    return unsub;
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (connecting) return;
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        setFading(true);
        window.setTimeout(onDone, 180);
      }
    };
    window.addEventListener('keydown', onKey);
    if (holdOpen) {
      return () => window.removeEventListener('keydown', onKey);
    }
    const timer = window.setTimeout(onDone, 4250);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
    };
  }, [onDone, holdOpen, connecting]);

  function handleSkip() {
    if (fading || connecting) return;
    setFading(true);
    window.setTimeout(onDone, 180);
  }

  async function handleConnectUsb(e: React.MouseEvent) {
    e.stopPropagation();
    if (connecting) return;
    setHoldOpen(true);
    if (hid.connected) {
      handleSkip();
      return;
    }
    setConnecting(true);
    const ok = await connectQrmaHid();
    setConnecting(false);
    if (ok) {
      window.setTimeout(() => {
        setFading(true);
        window.setTimeout(onDone, 180);
      }, 650);
    }
  }

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label="Lewati animasi pembuka"
      onClick={handleSkip}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') handleSkip();
      }}
      className={`no-print fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#06131d] text-[#e8f6fb] text-center select-none cursor-pointer transition-opacity duration-200 ${
        fading ? 'opacity-0 pointer-events-none' : holdOpen ? 'opacity-100' : 'intro-overlay'
      }`}
    >
      <svg
        viewBox="0 0 120 120"
        aria-hidden="true"
        className="intro-svg w-[min(42vmin,220px)] h-[min(42vmin,220px)]"
      >
        <g transform="rotate(0 60 60)">
          <ellipse cx="60" cy="60" rx="52" ry="19" fill="none" stroke="#00e5ff" strokeWidth="1.5" opacity="0.6" />
          <circle r="4" fill="#00e5ff">
            <animateMotion dur="1.6s" repeatCount="indefinite" path="M8 60a52 19 0 1 0 104 0a52 19 0 1 0-104 0" />
          </circle>
        </g>
        <g transform="rotate(60 60 60)">
          <ellipse cx="60" cy="60" rx="52" ry="19" fill="none" stroke="#00e5ff" strokeWidth="1.5" opacity="0.6" />
          <circle r="4" fill="#00e676">
            <animateMotion dur="2.1s" repeatCount="indefinite" path="M8 60a52 19 0 1 0 104 0a52 19 0 1 0-104 0" />
          </circle>
        </g>
        <g transform="rotate(120 60 60)">
          <ellipse cx="60" cy="60" rx="52" ry="19" fill="none" stroke="#00e5ff" strokeWidth="1.5" opacity="0.6" />
          <circle r="4" fill="#ffd600">
            <animateMotion dur="2.6s" repeatCount="indefinite" path="M8 60a52 19 0 1 0 104 0a52 19 0 1 0-104 0" />
          </circle>
        </g>
        <image
          className="intro-core"
          x="43"
          y="43"
          width="34"
          height="34"
          href="/assets/organs/core.png"
        />
      </svg>

      <h1 className="intro-title text-[min(6vmin,30px)] font-semibold tracking-wider leading-snug my-4 px-3">
        Quantum Resonancy
        <br />
        Magnetic Analyzer
      </h1>

      <div className="w-[min(60vw,260px)] h-1 bg-[#122a3a] overflow-hidden">
        <div className="intro-bar w-full h-full bg-gradient-to-r from-[#00e5ff] to-[#00e676]" />
      </div>

      <button
        type="button"
        onClick={handleConnectUsb}
        disabled={connecting}
        className={`mt-5 inline-flex items-center gap-2 px-5 py-2 rounded-full border font-mono text-xs tracking-wide transition-colors cursor-pointer disabled:opacity-60 ${
          hid.connected
            ? 'border-emerald-400/70 bg-emerald-950/40 text-emerald-300'
            : 'border-cyan-400/60 bg-[#0b2233] text-cyan-300 hover:bg-cyan-500/15 hover:text-cyan-100'
        }`}
      >
        <Usb className="w-3.5 h-3.5 shrink-0" />
        <span>
          {connecting
            ? 'Menghubungkan...'
            : hid.connected
            ? `Terhubung • ${hid.deviceName}`
            : 'Hubungkan'}
        </span>
      </button>

      {hid.error && !hid.connected && (
        <p className="mt-2.5 text-[11px] font-mono text-amber-300 px-4 max-w-sm">
          {hid.error}
        </p>
      )}
    </div>
  );
}
