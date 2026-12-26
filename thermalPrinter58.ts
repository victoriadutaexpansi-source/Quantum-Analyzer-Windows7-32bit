import {
  PatientData,
  STATUS_LABELS,
  getStatus,
} from './healthModel';

// Common BLE GATT Service UUIDs used by 58mm ESC/POS Bluetooth thermal printers
const PRINTER_SERVICE_UUIDS = [
  '000018f0-0000-1000-8000-00805f9b34fb', // Standard 18F0 BLE printer
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2', // Common POS-58 / RPP / Goojprt
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', // ISSC Transparent UART (XPrinter/MTP)
  '0000ff00-0000-1000-8000-00805f9b34fb', // Generic thermal printer FF00
  '0000ffe0-0000-1000-8000-00805f9b34fb', // HM-10 / CC2541 serial printers
  '0000ae30-0000-1000-8000-00805f9b34fb', // MPT / PT-210 printers
];

const LINE_WIDTH = 32;

function sanitizeAscii(text: string): string {
  return text
    .replace(/·/g, '|')
    .replace(/[–—]/g, '-')
    .replace(/²/g, '2')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/µ/g, 'u')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function padRow(left: string, right: string): string {
  const l = sanitizeAscii(left);
  const r = sanitizeAscii(right);
  const space = Math.max(1, LINE_WIDTH - l.length - r.length);
  return `${l.slice(0, Math.max(0, LINE_WIDTH - r.length - 1))}${' '.repeat(space)}${r}`;
}

function wrapText(text: string, width = LINE_WIDTH): string[] {
  const words = sanitizeAscii(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= width) {
      current += ` ${w}`;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function buildReceipt58mm(patient: PatientData, scores: number[], _overall?: number): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: number[] = [];

  const pushBytes = (...bytes: number[]) => chunks.push(...bytes);
  const pushLine = (line = '') => {
    const encoded = encoder.encode(`${sanitizeAscii(line)}\n`);
    for (const b of encoded) chunks.push(b);
  };
  const rule = () => pushLine('-'.repeat(LINE_WIDTH));

  const init = () => pushBytes(0x1b, 0x40);
  const align = (mode: 0 | 1 | 2) => pushBytes(0x1b, 0x61, mode); // 0 left, 1 center, 2 right
  const bold = (on: boolean) => pushBytes(0x1b, 0x45, on ? 1 : 0);

  const dateStr = new Date().toLocaleString('id-ID', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  // Organ scores from ORGANS_SCAN_ORDER:
  // 0 Otak, 2 Jantung, 6 Lambung, 9 Usus, 11 Sendi & tulang
  const digestionScore = Math.round(((scores[6] ?? 0) + (scores[9] ?? 0)) / 2);
  const jointScore = Math.round(scores[11] ?? 0);
  const circulationScore = Math.round(((scores[2] ?? 0) + (scores[0] ?? 0)) / 2);

  init();
  align(1);
  bold(true);
  pushLine('PT. Victoria Duta Expansi');
  bold(false);
  pushLine('Metode Pemeriksaan:');
  pushLine('Quantum Analyzer');
  pushLine(dateStr);
  rule();

  align(0);
  for (const line of wrapText(`Nama: ${patient.name}`)) pushLine(line);
  pushLine(`Usia: ${patient.age} tahun`);
  pushLine(`Jenis Kelamin: ${patient.jk === 'L' ? 'Laki-laki' : 'Perempuan'}`);
  pushLine(`Tinggi/Berat: ${patient.h} cm / ${patient.w} kg`);
  for (const line of wrapText(`Keluhan: ${patient.kel.trim() || '-'}`)) pushLine(line);
  rule();

  pushLine(padRow('Tekanan Darah', `${patient.sys}/${patient.dia} mmHg`));
  pushLine(padRow('Gula Darah', `${patient.sug} mg/dL`));
  pushLine(padRow('Asam Urat', `${patient.au} mg/dL`));
  pushLine(padRow('Kolesterol', `${patient.chol} mg/dL`));
  rule();

  pushLine(padRow('Pencernaan', `${digestionScore} ${STATUS_LABELS[getStatus(digestionScore)]}`));
  pushLine(padRow('Sendi dan Tulang', `${jointScore} ${STATUS_LABELS[getStatus(jointScore)]}`));
  pushLine(padRow('Peredaran Darah', `${circulationScore} ${STATUS_LABELS[getStatus(circulationScore)]}`));
  rule();

  align(1);
  pushLine('Operator/Pemeriksa:');
  bold(true);
  pushLine('A. Istiawan');
  bold(false);
  pushLine('');
  pushLine('');
  pushLine('');

  // Feed & partial cut (ignored safely by tear-off 58mm printers)
  pushBytes(0x1d, 0x56, 0x42, 0x00);

  return new Uint8Array(chunks);
}

// Minimal Web Bluetooth typings for TypeScript without extra @types packages
interface BluetoothCharacteristicLike {
  properties: { write?: boolean; writeWithoutResponse?: boolean };
  writeValue: (data: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (data: BufferSource) => Promise<void>;
}

interface BluetoothServiceLike {
  getCharacteristics: () => Promise<BluetoothCharacteristicLike[]>;
}

interface BluetoothGattServerLike {
  connected: boolean;
  connect: () => Promise<BluetoothGattServerLike>;
  getPrimaryServices: () => Promise<BluetoothServiceLike[]>;
}

interface BluetoothDeviceLike {
  name?: string;
  gatt?: BluetoothGattServerLike;
}

interface NavigatorWithBluetooth {
  bluetooth?: {
    requestDevice: (opts: {
      acceptAllDevices?: boolean;
      filters?: Array<{ services?: string[]; namePrefix?: string }>;
      optionalServices?: string[];
    }) => Promise<BluetoothDeviceLike>;
  };
}

let cachedDevice: BluetoothDeviceLike | null = null;
let cachedCharacteristic: BluetoothCharacteristicLike | null = null;

async function writeChunked(char: BluetoothCharacteristicLike, data: Uint8Array): Promise<void> {
  const CHUNK_SIZE = 20;
  for (let offset = 0; offset < data.length; offset += CHUNK_SIZE) {
    const slice = data.slice(offset, offset + CHUNK_SIZE);
    if (char.properties.writeWithoutResponse && char.writeValueWithoutResponse) {
      await char.writeValueWithoutResponse(slice);
    } else {
      await char.writeValue(slice);
    }
    await new Promise((resolve) => window.setTimeout(resolve, 20));
  }
}

export function isWebBluetoothSupported(): boolean {
  return Boolean((navigator as NavigatorWithBluetooth).bluetooth);
}

export async function printReceiptBluetooth58mm(
  bytes: Uint8Array,
): Promise<{ printerName: string }> {
  const bt = (navigator as NavigatorWithBluetooth).bluetooth;
  if (!bt) {
    throw new Error(
      'Browser ini belum mendukung Bluetooth langsung. Gunakan Chrome/Edge di desktop atau Android (HTTPS).',
    );
  }

  let device = cachedDevice;
  let characteristic = cachedCharacteristic;

  if (!device?.gatt?.connected || !characteristic) {
    device = await bt.requestDevice({
      acceptAllDevices: true,
      optionalServices: PRINTER_SERVICE_UUIDS,
    });

    if (!device.gatt) {
      throw new Error('Perangkat Bluetooth tidak mendukung koneksi GATT.');
    }

    const server = await device.gatt.connect();
    const services = await server.getPrimaryServices();

    let found: BluetoothCharacteristicLike | null = null;
    for (const service of services) {
      try {
        const chars = await service.getCharacteristics();
        const writable = chars.find(
          (c) => c.properties.writeWithoutResponse || c.properties.write,
        );
        if (writable) {
          found = writable;
          break;
        }
      } catch {
        // skip unreadable service
      }
    }

    if (!found) {
      throw new Error('Layanan cetak 58mm tidak ditemukan pada perangkat Bluetooth ini.');
    }

    cachedDevice = device;
    cachedCharacteristic = found;
    characteristic = found;
  }

  await writeChunked(characteristic, bytes);
  return { printerName: device.name || 'Printer Bluetooth 58mm' };
}
