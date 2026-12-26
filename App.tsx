import { useEffect, useState } from 'react';
import {
  FileBarChart2,
  Hexagon,
  Maximize2,
  Minimize2,
  RotateCcw,
  RotateCw,
  User,
} from 'lucide-react';
import { AnalisisView } from './components/AnalisisView';
import { HasilView } from './components/HasilView';
import { IntroSplash } from './components/IntroSplash';
import { LandscapeStage } from './components/LandscapeStage';
import { PasienView } from './components/PasienView';
import { RiwayatView } from './components/RiwayatView';
import {
  DEMO_PATIENT,
  HistoryRecord,
  PatientData,
  ScanPhase,
  TabId,
  averageScore,
  generateRandomScanFromPatient,
  getEffectiveScores,
  hasCompleteVitals,
  loadHistory,
  persistHistory,
} from './lib/healthModel';

declare global {
  interface Window {
    desktopApp?: {
      close: () => void;
      toggleFullscreen: () => Promise<boolean>;
      isFullscreen: () => Promise<boolean>;
      platform: string;
    };
  }
}

const NAV_ITEMS: Array<{ id: TabId; label: string; Icon: typeof User }> = [
  { id: 'pasien', label: 'Pasien', Icon: User },
  { id: 'analisis', label: 'Analisis', Icon: Hexagon },
  { id: 'hasil', label: 'Hasil', Icon: FileBarChart2 },
  { id: 'riwayat', label: 'Riwayat', Icon: RotateCcw },
];

export default function App() {
  const [tab, setTab] = useState<TabId>('hasil');
  const [patient, setPatient] = useState<PatientData>(() => generateRandomScanFromPatient(DEMO_PATIENT));
  const [phase, setPhase] = useState<ScanPhase>(0);
  const [history, setHistory] = useState<HistoryRecord[]>(() => loadHistory());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showIntro, setShowIntro] = useState(true);

  useEffect(() => {
    const syncFullscreen = () => {
      if (window.desktopApp?.isFullscreen) {
        window.desktopApp.isFullscreen().then(setIsFullscreen).catch(() => {});
      } else {
        setIsFullscreen(Boolean(document.fullscreenElement));
      }
    };
    document.addEventListener('fullscreenchange', syncFullscreen);
    syncFullscreen();
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  function handleToggleFullscreen() {
    if (window.desktopApp?.toggleFullscreen) {
      window.desktopApp.toggleFullscreen().then(setIsFullscreen).catch(() => {});
      return;
    }
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }

  function handleSaveHistory() {
    if (!hasCompleteVitals(patient)) return;
    const organScores = getEffectiveScores(patient);
    const score = averageScore(organScores);
    const entry: HistoryRecord = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: patient.name,
      jk: patient.jk,
      age: patient.age,
      h: patient.h,
      w: patient.w,
      kel: patient.kel,
      sys: Number(patient.sys),
      dia: Number(patient.dia),
      hr: Number(patient.hr),
      spo: Number(patient.spo),
      sug: Number(patient.sug),
      chol: Number(patient.chol),
      au: Number(patient.au),
      score,
      organScores,
      timestamp: Date.now(),
    };
    const next = [entry, ...history];
    setHistory(next);
    persistHistory(next);
  }

  function handleLoadRecord(rec: HistoryRecord) {
    setPatient({
      name: rec.name,
      jk: rec.jk,
      age: rec.age,
      h: rec.h,
      w: rec.w,
      kel: rec.kel,
      sys: rec.sys,
      dia: rec.dia,
      hr: rec.hr,
      spo: rec.spo,
      sug: rec.sug,
      chol: rec.chol,
      au: rec.au,
      organScores: rec.organScores,
    });
    setPhase(2);
    setTab('hasil');
  }

  function handleDeleteRecord(id: string) {
    const next = history.filter((item) => item.id !== id);
    setHistory(next);
    persistHistory(next);
  }

  function handleClearHistory() {
    setHistory([]);
    persistHistory([]);
  }

  const singleScreenTab = tab === 'analisis';

  return (
    <>
      {/* Landscape-only guard shown only in portrait orientation */}
      <div
        role="alert"
        aria-live="polite"
        className="portrait-guard no-print fixed inset-0 z-[150] flex-col items-center justify-center gap-4 bg-[#06111a] text-[#e6f1f8] text-center px-6"
      >
        <div className="w-14 h-14 rounded-xl border border-cyan-500/40 bg-[#0c1a26] flex items-center justify-center text-cyan-400">
          <RotateCw className="w-7 h-7" />
        </div>
        <h2 className="text-lg font-semibold tracking-tight">Gunakan Mode Lanskap</h2>
        <p className="text-sm text-[#8ba5b8] max-w-xs leading-relaxed">
          Putar perangkat ke posisi mendatar (horisontal) agar seluruh tampilan pas satu layar tanpa terpotong.
        </p>
      </div>

      <div className="landscape-app-shell h-dvh w-full overflow-hidden flex flex-col bg-[#06131d] text-[#e8f6fb]">
        {showIntro && <IntroSplash onDone={() => setShowIntro(false)} />}
        {/* Top Bar matching screenshot horizontally across all landscape sizes */}
        <header className="no-print h-10 shrink-0 px-3 sm:px-4 border-b border-[#1d3549] bg-[#081a27] flex items-center justify-between gap-2 sm:gap-5 md:gap-7">
          <button
            type="button"
            onClick={() => setTab('hasil')}
            className="inline-flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-[13px] md:text-sm font-bold tracking-tight text-[#e8f6fb] hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <img
              src="/assets/organs/core.png"
              alt="Logo Quantum Analyzer"
              referrerPolicy="no-referrer"
              className="w-5 h-5 sm:w-6 sm:h-6 object-contain shrink-0"
            />
            <span>Quantum Analyzer</span>
          </button>

          <nav aria-label="Navigasi utama" className="flex items-center gap-1.5 sm:gap-4 md:gap-6 shrink-0">
            {NAV_ITEMS.map(({ id, label, Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`inline-flex items-center gap-1 sm:gap-1.5 h-10 px-1 font-mono text-[10.5px] sm:text-[12px] md:text-[13px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active ? 'text-[#00e5ff] font-bold' : 'text-[#c9dce8] hover:text-[#e8f6fb]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={handleToggleFullscreen}
            title={isFullscreen ? 'Keluar layar penuh' : 'Layar penuh'}
            className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-1 rounded border border-[#1d3549] hover:border-cyan-500/50 text-[11px] font-mono text-[#c9dce8] hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span className="hidden lg:inline">{isFullscreen ? 'Normal' : 'Layar Penuh'}</span>
          </button>
        </header>

        {/* Main Content */}
        <main className={`flex-1 min-h-0 ${singleScreenTab ? 'overflow-hidden' : 'overflow-y-auto'}`}>
          {tab === 'pasien' && (
            <PasienView
              patient={patient}
              onChangePatient={setPatient}
              onGoAnalisis={() => {
                setPhase(0);
                setTab('analisis');
              }}
              onGoHasil={() => setTab('hasil')}
            />
          )}
          {tab === 'analisis' && (
            <LandscapeStage baseWidth={1300} baseHeight={520}>
              <AnalisisView
                patient={patient}
                phase={phase}
                onChangePatient={setPatient}
                onChangePhase={setPhase}
                onGoHasil={() => setTab('hasil')}
                onGoPasien={() => setTab('pasien')}
              />
            </LandscapeStage>
          )}
          {tab === 'hasil' && (
            <HasilView
              patient={patient}
              onChangePatient={setPatient}
              onSaveHistory={handleSaveHistory}
              onGoAnalisis={() => setTab('analisis')}
              onGoPasien={() => setTab('pasien')}
            />
          )}
          {tab === 'riwayat' && (
            <RiwayatView
              records={history}
              onLoadRecord={handleLoadRecord}
              onDeleteRecord={handleDeleteRecord}
              onClearAll={handleClearHistory}
            />
          )}
        </main>
      </div>
    </>
  );
}
