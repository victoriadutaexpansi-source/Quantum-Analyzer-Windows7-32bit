import { useState } from 'react';
import { AlertTriangle, ArrowRight, FileText, RotateCcw } from 'lucide-react';
import {
  DEMO_PATIENT,
  FIELD_BOUNDS,
  Gender,
  PatientData,
  calculateBmi,
  generateRandomScanFromPatient,
} from '../lib/healthModel';

interface PasienViewProps {
  patient: PatientData;
  onChangePatient: (next: PatientData) => void;
  onGoAnalisis: () => void;
  onGoHasil: () => void;
}

export function PasienView({
  patient,
  onChangePatient,
  onGoAnalisis,
  onGoHasil,
}: PasienViewProps) {
  const [name, setName] = useState(patient.name);
  const [jk, setJk] = useState<Gender>(patient.jk);
  const [age, setAge] = useState(String(patient.age));
  const [h, setH] = useState(String(patient.h));
  const [w, setW] = useState(String(patient.w));
  const [kel, setKel] = useState(patient.kel);
  const [error, setError] = useState('');

  function validateAndApply(target: 'analisis' | 'hasil') {
    setError('');
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Nama lengkap wajib diisi.');
      return;
    }

    const parseRequired = (key: 'age' | 'h' | 'w', raw: string): number | null => {
      const b = FIELD_BOUNDS[key];
      const num = Number(raw.trim().replace(/,/g, '.'));
      if (!raw.trim() || !Number.isFinite(num) || num < b.min || num > b.max) {
        setError(`${b.label} harus ${b.min}–${b.max} ${b.unit}.`);
        return null;
      }
      return num;
    };

    const parsedAge = parseRequired('age', age);
    if (parsedAge === null) return;
    const parsedH = parseRequired('h', h);
    if (parsedH === null) return;
    const parsedW = parseRequired('w', w);
    if (parsedW === null) return;

    const nextPatient = generateRandomScanFromPatient({
      ...patient,
      name: trimmedName,
      jk,
      age: parsedAge,
      h: parsedH,
      w: parsedW,
      kel: kel.trim(),
    });
    onChangePatient(nextPatient);

    if (target === 'analisis') onGoAnalisis();
    else onGoHasil();
  }

  function handleResetDemo() {
    setError('');
    setName(DEMO_PATIENT.name);
    setJk(DEMO_PATIENT.jk);
    setAge(String(DEMO_PATIENT.age));
    setH(String(DEMO_PATIENT.h));
    setW(String(DEMO_PATIENT.w));
    setKel('');
  }

  const previewBmi = calculateBmi({
    h: Number(h) > 0 ? Number(h) : 170,
    w: Number(w) > 0 ? Number(w) : 65,
  });

  return (
    <div className="max-w-3xl mx-auto px-4 py-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#1d3549] pb-4 mb-6">
        <div>
          <h1 className="text-xl font-semibold text-[#e6f1f8] tracking-tight">Data Pasien</h1>
          <p className="text-sm text-[#8ba5b8] mt-1">
            Isi identitas dasar pasien sebelum membuka Analisis atau Laporan Hasil.
          </p>
        </div>
        <button
          type="button"
          onClick={handleResetDemo}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#1d3549] hover:border-cyan-500/50 text-xs font-medium text-[#b8cddc] hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Isi Data Contoh
        </button>
      </div>

      <section className="bg-[#0c1a26] border border-[#1d3549] rounded-lg p-5">
        <div className="flex items-baseline justify-between border-b border-[#1d3549] pb-3 mb-4">
          <h2 className="text-sm font-semibold text-[#e6f1f8]">Identitas Dasar</h2>
          <span className="font-mono tabular-nums text-xs text-[#8ba5b8]">
            IMT sementara: {previewBmi.toFixed(1)} kg/m²
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="sm:col-span-2 block">
            <span className="block text-xs font-medium text-[#b5c9d8] mb-1">Nama Lengkap</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nama pasien"
              className="w-full rounded-md bg-[#06111a] border border-[#1d3549] focus:border-cyan-400 px-3 py-2 text-sm text-[#e6f1f8] placeholder:text-[#4c677d]"
            />
          </label>

          <label className="block">
            <span className="block text-xs font-medium text-[#b5c9d8] mb-1">Jenis Kelamin</span>
            <select
              value={jk}
              onChange={(e) => setJk(e.target.value as Gender)}
              className="w-full rounded-md bg-[#06111a] border border-[#1d3549] focus:border-cyan-400 px-3 py-2 text-sm text-[#e6f1f8]"
            >
              <option value="L">Laki-laki</option>
              <option value="P">Perempuan</option>
            </select>
          </label>

          <label className="block">
            <span className="block text-xs font-medium text-[#b5c9d8] mb-1">Usia (tahun)</span>
            <input
              type="text"
              inputMode="decimal"
              value={age}
              onChange={(e) => setAge(e.target.value)}
              className="w-full rounded-md bg-[#06111a] border border-[#1d3549] focus:border-cyan-400 px-3 py-2 text-sm font-mono tabular-nums text-[#e6f1f8]"
            />
          </label>

          <label className="block">
            <span className="block text-xs font-medium text-[#b5c9d8] mb-1">Tinggi Badan (cm)</span>
            <input
              type="text"
              inputMode="decimal"
              value={h}
              onChange={(e) => setH(e.target.value)}
              className="w-full rounded-md bg-[#06111a] border border-[#1d3549] focus:border-cyan-400 px-3 py-2 text-sm font-mono tabular-nums text-[#e6f1f8]"
            />
          </label>

          <label className="block">
            <span className="block text-xs font-medium text-[#b5c9d8] mb-1">Berat Badan (kg)</span>
            <input
              type="text"
              inputMode="decimal"
              value={w}
              onChange={(e) => setW(e.target.value)}
              className="w-full rounded-md bg-[#06111a] border border-[#1d3549] focus:border-cyan-400 px-3 py-2 text-sm font-mono tabular-nums text-[#e6f1f8]"
            />
          </label>

          <label className="sm:col-span-2 block">
            <span className="block text-xs font-medium text-[#b5c9d8] mb-1">Keluhan Utama (opsional)</span>
            <input
              type="text"
              value={kel}
              onChange={(e) => setKel(e.target.value)}
              placeholder="Misal: mudah lelah, pusing ringan"
              className="w-full rounded-md bg-[#06111a] border border-[#1d3549] focus:border-cyan-400 px-3 py-2 text-sm text-[#e6f1f8] placeholder:text-[#4c677d]"
            />
          </label>
        </div>
      </section>

      {error && (
        <p role="alert" className="mt-4 text-sm font-medium text-rose-400 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </p>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => validateAndApply('hasil')}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-cyan-500 hover:bg-cyan-400 text-[#041019] text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <FileText className="w-4 h-4" />
          Simpan & Buka Laporan Hasil
        </button>
        <button
          type="button"
          onClick={() => validateAndApply('analisis')}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md border border-[#1d3549] hover:border-cyan-500/50 text-[#e6f1f8] hover:text-cyan-300 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Lanjut ke Analisis
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      <p className="mt-6 text-xs text-[#7892a7]">
        Info kesehatan umum, bukan pengganti diagnosis dokter.
      </p>
    </div>
  );
}
