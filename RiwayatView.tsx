import { useState } from 'react';
import { ArrowUpRight, Trash2 } from 'lucide-react';
import {
  HistoryRecord,
  STATUS_COLORS,
  STATUS_LABELS,
  getStatus,
} from '../lib/healthModel';

interface RiwayatViewProps {
  records: HistoryRecord[];
  onLoadRecord: (rec: HistoryRecord) => void;
  onDeleteRecord: (id: string) => void;
  onClearAll: () => void;
}

export function RiwayatView({
  records,
  onLoadRecord,
  onDeleteRecord,
  onClearAll,
}: RiwayatViewProps) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [closedOverlay, setClosedOverlay] = useState(false);

  function handleCloseApp() {
    if (window.desktopApp?.close) {
      window.desktopApp.close();
      return;
    }
    setClosedOverlay(true);
  }

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 pb-16">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#1d3549] pb-4 mb-6">
        <div>
          <h1 className="text-xl font-semibold text-[#e6f1f8] tracking-tight">Riwayat Skrining</h1>
          <p className="text-sm text-[#8ba5b8] mt-1">
            {records.length} catatan tersimpan secara lokal di perangkat ini.
          </p>
        </div>
        {records.length > 0 && (
          <div className="flex items-center gap-2">
            {confirmClear ? (
              <>
                <span className="text-xs text-rose-400">Hapus semua riwayat?</span>
                <button
                  type="button"
                  onClick={() => {
                    onClearAll();
                    setConfirmClear(false);
                  }}
                  className="px-3 py-1.5 rounded-md bg-rose-500 hover:bg-rose-400 text-white text-xs font-semibold cursor-pointer"
                >
                  Ya, Hapus
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-3 py-1.5 rounded-md border border-[#1d3549] text-xs text-[#b8cddc] cursor-pointer"
                >
                  Batal
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#1d3549] hover:border-rose-500/50 text-xs font-medium text-[#b8cddc] hover:text-rose-400 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Kosongkan Riwayat
              </button>
            )}
          </div>
        )}
      </div>

      {records.length === 0 ? (
        <div className="bg-[#0c1a26] border border-[#1d3549] rounded-lg p-8 text-center text-sm text-[#8ba5b8]">
          Belum ada laporan yang disimpan. Buka tab <strong className="text-[#e6f1f8]">Hasil</strong> dan klik <strong className="text-[#e6f1f8]">Simpan ke Riwayat</strong>.
        </div>
      ) : (
        <div className="bg-[#0c1a26] border border-[#1d3549] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#1d3549] bg-[#081520] text-xs text-[#8ba5b8]">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Pasien</th>
                  <th className="py-2.5 px-4 font-medium">Tanggal</th>
                  <th className="py-2.5 px-4 font-medium">Ringkasan Vital</th>
                  <th className="py-2.5 px-4 font-medium text-right">Indeks</th>
                  <th className="py-2.5 px-4 font-medium text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#142838]">
                {records.map((rec) => {
                  const st = getStatus(rec.score);
                  return (
                    <tr key={rec.id} className="hover:bg-[#0f2232]/60 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#e6f1f8]">{rec.name}</div>
                        <div className="text-xs text-[#7892a7]">
                          {rec.jk === 'L' ? 'Laki-laki' : 'Perempuan'} · {rec.age} th
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-[#a5bccd] whitespace-nowrap">
                        {new Date(rec.timestamp).toLocaleString('id-ID', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-[#a5bccd] whitespace-nowrap">
                        TD {rec.sys}/{rec.dia} · SpO2 {rec.spo}% · GDP {rec.sug} · Kol {rec.chol}
                      </td>
                      <td className={`py-3 px-4 text-right font-mono tabular-nums text-xs font-semibold whitespace-nowrap ${STATUS_COLORS[st].text}`}>
                        {rec.score}/100 · {STATUS_LABELS[st]}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onLoadRecord(rec)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#1d3549] hover:border-cyan-500/50 text-xs text-cyan-300 cursor-pointer"
                          >
                            Buka
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Hapus catatan ${rec.name}`}
                            onClick={() => onDeleteRecord(rec.id)}
                            className="p-1.5 rounded text-[#7892a7] hover:text-rose-400 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={handleCloseApp}
        className="fixed right-4 bottom-4 z-50 px-4 py-1.5 rounded-full bg-[#d32f2f] hover:bg-[#b71c1c] text-white text-xs font-bold shadow-md transition-colors cursor-pointer whitespace-nowrap"
      >
        Keluar
      </button>

      {closedOverlay && (
        <div className="fixed inset-0 z-[200] flex flex-col items-center justify-center gap-4 bg-[#06131d] text-[#e8f6fb] text-center p-6">
          <b className="text-lg">Aplikasi ditutup</b>
          <span className="text-sm text-[#96bac9]">
            Jika jendela ini masih terlihat, tutup tab atau klik tombol di bawah untuk membuka kembali.
          </span>
          <button
            type="button"
            onClick={() => setClosedOverlay(false)}
            className="px-5 py-2 rounded-full border border-[#00e5ff] text-[#00e5ff] hover:bg-cyan-500/10 text-sm cursor-pointer"
          >
            Buka lagi
          </button>
        </div>
      )}
    </div>
  );
}
