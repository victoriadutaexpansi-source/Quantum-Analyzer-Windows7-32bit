import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bluetooth,
  ChevronDown,
  Download,
  FileDown,
  Printer,
  RotateCcw,
  Save,
  Shuffle,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  DEMO_PATIENT,
  FIELD_BOUNDS,
  ORGANS_REPORT_ORDER,
  PatientData,
  REPORT_FIELDS,
  STATUS_COLORS,
  STATUS_LABELS,
  StatusLevel,
  averageScore,
  calculateBmi,
  calculateBodyEstimates,
  calculateRecommendations,
  generateRandomScanFromPatient,
  getEffectiveScores,
  getStatus,
  hasCompleteVitals,
} from '../lib/healthModel';
import {
  buildReceipt58mm,
  isWebBluetoothSupported,
  printReceiptBluetooth58mm,
} from '../lib/thermalPrinter58';
import { OrganThumb } from './OrganThumb';

interface HasilViewProps {
  patient: PatientData;
  onChangePatient: (next: PatientData) => void;
  onSaveHistory: () => void;
  onGoAnalisis: () => void;
  onGoPasien: () => void;
}

type OrganFilter = 'all' | StatusLevel;

function getFieldDisplay(p: PatientData, key: 'tensi' | 'spo' | 'hr' | 'au' | 'chol' | 'sug'): string {
  if (key === 'tensi') {
    return p.sys !== '' && p.dia !== '' ? `${p.sys}/${p.dia}` : '';
  }
  return p[key] === '' ? '' : String(p[key]);
}

export function HasilView({
  patient,
  onChangePatient,
  onSaveHistory,
  onGoAnalisis,
  onGoPasien,
}: HasilViewProps) {
  const [drafts, setDrafts] = useState<Record<string, string>>(() => ({
    tensi: getFieldDisplay(patient, 'tensi'),
    spo: getFieldDisplay(patient, 'spo'),
    hr: getFieldDisplay(patient, 'hr'),
    au: getFieldDisplay(patient, 'au'),
    chol: getFieldDisplay(patient, 'chol'),
    sug: getFieldDisplay(patient, 'sug'),
  }));
  const [errorMsg, setErrorMsg] = useState('');
  const [filter, setFilter] = useState<OrganFilter>('all');
  const [selectedOrganKey, setSelectedOrganKey] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);
  const [printState, setPrintState] = useState<{
    status: 'idle' | 'printing' | 'done' | 'error';
    message: string;
  }>({ status: 'idle', message: '' });
  const downloadMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!downloadMenuOpen) return;
    const onPointer = (e: MouseEvent) => {
      if (downloadMenuRef.current && !downloadMenuRef.current.contains(e.target as Node)) {
        setDownloadMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDownloadMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [downloadMenuOpen]);

  useEffect(() => {
    setDrafts({
      tensi: getFieldDisplay(patient, 'tensi'),
      spo: getFieldDisplay(patient, 'spo'),
      hr: getFieldDisplay(patient, 'hr'),
      au: getFieldDisplay(patient, 'au'),
      chol: getFieldDisplay(patient, 'chol'),
      sug: getFieldDisplay(patient, 'sug'),
    });
  }, [patient.sys, patient.dia, patient.spo, patient.hr, patient.au, patient.chol, patient.sug]);

  const complete = hasCompleteVitals(patient);
  const scores = useMemo(() => (complete ? getEffectiveScores(patient) : []), [complete, patient]);
  const overall = complete ? averageScore(scores) : 0;
  const overallStatus = complete ? getStatus(overall) : null;
  const bmi = calculateBmi(patient);
  const recommendations = useMemo(() => (complete ? calculateRecommendations(patient) : []), [complete, patient]);
  const bodyEstimates = useMemo(() => calculateBodyEstimates(patient), [patient]);

  const counts = useMemo(() => {
    if (!complete) return { 0: 0, 1: 0, 2: 0 };
    return {
      0: scores.filter((s) => getStatus(s) === 0).length,
      1: scores.filter((s) => getStatus(s) === 1).length,
      2: scores.filter((s) => getStatus(s) === 2).length,
    };
  }, [complete, scores]);

  const filteredOrgans = useMemo(() => {
    if (filter === 'all' || !complete) return ORGANS_REPORT_ORDER;
    return ORGANS_REPORT_ORDER.filter((o) => getStatus(scores[o.scoreIndex]) === filter);
  }, [filter, complete, scores]);

  const selectedOrgan = useMemo(
    () => ORGANS_REPORT_ORDER.find((o) => o.key === selectedOrganKey) ?? null,
    [selectedOrganKey],
  );

  function commitField(key: 'tensi' | 'spo' | 'hr' | 'au' | 'chol' | 'sug', raw: string) {
    const cleaned = raw.trim().replace(/,/g, '.');
    setErrorMsg('');

    const parseBounded = (fieldKey: 'sys' | 'dia' | 'spo' | 'hr' | 'au' | 'chol' | 'sug', text: string): number | '' | null => {
      if (text === '') return '';
      const bound = FIELD_BOUNDS[fieldKey];
      const num = Number(text);
      if (!Number.isFinite(num) || num < bound.min || num > bound.max) {
        setErrorMsg(`${bound.label} harus ${bound.min}–${bound.max} ${bound.unit}.`);
        return null;
      }
      return num;
    };

    if (key === 'tensi') {
      if (cleaned === '') {
        onChangePatient({ ...patient, sys: '', dia: '', organScores: undefined });
        return;
      }
      const parts = cleaned.split('/');
      if (parts.length !== 2) {
        setErrorMsg('Format tensi contoh: 120/80.');
        onChangePatient({ ...patient, sys: '', dia: '', organScores: undefined });
        return;
      }
      const s = parseBounded('sys', parts[0].trim());
      const d = parseBounded('dia', parts[1].trim());
      if (s === null || d === null) {
        onChangePatient({ ...patient, sys: '', dia: '', organScores: undefined });
        return;
      }
      onChangePatient({ ...patient, sys: s, dia: d, organScores: undefined });
      return;
    }

    const parsed = parseBounded(key, cleaned);
    if (parsed === null) {
      onChangePatient({ ...patient, [key]: '', organScores: undefined });
      return;
    }
    onChangePatient({ ...patient, [key]: parsed, organScores: undefined });
  }

  function handleSaveClick() {
    if (!complete) return;
    onSaveHistory();
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2000);
  }

  function handleClearVitals() {
    setErrorMsg('');
    onChangePatient({
      ...patient,
      sys: '',
      dia: '',
      hr: '',
      spo: '',
      sug: '',
      chol: '',
      au: '',
      organScores: undefined,
    });
  }

  function handleFillDemo() {
    setErrorMsg('');
    onChangePatient({
      ...patient,
      sys: DEMO_PATIENT.sys,
      dia: DEMO_PATIENT.dia,
      hr: DEMO_PATIENT.hr,
      spo: DEMO_PATIENT.spo,
      sug: DEMO_PATIENT.sug,
      chol: DEMO_PATIENT.chol,
      au: DEMO_PATIENT.au,
      organScores: undefined,
    });
  }

  function handleRandomizeResults() {
    setErrorMsg('');
    onChangePatient(generateRandomScanFromPatient(patient));
  }

  async function handleBluetoothPrint() {
    setDownloadMenuOpen(false);
    if (!complete) {
      setPrintState({
        status: 'error',
        message: 'Lengkapi seluruh angka pemeriksaan sebelum mencetak struk 58mm.',
      });
      return;
    }

    setPrintState({ status: 'printing', message: 'Menghubungkan ke printer Bluetooth 58mm...' });
    try {
      const bytes = buildReceipt58mm(patient, scores, overall);
      const { printerName } = await printReceiptBluetooth58mm(bytes);
      setPrintState({ status: 'done', message: `Terkirim ke ${printerName} (58mm).` });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.name === 'NotFoundError'
            ? 'Pemilihan printer Bluetooth dibatalkan.'
            : err.message
          : 'Gagal terhubung ke printer Bluetooth 58mm.';
      setPrintState({ status: 'error', message: msg });
    }
  }

  function handleSavePdf() {
    setDownloadMenuOpen(false);
    window.print();
  }

  const today = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return (
    <div className="print-sheet max-w-5xl mx-auto px-4 py-6 space-y-6">
      {/* Header matching PasienView */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#1d3549] pb-4">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold text-[#e6f1f8] tracking-tight">Hasil Pemindaian</h1>
          <p className="print-muted text-sm text-[#8ba5b8] mt-1">
            {patient.name} · {patient.jk === 'L' ? 'Laki-laki' : 'Perempuan'} · {patient.age} tahun · {patient.h} cm · {patient.w} kg · IMT {bmi.toFixed(1)}
            {patient.kel ? ` · ${patient.kel}` : ''}
          </p>
        </div>
        <div className="no-print flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleRandomizeResults}
            aria-label="Acak hasil"
            className="inline-flex items-center justify-center px-2.5 py-1.5 rounded-md border border-cyan-500/40 bg-cyan-950/30 hover:border-cyan-400 text-cyan-300 hover:text-cyan-200 transition-colors shrink-0 cursor-pointer"
          >
            <Shuffle className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={complete ? handleClearVitals : handleFillDemo}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#1d3549] hover:border-cyan-500/50 text-xs font-medium text-[#b8cddc] hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {complete ? 'Kosongkan' : 'Isi Contoh'}
          </button>
          <button
            type="button"
            onClick={onGoPasien}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#1d3549] hover:border-cyan-500/50 text-xs font-medium text-[#b8cddc] hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Ubah Data Pasien
          </button>
        </div>
      </div>

      {/* Section 1: Summary + Editable Vital Measurements + Body Estimates + Advice */}
      <section className="print-panel bg-[#0c1a26] border border-[#1d3549] rounded-lg p-5 space-y-5">
        {/* Primary Health Index strip */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#1d3549] pb-4">
          <div>
            <div className="print-muted text-xs text-[#8ba5b8]">Indeks Kesehatan</div>
            <div className="flex items-baseline gap-2 mt-1">
              <span
                className={`font-mono tabular-nums text-4xl font-semibold leading-none ${
                  overallStatus !== null ? STATUS_COLORS[overallStatus].text : 'text-slate-400'
                }`}
              >
                {complete ? overall : '--'}
              </span>
              <span className="print-muted font-mono text-sm text-[#7c97ac]">/100</span>
              <span
                className={`text-base font-semibold ml-1 ${
                  overallStatus !== null ? STATUS_COLORS[overallStatus].text : 'text-slate-400'
                }`}
              >
                {overallStatus !== null ? `· ${STATUS_LABELS[overallStatus]}` : '· Belum lengkap'}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-4 font-mono tabular-nums text-xs">
            <span className="text-emerald-400">Optimal {complete ? counts[0] : 0}</span>
            <span className="text-amber-400">Sedang {complete ? counts[1] : 0}</span>
            <span className="text-rose-400">Perhatian {complete ? counts[2] : 0}</span>
          </div>
        </div>

        {/* Editable Vital Measurements (spacious 3-col on desktop) */}
        <div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {REPORT_FIELDS.map((field) => (
              <label key={field.key} className="block min-w-0">
                <span className="print-muted block text-xs font-medium text-[#b5c9d8] mb-1">
                  {field.label}
                </span>
                <input
                  type="text"
                  inputMode={field.inputMode}
                  value={drafts[field.key]}
                  placeholder={field.placeholder}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDrafts((prev) => ({ ...prev, [field.key]: val }));
                    commitField(field.key, val);
                  }}
                  className="print-input w-full rounded-md bg-[#06111a] border border-[#1d3549] focus:border-cyan-400 px-3 py-2 text-sm font-mono tabular-nums text-[#f0f7fc] placeholder:text-[#455f75] transition-colors"
                />
                <span className="print-muted block text-[11px] text-[#7892a7] mt-1">
                  {field.ref}
                </span>
              </label>
            ))}
          </div>
          {errorMsg && (
            <p role="alert" className="mt-3 text-xs font-medium text-rose-400 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </p>
          )}
        </div>

        {/* Body Estimates */}
        <div className="border-t border-[#1d3549] pt-4">
          <div className="print-muted text-xs font-medium text-[#8ba5b8] mb-3">
            Perkiraan tubuh · {today}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            {bodyEstimates.map((row) => (
              <div key={row.label} className="min-w-0">
                <div className="print-muted text-[11px] text-[#7892a7]">{row.label}</div>
                <div className="font-mono tabular-nums text-sm font-medium text-[#e6f1f8] mt-0.5">
                  {row.value}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Recommendations */}
        <div className="border-t border-[#1d3549] pt-4">
          <div className="print-muted text-xs font-medium text-[#8ba5b8] mb-2">
            Saran kesehatan
          </div>
          {complete ? (
            <ul className="space-y-1.5 text-sm leading-relaxed text-[#c6d8e5]">
              {recommendations.map((item, idx) => (
                <li
                  key={idx}
                  className={`flex items-start gap-2 ${item.urgent ? 'text-rose-400 font-semibold' : ''}`}
                >
                  <span aria-hidden="true" className="text-[#5e7c94] mt-0.5 shrink-0">
                    ·
                  </span>
                  <span>{item.text}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-[#7892a7]">
              Lengkapi ketujuh angka vital di atas untuk menghitung skor 12 organ, indeks kesehatan, dan saran yang sesuai.
            </p>
          )}
        </div>

        {/* Actions */}
        <div className="no-print border-t border-[#1d3549] pt-4 space-y-2.5">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={!complete}
              onClick={handleSaveClick}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-md bg-cyan-500 hover:bg-cyan-400 disabled:bg-[#162a3b] disabled:text-[#5c788f] disabled:cursor-not-allowed text-[#041019] text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {savedNotice ? 'Tersimpan ke Riwayat' : 'Simpan ke Riwayat'}
            </button>

            {/* Unduh dropdown with Save PDF & Print (Bluetooth 58mm) */}
            <div ref={downloadMenuRef} className="relative">
              <button
                type="button"
                aria-expanded={downloadMenuOpen}
                aria-haspopup="menu"
                onClick={() => setDownloadMenuOpen((open) => !open)}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-md border border-[#1d3549] hover:border-cyan-500/50 text-[#e6f1f8] hover:text-cyan-300 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Unduh</span>
                <ChevronDown
                  className={`w-4 h-4 transition-transform duration-150 ${downloadMenuOpen ? 'rotate-180' : ''}`}
                />
              </button>

              {downloadMenuOpen && (
                <div
                  role="menu"
                  className="absolute left-0 mt-1.5 w-60 rounded-md border border-[#1d3549] bg-[#081520] shadow-xl py-1 z-40"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleSavePdf}
                    className="w-full text-left px-3.5 py-2.5 hover:bg-[#11283b] flex items-start gap-2.5 transition-colors cursor-pointer"
                  >
                    <FileDown className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-medium text-[#e6f1f8]">Save PDF</div>
                      <div className="text-[11px] text-[#8ba5b8]">Simpan laporan lengkap ke PDF</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleBluetoothPrint}
                    className="w-full text-left px-3.5 py-2.5 hover:bg-[#11283b] flex items-start gap-2.5 border-t border-[#142838] transition-colors cursor-pointer"
                  >
                    <Bluetooth className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-medium text-[#e6f1f8]">Print</div>
                      <div className="text-[11px] text-[#8ba5b8]">
                        Printer termal 58mm via Bluetooth
                      </div>
                    </div>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onGoAnalisis}
              className="inline-flex items-center justify-center px-5 py-2.5 rounded-md border border-[#1d3549] hover:border-cyan-500/50 text-[#d0e1ee] hover:text-cyan-300 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Lihat Analisis
            </button>
          </div>

          {printState.status !== 'idle' && (
            <div
              role="status"
              className={`flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs ${
                printState.status === 'done'
                  ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300'
                  : printState.status === 'error'
                  ? 'border-rose-500/40 bg-rose-950/30 text-rose-300'
                  : 'border-cyan-500/40 bg-cyan-950/30 text-cyan-200'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                <Printer className="w-3.5 h-3.5 shrink-0" />
                {printState.message}
              </span>
              {printState.status === 'error' && !isWebBluetoothSupported() && (
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="underline hover:text-white cursor-pointer"
                >
                  Cetak lewat dialog sistem
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Section 2: Parameter 12 Organ (stacked full width below) */}
      <section className="print-panel bg-[#0c1a26] border border-[#1d3549] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1d3549] pb-3">
          <div>
            <h2 className="text-base font-semibold text-[#e6f1f8]">Parameter 12 Organ</h2>
            <p className="print-muted text-xs text-[#8ba5b8] mt-0.5">
              <span className="text-emerald-400 font-medium">Optimal 80–99</span>
              <span className="mx-1.5 text-[#385369]">·</span>
              <span className="text-amber-400 font-medium">Sedang 60–79</span>
              <span className="mx-1.5 text-[#385369]">·</span>
              <span className="text-rose-400 font-medium">Perhatian &lt; 60</span>
              <span className="mx-1.5 text-[#385369]">·</span>
              <span>Klik organ untuk melihat rujukan normal</span>
            </p>
          </div>
          <div className="no-print flex items-center gap-1 p-0.5 rounded-md bg-[#06111a] border border-[#1d3549] shrink-0">
            {(
              [
                { id: 'all', label: 'Semua' },
                { id: 0, label: 'Optimal' },
                { id: 1, label: 'Sedang' },
                { id: 2, label: 'Perhatian' },
              ] as Array<{ id: OrganFilter; label: string }>
            ).map((item) => {
              const active = filter === item.id;
              return (
                <button
                  key={String(item.id)}
                  type="button"
                  onClick={() => setFilter(item.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active ? 'bg-[#173046] text-cyan-300' : 'text-[#89a3b8] hover:text-[#dce9f2]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {selectedOrgan && (
          <div className="border border-cyan-500/35 bg-[#071521] rounded-md px-4 py-3 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-cyan-300">
                {selectedOrgan.name} · Sistem {selectedOrgan.system}
              </div>
              <div className="mt-1 text-xs font-mono text-[#c5d7e5] flex flex-wrap gap-x-4 gap-y-1">
                {selectedOrgan.refs.map((r) => (
                  <span key={r}>{r}</span>
                ))}
              </div>
            </div>
            <button
              type="button"
              aria-label="Tutup rujukan organ"
              onClick={() => setSelectedOrganKey(null)}
              className="p-1 text-[#7c97ac] hover:text-white rounded cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {filteredOrgans.length === 0 ? (
          <div className="py-10 text-center text-sm text-[#7c97ac]">
            <p>Tidak ada organ pada kategori ini.</p>
            <button
              type="button"
              onClick={() => setFilter('all')}
              className="mt-3 px-4 py-1.5 rounded border border-[#1d3549] text-cyan-300 hover:border-cyan-500/60 text-xs cursor-pointer"
            >
              Tampilkan semua organ
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#142838]">
            {filteredOrgans.map((organ) => {
              const score = complete ? scores[organ.scoreIndex] : 0;
              const status = complete ? getStatus(score) : null;
              const active = selectedOrganKey === organ.key;
              const color = status !== null ? STATUS_COLORS[status] : null;

              return (
                <button
                  key={organ.key}
                  type="button"
                  onClick={() => setSelectedOrganKey(active ? null : organ.key)}
                  className={`w-full text-left py-3 px-2 -mx-2 rounded flex items-center gap-4 transition-colors cursor-pointer ${
                    active ? 'bg-[#102536]' : 'hover:bg-[#0f2232]/70'
                  }`}
                >
                  <OrganThumb organKey={organ.key} alt={organ.name} className="w-12 h-12" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-sm font-semibold text-[#eaf3f9]">{organ.name}</span>
                      <span
                        className={`font-mono tabular-nums text-xs font-semibold whitespace-nowrap shrink-0 ${
                          color ? color.text : 'text-[#6c869c]'
                        }`}
                      >
                        {complete && status !== null ? `${score}/100 · ${STATUS_LABELS[status]}` : 'Belum diisi'}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full rounded-full bg-[#182e40] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          color ? color.bar : 'bg-[#364f64]'
                        }`}
                        style={{ width: `${complete ? score : 0}%` }}
                      />
                    </div>
                    <p className="print-muted mt-1.5 text-xs text-[#8aa4b8]">
                      {organ.tip}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <p className="print-muted text-xs text-[#7892a7]">
        Info kesehatan umum, bukan pengganti diagnosis dokter.
      </p>
    </div>
  );
}
