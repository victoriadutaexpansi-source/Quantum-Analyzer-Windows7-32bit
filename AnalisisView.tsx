import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import {
  ORGANS_SCAN_ORDER,
  PatientData,
  STATUS_COLORS,
  STATUS_LABELS,
  ScanPhase,
  averageScore,
  calculateBmi,
  generateRandomScanFromPatient,
  getEffectiveScores,
  getOrganAssetUrl,
  getStatus,
  hasCompleteVitals,
} from '../lib/healthModel';
import {
  QrmaHidState,
  autoReconnectQrmaHid,
  getQrmaHidState,
  sendQrmaIdleLamp,
  sendQrmaScanDone,
  sendQrmaScanTick,
  sensorByteToQuality,
  subscribeQrmaHid,
} from '../lib/qrmaHid';

interface AnalisisViewProps {
  patient: PatientData;
  phase: ScanPhase;
  onChangePatient: (next: PatientData) => void;
  onChangePhase: (next: ScanPhase) => void;
  onGoHasil: () => void;
  onGoPasien: () => void;
}

const SCAN_DURATION_MS = 60000;
const clampVal = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

const SEG_MAP: Record<string, string> = {
  '0': 'abcdef',
  '1': 'bc',
  '2': 'abged',
  '3': 'abgcd',
  '4': 'fgbc',
  '5': 'afgcd',
  '6': 'afgedc',
  '7': 'abc',
  '8': 'abcdefg',
  '9': 'abfgcd',
};

const SEG_PATHS: Record<string, string> = {
  a: 'M2 1H8',
  b: 'M9 2V8',
  c: 'M9 10V16',
  d: 'M2 17H8',
  e: 'M1 10V16',
  f: 'M1 2V8',
  g: 'M2 9H8',
};

function SevenSegment({ value }: { value: string }) {
  return (
    <span className="inline-flex items-center" role="img" aria-label={value}>
      {[...value].map((ch, idx) => {
        if (ch === '/') {
          return (
            <svg key={idx} width="9" height="22" viewBox="0 0 7 18" className="mx-0.5 shrink-0">
              <path d="M6 1L1 17" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          );
        }
        if (ch === '.') {
          return (
            <svg key={idx} width="5" height="22" viewBox="0 0 4 18" className="shrink-0">
              <circle cx="2" cy="16.5" r="1.4" fill="currentColor" />
            </svg>
          );
        }
        if (ch === '-') {
          return (
            <svg key={idx} width="11" height="22" viewBox="0 0 10 18" className="mx-0.5 shrink-0" fill="none">
              <path d={SEG_PATHS.g} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity="0.65" />
            </svg>
          );
        }
        const active = SEG_MAP[ch] ?? '';
        return (
          <svg key={idx} width="12" height="22" viewBox="0 0 10 18" className="mx-[1px] shrink-0" fill="none" strokeWidth="1.8" strokeLinecap="round">
            {Object.entries(SEG_PATHS).map(([segKey, d]) => (
              <path key={segKey} d={d} stroke="currentColor" opacity={active.includes(segKey) ? 1 : 0.12} />
            ))}
          </svg>
        );
      })}
    </span>
  );
}

function CornerBrackets() {
  return (
    <>
      <i className="pointer-events-none absolute top-2.5 left-2.5 w-4 h-4 border-t-2 border-l-2 border-cyan-400 z-10" />
      <i className="pointer-events-none absolute top-2.5 right-2.5 w-4 h-4 border-t-2 border-r-2 border-cyan-400 z-10" />
      <i className="pointer-events-none absolute bottom-2.5 left-2.5 w-4 h-4 border-b-2 border-l-2 border-cyan-400 z-10" />
      <i className="pointer-events-none absolute bottom-2.5 right-2.5 w-4 h-4 border-b-2 border-r-2 border-cyan-400 z-10" />
    </>
  );
}

function sampleWave(kind: 0 | 1, t: number, hr: number): number {
  const period = 60 / Math.max(hr || 72, 30);
  const beat = Math.floor(t / period);
  const p = (((t / period) % 1) + 1) % 1;
  const amp = 1 + 0.08 * Math.sin(beat * 2.3);
  const gauss = (c: number, w: number, h: number) => h * Math.exp(-(((p - c) / w) ** 2));
  if (kind === 0) {
    return (
      38 -
      amp *
        (gauss(0.16, 0.035, 6) -
          gauss(0.27, 0.012, 6) +
          gauss(0.3, 0.012, 32) -
          gauss(0.335, 0.014, 11) +
          gauss(0.56, 0.065, 11)) +
      0.5 * Math.sin(t * 23)
    );
  }
  return 50 - amp * (gauss(0.28, 0.1, 36) + gauss(0.55, 0.11, 17)) - 1.2 * Math.sin(t * 1.6);
}

export function AnalisisView({
  patient,
  phase,
  onChangePatient,
  onChangePhase,
  onGoHasil,
  onGoPasien,
}: AnalisisViewProps) {
  const [elapsed, setElapsed] = useState(phase === 2 ? SCAN_DURATION_MS : 0);
  const [selected, setSelected] = useState(1); // Start on Paru-Paru (2/12) like screenshot
  const [autoPlay, setAutoPlay] = useState(true);
  const [meterTick, setMeterTick] = useState(0);
  const [scanJitter, setScanJitter] = useState<{
    sys: number;
    dia: number;
    hr: number;
    spo: number;
    sug: number;
    chol: number;
    au: number;
    organDeltas: number[];
  } | null>(null);

  const [hid, setHid] = useState<QrmaHidState>(() => getQrmaHidState());
  const ekgPathRef = useRef<SVGPathElement | null>(null);
  const spoPathRef = useRef<SVGPathElement | null>(null);
  const elapsedRef = useRef(phase === 2 ? SCAN_DURATION_MS : 0);
  const patientRef = useRef(patient);
  const hrRef = useRef(Number(patient.hr || 72));
  const hidRef = useRef(hid);
  const phaseRef = useRef(phase);
  const ledStepRef = useRef(0);
  const lampOnRef = useRef(false);
  const lastIdleLampRef = useRef<boolean | null>(null);

  useEffect(() => {
    patientRef.current = patient;
  }, [patient]);

  useEffect(() => {
    hidRef.current = hid;
  }, [hid]);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    elapsedRef.current = elapsed;
  }, [elapsed]);

  // Subscribe to QRMA 999 WebHID connection and auto-reconnect if previously permitted
  useEffect(() => {
    const unsub = subscribeQrmaHid(setHid);
    autoReconnectQrmaHid();
    return () => {
      unsub();
      // Ensure lamp turns off if user leaves Analisis mid-scan
      if (phaseRef.current === 1) {
        sendQrmaIdleLamp(false);
      }
    };
  }, []);

  // Mirror grip ready lamp when connected and idle (matches capture packet [1537]: b5=0x80 on grip)
  useEffect(() => {
    if (!hid.connected || phase !== 0) {
      lastIdleLampRef.current = null;
      return;
    }
    if (lastIdleLampRef.current !== hid.gripped) {
      lastIdleLampRef.current = hid.gripped;
      sendQrmaIdleLamp(hid.gripped);
    }
  }, [hid.connected, hid.gripped, phase]);

  // Pause scan & turn lamp off if handheld sensor is released or USB disconnects mid-scan
  useEffect(() => {
    if (phase === 1 && autoPlay && (!hid.connected || !hid.gripped)) {
      setAutoPlay(false);
      lampOnRef.current = false;
      sendQrmaIdleLamp(false);
    }
  }, [phase, autoPlay, hid.connected, hid.gripped]);

  useEffect(() => {
    if (phase === 0) {
      elapsedRef.current = 0;
      setElapsed(0);
      setScanJitter(null);
      setMeterTick(0);
    } else if (phase === 2) {
      elapsedRef.current = SCAN_DURATION_MS;
      setElapsed(SCAN_DURATION_MS);
      setScanJitter(null);
    }
  }, [phase]);

  const complete = hasCompleteVitals(patient);
  const scores = useMemo(() => (complete ? getEffectiveScores(patient) : []), [complete, patient]);

  useEffect(() => {
    if (phase !== 1 || !autoPlay) return;
    let step = 0;
    ledStepRef.current = 0;
    lampOnRef.current = true;
    if (hidRef.current.connected) {
      sendQrmaScanTick(elapsedRef.current, true, 0);
    }

    const id = window.setInterval(() => {
      step += 1;
      const next = elapsedRef.current + 100;
      if (next >= SCAN_DURATION_MS) {
        elapsedRef.current = SCAN_DURATION_MS;
        setElapsed(SCAN_DURATION_MS);
        setScanJitter(null);
        lampOnRef.current = false;
        if (hidRef.current.connected) {
          sendQrmaScanDone();
        }
        onChangePhase(2);
        return;
      }

      elapsedRef.current = next;
      setElapsed(next);
      const organIdx = Math.min(11, Math.floor(next / 5000));
      setSelected(organIdx);

      // Drive QRMA 999 blinking lamp (~500ms ON / ~500ms OFF) and 6-bar LED (~160ms cycle)
      if (hidRef.current.connected) {
        if (step % 5 === 0) {
          lampOnRef.current = !lampOnRef.current;
        }
        if (step % 2 === 0) {
          ledStepRef.current = (ledStepRef.current + 1) % 6;
          sendQrmaScanTick(next, lampOnRef.current, ledStepRef.current);
        }
      }

      if (step % 2 === 0 && complete) {
        const p = patientRef.current;
        const progress = next / SCAN_DURATION_MS;
        // Fluctuates noticeably at the start, then converges smoothly toward 0 at 60s
        const k = 0.34 * (1 - progress) ** 1.15;
        const jitter = (val: number) => val * (1 + (Math.random() * 2 - 1) * k);
        const nextHr = Math.round(clampVal(jitter(Number(p.hr)), 40, 180));
        hrRef.current = nextHr;
        setScanJitter({
          sys: Math.round(clampVal(jitter(Number(p.sys)), 60, 240)),
          dia: Math.round(clampVal(jitter(Number(p.dia)), 40, 150)),
          hr: nextHr,
          spo: Math.min(100, Math.max(85, Math.round(Number(p.spo) + (Math.random() * 2 - 1) * k * 14))),
          sug: Math.round(clampVal(jitter(Number(p.sug)), 45, 420)),
          chol: Math.round(clampVal(jitter(Number(p.chol)), 90, 420)),
          au: Number(clampVal(jitter(Number(p.au)), 1.5, 16).toFixed(1)),
          organDeltas: Array.from({ length: 12 }, () => Math.round((Math.random() * 2 - 1) * k * 65)),
        });
        setMeterTick((t) => t + 1);
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [phase, autoPlay, complete, onChangePhase]);

  useEffect(() => {
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (phase === 0 || prefersReduced) {
      ekgPathRef.current?.setAttribute('d', 'M0 32h800');
      spoPathRef.current?.setAttribute('d', 'M0 44h800');
      return;
    }

    let raf = 0;
    const draw = (ms: number) => {
      const t = ms / 1000;
      const win = 4;
      const headX = ((t % win) / win) * 800;
      const activeHr = hrRef.current || Number(patientRef.current.hr || 72);

      const buildPath = (kind: 0 | 1) => {
        let d = '';
        let pen = false;
        for (let x = 0; x <= 800; x += 4) {
          const age = (((headX - x + 800) % 800) / 800) * win;
          if (x > headX && x < headX + 34) {
            pen = false;
            continue;
          }
          d += `${pen ? 'L' : 'M'}${x} ${sampleWave(kind, t - age, activeHr).toFixed(1)}`;
          pen = true;
        }
        return d;
      };

      ekgPathRef.current?.setAttribute('d', buildPath(0));
      spoPathRef.current?.setAttribute('d', buildPath(1));
      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [phase]);

  const organ = ORGANS_SCAN_ORDER[selected];
  const isIdle = phase === 0 || !complete;
  const activeScores = useMemo(() => {
    if (isIdle) return [];
    if (phase === 1 && scanJitter) {
      return scores.map((s, idx) => Math.min(99, Math.max(22, s + (scanJitter.organDeltas[idx] ?? 0))));
    }
    return scores;
  }, [isIdle, phase, scanJitter, scores]);
  const overall = !isIdle ? averageScore(activeScores) : 0;
  const activeScore = !isIdle ? activeScores[organ.scoreIndex] : null;
  const activeStatus = activeScore !== null ? getStatus(activeScore) : null;
  const progressPct = phase === 2 && complete ? 100 : phase === 1 ? (elapsed / SCAN_DURATION_MS) * 100 : 0;
  const sec = Math.floor(elapsed / 1000);
  const timerLabel = `${sec >= 60 ? '01:00' : `00:${String(sec).padStart(2, '0')}`} / 01:00`;
  const bmi = calculateBmi(patient);

  const disp = useMemo(() => {
    if (isIdle) return null;
    if (phase === 1 && scanJitter) return scanJitter;
    return {
      sys: Number(patient.sys),
      dia: Number(patient.dia),
      hr: Number(patient.hr),
      spo: Number(patient.spo),
      sug: Number(patient.sug),
      chol: Number(patient.chol),
      au: Number(patient.au),
    };
  }, [isIdle, phase, scanJitter, patient]);

  const counts = useMemo(() => {
    if (isIdle) return [0, 0, 0];
    return [
      activeScores.filter((s) => getStatus(s) === 0).length,
      activeScores.filter((s) => getStatus(s) === 1).length,
      activeScores.filter((s) => getStatus(s) === 2).length,
    ];
  }, [isIdle, activeScores]);

  const ringProgress = phase === 2 && complete ? 100 : phase === 1 ? Math.min(100, (elapsed / SCAN_DURATION_MS) * 100) : 0;
  const segA = Math.min((counts[0] / 12) * 100, ringProgress);
  const segB = Math.min(((counts[0] + counts[1]) / 12) * 100, ringProgress);

  const signalBars = useMemo(() => {
    if (phase === 0) return Array(10).fill(0);
    if (phase === 2) return [88, 92, 86, 95, 90, 93, 89, 94, 91, 96];
    const t = meterTick * 0.55;
    const base = hid.connected && hid.validFrame ? Math.max(52, sensorByteToQuality(hid.sensorValue) - 10) : 62;
    return Array.from({ length: 10 }, (_, i) =>
      Math.min(100, Math.max(20, Math.round(base + 18 * Math.sin(t + i * 0.7) + 8 * Math.sin(t * 1.9 + i)))),
    );
  }, [phase, meterTick, hid.connected, hid.validFrame, hid.sensorValue]);

  const sensorBars = useMemo(() => {
    if (phase === 0) return Array(10).fill(0);
    if (phase === 2) return [90, 88, 94, 92, 95, 91, 93, 89, 94, 92];
    const t = meterTick * 0.55;
    const base = hid.connected && hid.validFrame ? Math.max(54, sensorByteToQuality(hid.sensorValue) - 6) : 64;
    return Array.from({ length: 10 }, (_, i) =>
      Math.min(100, Math.max(20, Math.round(base + 16 * Math.sin(t + i * 0.7 + 2) + 8 * Math.cos(t * 1.7 + i)))),
    );
  }, [phase, meterTick, hid.connected, hid.validFrame, hid.sensorValue]);

  const signalAvg = Math.round(signalBars.reduce((x, y) => x + y, 0) / 10);
  const sensorAvg = Math.round(sensorBars.reduce((x, y) => x + y, 0) / 10);

  const sensorReady = hid.connected && hid.validFrame && hid.gripped;
  const canStartScan = complete && sensorReady;

  function handleStartOrToggle() {
    if (!complete) {
      onGoPasien();
      return;
    }
    if (phase === 1) {
      if (autoPlay) {
        setAutoPlay(false);
        lampOnRef.current = false;
        if (hid.connected) sendQrmaIdleLamp(false);
      } else if (sensorReady) {
        setAutoPlay(true);
      }
      return;
    }
    if (!sensorReady) return;
    // Re-scanning after a completed scan generates a fresh realistic result from patient data
    if (phase === 2) {
      const next = generateRandomScanFromPatient(patientRef.current);
      onChangePatient(next);
      hrRef.current = Number(next.hr || 72);
    } else {
      hrRef.current = Number(patientRef.current.hr || 72);
    }
    elapsedRef.current = 0;
    setElapsed(0);
    setSelected(0);
    setScanJitter(null);
    setAutoPlay(true);
    onChangePhase(1);
  }

  const bpVal = disp ? `${disp.sys}/${disp.dia}` : '---';
  const sugVal = disp ? String(disp.sug) : '---';
  const auVal = disp ? disp.au.toFixed(1) : '---';
  const cholVal = disp ? String(disp.chol) : '---';

  const digitalCards = [
    {
      label: 'Tekanan darah',
      value: bpVal,
      unit: 'mmHg',
      ratio: disp ? disp.sys / 200 : 0,
      color: '#ff3b30',
      state: !disp ? 3 : disp.sys >= 140 || disp.dia >= 90 ? 2 : disp.sys >= 120 || disp.dia >= 80 || disp.sys < 90 || disp.dia < 60 ? 1 : 0,
    },
    {
      label: 'Gula darah',
      value: sugVal,
      unit: 'mg/dL',
      ratio: disp ? disp.sug / 250 : 0,
      color: '#ffd600',
      state: !disp ? 3 : disp.sug >= 126 || disp.sug < 70 ? 2 : disp.sug >= 100 ? 1 : 0,
    },
    {
      label: 'Asam urat',
      value: auVal,
      unit: 'mg/dL',
      ratio: disp ? disp.au / 12 : 0,
      color: '#00e676',
      state: !disp ? 3 : disp.au > 7 ? 2 : disp.au > 6 ? 1 : 0,
    },
    {
      label: 'Kolesterol',
      value: cholVal,
      unit: 'mg/dL',
      ratio: disp ? disp.chol / 320 : 0,
      color: '#ff9100',
      state: !disp ? 3 : disp.chol >= 240 ? 2 : disp.chol >= 200 ? 1 : 0,
    },
  ];

  const bodyDataLines = disp
    ? [
        `TD ${disp.sys}/${disp.dia} mmHg`,
        `MAP ${Math.round((disp.sys + 2 * disp.dia) / 3)} mmHg`,
        `Nadi ${disp.hr} bpm`,
        `SpO2 ${disp.spo}%`,
        `IMT ${bmi.toFixed(1)} kg/m²`,
        `Glukosa ${disp.sug} mg/dL`,
        `Kolesterol ${disp.chol} mg/dL`,
        `Asam urat ${disp.au} mg/dL`,
      ]
    : [];

  const visibleBodyLines =
    phase === 2 ? bodyDataLines : phase === 1 ? bodyDataLines.slice(0, 1 + Math.floor(elapsed / 7000)) : [];
  const visibleRefs =
    phase === 2 ? organ.refs : phase === 1 ? organ.refs.slice(0, 1 + Math.floor((elapsed % 5000) / 1100)) : [];

  return (
    <div className="relative w-full h-full overflow-hidden px-2.5 pt-2 pb-1.5 flex flex-col gap-1.5">
      {/* Main 4-column horizontal dashboard matching screenshot exactly: 1.3fr 1fr 1fr 0.65fr */}
      <div className="flex-1 min-h-0 grid grid-cols-[1.3fr_1fr_1fr_0.65fr] grid-rows-[auto_1fr] gap-2 items-stretch">
        {/* Column 1 Top: MONITOR VITAL */}
        <section className="col-start-1 row-start-1 min-w-0 bg-[#081a27] border border-[#1d5b52] rounded-[14px] px-3 py-2 flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] tracking-wider text-[#00e5ff]">MONITOR VITAL</span>
            <button
              type="button"
              onClick={handleStartOrToggle}
              disabled={complete && (phase === 1 ? !autoPlay && !sensorReady : !canStartScan)}
              title={
                !complete
                  ? 'Lengkapi data pasien terlebih dahulu'
                  : !hid.connected
                  ? 'Hubungkan USB QRMA 999 terlebih dahulu'
                  : !sensorReady
                  ? 'Genggam sensor tangan QRMA 999 untuk mulai'
                  : undefined
              }
              className="font-mono text-[10px] text-cyan-300 hover:text-cyan-100 disabled:text-[#557186] disabled:border-[#163042] disabled:cursor-not-allowed border border-[#1d5b52] hover:border-cyan-400/60 rounded px-2 py-0.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              {phase === 1
                ? autoPlay
                  ? 'Jeda Pindai'
                  : sensorReady
                  ? 'Lanjut'
                  : 'Genggam Sensor'
                : !complete
                ? 'Isi Data'
                : !hid.connected
                ? 'Menunggu USB'
                : !sensorReady
                ? 'Genggam Sensor'
                : 'Mulai Pindai'}
            </button>
          </div>

          <div>
            <div className="flex items-center justify-between text-[11px] leading-tight mb-0.5">
              <span className="font-mono text-[#00e676]">EKG • Lead II</span>
              <span className="font-mono tabular-nums font-semibold text-[#00e676]">
                {disp ? `${disp.hr} bpm` : '-- bpm'}
              </span>
            </div>
            <div className="h-[58px] rounded-lg bg-black border border-[#132a3a] overflow-hidden">
              <svg viewBox="0 0 800 60" preserveAspectRatio="none" className="w-full h-full stroke-[#00e676] fill-none" strokeWidth="2">
                <path ref={ekgPathRef} d="M0 32h800" />
              </svg>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-[11px] leading-tight mb-0.5">
              <span className="font-mono text-[#00e5ff]">SpO2 • Pleth PPG</span>
              <span className="font-mono tabular-nums font-semibold text-[#00e5ff]">
                {disp ? `${disp.spo}%` : '--%'}
              </span>
            </div>
            <div className="h-[58px] rounded-lg bg-black border border-[#132a3a] overflow-hidden">
              <svg viewBox="0 0 800 60" preserveAspectRatio="none" className="w-full h-full stroke-[#00e5ff] fill-none" strokeWidth="2">
                <path ref={spoPathRef} d="M0 44h800" />
              </svg>
            </div>
          </div>

          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-black border border-[#1d5b52] mt-0.5">
            <span className="font-mono text-[10px] tracking-wider text-[#00e5ff]">TIMER PEMERIKSAAN</span>
            <span className="font-mono tabular-nums text-[15px] font-semibold text-[#e8f6fb]">{timerLabel}</span>
          </div>
        </section>

        {/* Column 1 Bottom: HASIL PEMERIKSAAN */}
        <section className="col-start-1 row-start-2 min-w-0 min-h-0 bg-[#081a27] border border-[#1d5b52] rounded-[14px] px-3 py-2 flex flex-col gap-1.5">
          <span className="font-mono text-[10px] tracking-wider text-[#00e5ff]">HASIL PEMERIKSAAN</span>

          <div className="flex-1 min-h-0 grid grid-cols-2 gap-2 content-stretch">
            {digitalCards.map((dc) => {
              const stateText =
                dc.state === 3
                  ? '--'
                  : phase === 1
                  ? 'Memindai'
                  : dc.state === 0
                  ? 'Normal'
                  : dc.state === 1
                  ? 'Waspada'
                  : dc.label === 'Gula darah' && disp && disp.sug < 70
                  ? 'Rendah'
                  : 'Tinggi';
              const stateClass =
                dc.state === 3
                  ? 'text-[#96bac9]'
                  : phase === 1
                  ? 'text-amber-400'
                  : dc.state === 0
                  ? 'text-emerald-400'
                  : dc.state === 1
                  ? 'text-amber-400'
                  : 'text-rose-400';

              return (
                <div
                  key={dc.label}
                  className="bg-black border border-[#234b64] rounded-lg px-2.5 py-1.5 flex flex-col justify-between min-w-0"
                  style={{ color: dc.color }}
                >
                  <div className="flex items-center justify-between gap-1 text-[11px]">
                    <span className="text-[#e8f6fb] truncate">{dc.label}</span>
                    <span className={`font-mono text-[10px] shrink-0 ${stateClass}`}>{stateText}</span>
                  </div>
                  <div className="flex items-center justify-between gap-1 my-1 min-w-0">
                    <div className="overflow-hidden">
                      <SevenSegment value={dc.value} />
                    </div>
                    <span className="font-mono text-[9.5px] opacity-90 shrink-0">{dc.unit}</span>
                  </div>
                  <div className="h-[7px] bg-[#132430] overflow-hidden">
                    <div
                      className="h-full transition-all duration-200"
                      style={{
                        width: `${disp ? Math.min(100, dc.ratio * 100) : 0}%`,
                        background: `repeating-linear-gradient(90deg, ${dc.color} 0 6px, transparent 6px 9px)`,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Column 2 (spans 2 rows): PINDAI ORGAN BERGANTIAN */}
        <section className="col-start-2 row-start-1 row-span-2 min-w-0 min-h-0 bg-[#081a27] border border-[#1d5b52] rounded-[14px] px-3 py-2.5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="block font-mono text-[10px] tracking-wider text-[#00e5ff]">PINDAI ORGAN BERGANTIAN</span>
              <b className="block text-[14px] text-[#e8f6fb] leading-snug truncate">
                {organ.name} ({selected + 1}/12)
              </b>
            </div>
            <span
              className={`font-mono text-[10.5px] border border-current rounded-full px-2.5 py-0.5 whitespace-nowrap shrink-0 ${
                activeStatus !== null ? STATUS_COLORS[activeStatus].text : 'text-[#e8f6fb]'
              }`}
            >
              ● {activeStatus !== null ? STATUS_LABELS[activeStatus] : '--'}
            </span>
          </div>

          <div className="relative flex-1 min-h-[200px] rounded-xl bg-black border border-[#132a3a] overflow-hidden flex items-center justify-center">
            <CornerBrackets />
            <img
              src={getOrganAssetUrl(organ.key)}
              alt={organ.name}
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain p-3"
            />
            {phase === 1 && (
              <div className="scan-beam absolute inset-x-0 top-0 h-[2px] bg-[#00e676] shadow-[0_0_14px_5px_rgba(0,230,118,0.55)] pointer-events-none" />
            )}
            {visibleRefs.length > 0 && (
              <div className="pointer-events-none absolute right-2 top-8 max-w-[68%] flex flex-col items-end gap-1 font-mono text-[10px] text-[#8ff6ff]">
                <span className="bg-[#03111ed9] px-1.5 py-0.5 rounded font-semibold">RUJUKAN NORMAL</span>
                {visibleRefs.map((refLine) => (
                  <span key={refLine} className="bg-[#03111ed9] px-1.5 py-0.5 rounded text-right leading-tight">
                    {refLine}
                  </span>
                ))}
              </div>
            )}
            <span className="pointer-events-none absolute bottom-3 right-4 font-mono tabular-nums text-[10.5px] text-[#00e676] border border-[#234b64] bg-[#03111ecc] rounded-lg px-2 py-0.5">
              {activeScore !== null ? `${activeScore}/100` : '--/100'}
            </span>
          </div>

          <div className="space-y-1.5 shrink-0">
            <div className="h-[3px] bg-[#234b64] overflow-hidden">
              <div className="h-full bg-[#00e5ff] transition-all duration-150" style={{ width: `${progressPct}%` }} />
            </div>
            <div className="flex gap-1">
              {ORGANS_SCAN_ORDER.map((item, idx) => (
                <button
                  key={item.key}
                  type="button"
                  aria-label={`Pilih ${item.name}`}
                  onClick={() => setSelected(idx)}
                  className={`h-1 rounded-full transition-all cursor-pointer ${
                    idx === selected ? 'flex-[2.5] bg-[#00e676]' : 'flex-1 bg-[#14584d] hover:bg-[#1e7a6b]'
                  }`}
                />
              ))}
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] leading-tight min-w-0">
                <div className="text-[#96bac9] truncate">Sistem {organ.system}</div>
                <div className="font-mono text-[#96bac9]">SpO2 {disp ? `${disp.spo}%` : '--%'}</div>
              </div>
              <div className="flex items-center shrink-0">
                <button
                  type="button"
                  aria-label="Sebelumnya"
                  onClick={() => setSelected((s) => (s + 11) % 12)}
                  className="p-1.5 text-[#00e5ff] hover:text-cyan-200 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label={autoPlay ? 'Jeda' : 'Putar'}
                  onClick={() => setAutoPlay((v) => !v)}
                  className="p-1.5 text-[#00e5ff] hover:text-cyan-200 cursor-pointer"
                >
                  {autoPlay ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  aria-label="Berikutnya"
                  onClick={() => setSelected((s) => (s + 1) % 12)}
                  className="p-1.5 text-[#00e5ff] hover:text-cyan-200 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Column 3 (spans 2 rows): PEMINDAIAN TUBUH / Anatomi X-Ray */}
        <section className="col-start-3 row-start-1 row-span-2 min-w-0 min-h-0 bg-[#081a27] border border-[#1d5b52] rounded-[14px] px-3 py-2.5 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="block font-mono text-[10px] tracking-wider text-[#00e5ff]">PEMINDAIAN TUBUH</span>
              <b className="block text-[14px] text-[#e8f6fb] leading-snug truncate">Anatomi X-Ray</b>
            </div>
            <span
              className={`font-mono text-[10.5px] border border-current rounded-full px-2.5 py-0.5 whitespace-nowrap shrink-0 ${
                activeStatus !== null ? STATUS_COLORS[activeStatus].text : 'text-[#e8f6fb]'
              }`}
            >
              ● {activeStatus !== null ? STATUS_LABELS[activeStatus] : '--'}
            </span>
          </div>

          <div className="relative flex-1 min-h-[200px] rounded-xl bg-black border border-[#132a3a] overflow-hidden flex items-center justify-center">
            <CornerBrackets />
            <img
              src={getOrganAssetUrl('body')}
              alt="Tubuh manusia X-ray"
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain p-2"
            />
            {phase === 1 && (
              <div className="scan-beam absolute inset-x-0 top-0 h-[2px] bg-[#bff8ff] shadow-[0_0_22px_10px_rgba(0,229,255,0.47)] pointer-events-none" />
            )}
            {visibleBodyLines.length > 0 && (
              <div className="pointer-events-none absolute right-2 top-8 max-w-[68%] flex flex-col items-end gap-1 font-mono text-[10px] text-[#8ff6ff]">
                <span className="bg-[#03111ed9] px-1.5 py-0.5 rounded font-semibold">DATA DIINPUT</span>
                {visibleBodyLines.map((line) => (
                  <span key={line} className="bg-[#03111ed9] px-1.5 py-0.5 rounded text-right leading-tight">
                    {line}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-1.5 shrink-0">
            <div className="flex items-center justify-between text-[12px]">
              <span className="text-[#e8f6fb] truncate">Fokus: {organ.name}</span>
              <span className={`font-mono tabular-nums shrink-0 ${activeStatus !== null ? STATUS_COLORS[activeStatus].text : 'text-[#e8f6fb]'}`}>
                {activeScore !== null ? `${activeScore}/100` : '--'}
              </span>
            </div>
            <div className="h-[3px] bg-[#234b64] overflow-hidden">
              <div className="h-full bg-[#00e5ff] transition-all duration-150" style={{ width: `${progressPct}%` }} />
            </div>
            <div className="flex gap-1">
              {ORGANS_SCAN_ORDER.map((item, idx) => (
                <button
                  key={item.key}
                  type="button"
                  aria-label={`Fokus ${item.name}`}
                  onClick={() => setSelected(idx)}
                  className={`h-1 rounded-full transition-all cursor-pointer ${
                    idx === selected ? 'flex-[2.5] bg-[#00e676]' : 'flex-1 bg-[#14584d] hover:bg-[#1e7a6b]'
                  }`}
                />
              ))}
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] leading-tight min-w-0">
                <div className="text-[#96bac9] truncate">Sistem {organ.system}</div>
                <div className="font-mono text-[#96bac9]">SpO2 {disp ? `${disp.spo}%` : '--%'}</div>
              </div>
              <div className="flex items-center shrink-0">
                <button
                  type="button"
                  aria-label="Sebelumnya"
                  onClick={() => setSelected((s) => (s + 11) % 12)}
                  className="p-1.5 text-[#00e5ff] hover:text-cyan-200 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label={autoPlay ? 'Jeda' : 'Putar'}
                  onClick={() => setAutoPlay((v) => !v)}
                  className="p-1.5 text-[#00e5ff] hover:text-cyan-200 cursor-pointer"
                >
                  {autoPlay ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  aria-label="Berikutnya"
                  onClick={() => setSelected((s) => (s + 1) % 12)}
                  className="p-1.5 text-[#00e5ff] hover:text-cyan-200 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Column 4 Top: GRAFIK HASIL */}
        <section className="col-start-4 row-start-1 min-w-0 bg-[#081a27] border border-[#1d5b52] rounded-[14px] px-3 py-2.5 flex flex-col items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={onGoHasil}
            className="font-mono text-[10px] tracking-wider text-[#00e5ff] hover:text-cyan-200 self-start cursor-pointer text-left"
          >
            GRAFIK HASIL • SKOR {complete && phase > 0 ? overall : '--'}
          </button>

          <div
            className="w-[108px] h-[108px] rounded-full grid place-items-center shrink-0"
            role="img"
            aria-label={`Progres pemindaian ${Math.floor(ringProgress)} dari 100`}
            style={{
              background: `conic-gradient(#00e676 0 ${segA}%, #ffd600 ${segA}% ${segB}%, #ff3b30 ${segB}% ${ringProgress}%, #14333f ${ringProgress}% 100%)`,
            }}
          >
            <div className="w-[80px] h-[80px] rounded-full bg-[#081a27] flex flex-col items-center justify-center">
              <b className="font-mono tabular-nums text-[28px] leading-none text-[#e8f6fb]">
                {isIdle ? '--' : Math.floor(ringProgress)}
              </b>
              <span className="text-[10.5px] text-[#96bac9] mt-0.5">dari 100</span>
            </div>
          </div>

          <div className="space-y-1.5 text-[11.5px] text-[#e8f6fb] self-center">
            <div className="flex items-center gap-2 whitespace-nowrap">
              <i className="w-2.5 h-2.5 rounded-full bg-[#00e676] inline-block" />
              <span>Optimal ({counts[0]})</span>
            </div>
            <div className="flex items-center gap-2 whitespace-nowrap">
              <i className="w-2.5 h-2.5 rounded-full bg-[#ffd600] inline-block" />
              <span>Sedang ({counts[1]})</span>
            </div>
            <div className="flex items-center gap-2 whitespace-nowrap">
              <i className="w-2.5 h-2.5 rounded-full bg-[#ff3b30] inline-block" />
              <span>Perhatian ({counts[2]})</span>
            </div>
          </div>
        </section>

        {/* Column 4 Bottom: DATA SISTEM */}
        <section className="col-start-4 row-start-2 min-w-0 min-h-0 bg-[#081a27] border border-[#1d5b52] rounded-[14px] px-2.5 py-2.5 flex flex-col gap-2">
          <span className="font-mono text-[10px] tracking-wider text-[#00e5ff]">DATA SISTEM</span>

          <div className="grid grid-cols-2 gap-x-2.5 gap-y-2 text-[11px] content-start">
            <div className="min-w-0">
              <div className="text-[10px] text-[#96bac9] leading-tight">Nama perangkat</div>
              <b className="font-mono text-[11px] text-[#e8f6fb] block mt-0.5 truncate">
                {hid.connected ? hid.deviceName : 'qrma - 999'}
              </b>
            </div>
            <div className="min-w-0">
              <div className="text-[10px] text-[#96bac9] leading-tight">Sambungan data</div>
              <b
                className={`text-[10px] block leading-tight mt-0.5 ${
                  sensorReady
                    ? 'text-emerald-400'
                    : hid.connected
                    ? 'text-amber-300'
                    : 'text-[#e8f6fb]'
                }`}
              >
                {!hid.connected
                  ? 'USB • tidak terhubung'
                  : sensorReady
                  ? `USB • sensor 0x${(hid.sensorValue ?? 0).toString(16).padStart(2, '0')}`
                  : hid.validFrame
                  ? 'USB • lepas'
                  : 'USB • siap'}
              </b>
            </div>

            <div className="min-w-0 col-span-2">
              <div className="flex items-center justify-between text-[10px] leading-tight mb-1 gap-1">
                <span className="text-[#96bac9] truncate">Stabilitas sensor</span>
                <b className="font-mono tabular-nums text-[#e8f6fb] shrink-0">
                  {phase === 0 ? '--%' : `${sensorAvg}%`}
                </b>
              </div>
              <div className="flex items-end gap-[2px] h-7 border-b border-[#234b64]" role="img" aria-label={`Stabilitas sensor ${phase === 0 ? 'kosong' : `${sensorAvg}%`}`}>
                {sensorBars.map((val, i) => (
                  <i
                    key={i}
                    className={`flex-1 transition-all duration-200 ${val > 0 ? 'bg-[#00e676]' : 'border border-dashed border-[#234b64] border-b-0 h-full'}`}
                    style={val > 0 ? { height: `${val}%` } : undefined}
                  />
                ))}
              </div>
            </div>

            <div className="min-w-0 col-span-2">
              <div className="flex items-center justify-between text-[10px] leading-tight mb-1 gap-1">
                <span className="text-[#96bac9] truncate">Kualitas sinyal</span>
                <b className="font-mono tabular-nums text-[#e8f6fb] shrink-0">
                  {phase === 0 ? '--%' : `${signalAvg}%`}
                </b>
              </div>
              <div className="flex items-end gap-[2px] h-7 border-b border-[#234b64]" role="img" aria-label={`Kualitas sinyal ${phase === 0 ? 'kosong' : `${signalAvg}%`}`}>
                {signalBars.map((val, i) => (
                  <i
                    key={i}
                    className={`flex-1 transition-all duration-200 ${val > 0 ? 'bg-[#00e5ff]' : 'border border-dashed border-[#234b64] border-b-0 h-full'}`}
                    style={val > 0 ? { height: `${val}%` } : undefined}
                  />
                ))}
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Bottom quiet disclaimer */}
      <div className="shrink-0 flex items-center justify-between gap-3 pt-0.5 px-0.5">
        <span className="text-[11px] text-[#96bac9] truncate">
          Info kesehatan umum, bukan pengganti diagnosis dokter.
        </span>
        {hid.error && (
          <span className="text-[11px] font-mono text-amber-300 truncate">{hid.error}</span>
        )}
      </div>
    </div>
  );
}
