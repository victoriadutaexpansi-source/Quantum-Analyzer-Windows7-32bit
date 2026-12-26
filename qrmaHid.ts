// WebHID protocol driver for QRMA 999 USB device
// Derived from USB capture NEW_PCA_1___1__2e2bc0ee.txt (Link type 249, devAddr 5):
//   VID 0x5608, PID 0x0808, HID Interface 0 (EP IN 0x81 8B, EP OUT 0x02 64B)
//   IN  report (0x08, 8B): [0x08, sensorByte, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06]
//       - Idle / open hand: sensorByte ~ 0x9a..0x9e (154..158)
//       - Gripped in hand:  sensorByte ~ 0x0b..0x35 (11..53)
//   OUT report (0x01, 8B): [0x01, ledBar, 0x03, secOnes, secTens, lampBit, 0x00, 0x00]
//       - ledBar cycles 0x80, 0xc0, 0xe0, 0xf0, 0xf8, 0xfc (6-segment LED)
//       - lampBit: 0x80 (ON) / 0x00 (OFF), toggles to blink during 60s scan
//       - Scan complete: [0x01, 0xfc, 0x03, 0x00, 0x06, 0x00, 0x00, 0x00] then OFF

export const QRMA_VENDOR_ID = 0x5608;
export const QRMA_PRODUCT_ID = 0x0808;
export const QRMA_OUT_REPORT_ID = 0x01;
export const QRMA_IN_REPORT_ID = 0x08;
export const QRMA_CONTROL_BYTE = 0x03;

const QRMA_LED_CYCLE = [0x80, 0xc0, 0xe0, 0xf0, 0xf8, 0xfc] as const;
const QRMA_IN_SIGNATURE = [0x01, 0x02, 0x03, 0x04, 0x05, 0x06] as const;

// Hysteresis thresholds from captured grip/release transitions
const GRIP_ON_THRESHOLD = 0x70; // 112 (captured drops from 156 -> 11..32)
const GRIP_OFF_THRESHOLD = 0x88; // 136 (captured rises back to 154..155)
const PACKET_STALE_MS = 1800;

interface HIDInputReportEventLike extends Event {
  reportId: number;
  data: DataView;
}

interface HIDDeviceLike {
  opened: boolean;
  vendorId: number;
  productId: number;
  productName: string;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: Uint8Array<ArrayBuffer>): Promise<void>;
  addEventListener(type: 'inputreport', listener: (ev: HIDInputReportEventLike) => void): void;
  removeEventListener(type: 'inputreport', listener: (ev: HIDInputReportEventLike) => void): void;
}

interface HIDConnectionEventLike extends Event {
  device: HIDDeviceLike;
}

interface HIDApiLike {
  getDevices(): Promise<HIDDeviceLike[]>;
  requestDevice(options: { filters: Array<{ vendorId?: number; productId?: number }> }): Promise<HIDDeviceLike[]>;
  addEventListener(type: 'disconnect', listener: (ev: HIDConnectionEventLike) => void): void;
  removeEventListener(type: 'disconnect', listener: (ev: HIDConnectionEventLike) => void): void;
}

function getHidApi(): HIDApiLike | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & { hid?: HIDApiLike };
  return nav.hid ?? null;
}

export function isWebHidSupported(): boolean {
  return getHidApi() !== null;
}

export interface QrmaHidState {
  supported: boolean;
  connected: boolean;
  deviceName: string;
  sensorValue: number | null;
  validFrame: boolean;
  gripped: boolean;
  lastPacketAt: number;
  error: string;
}

type Listener = (state: QrmaHidState) => void;

const listeners = new Set<Listener>();
let activeDevice: HIDDeviceLike | null = null;
let writeChain: Promise<void> = Promise.resolve();
let disconnectBound = false;
let staleTimer: number | null = null;

let state: QrmaHidState = {
  supported: isWebHidSupported(),
  connected: false,
  deviceName: '',
  sensorValue: null,
  validFrame: false,
  gripped: false,
  lastPacketAt: 0,
  error: '',
};

function emit(patch: Partial<QrmaHidState>) {
  state = { ...state, ...patch };
  listeners.forEach((cb) => cb(state));
}

function clearStaleTimer() {
  if (staleTimer !== null) {
    window.clearTimeout(staleTimer);
    staleTimer = null;
  }
}

function scheduleStaleCheck() {
  clearStaleTimer();
  staleTimer = window.setTimeout(() => {
    if (state.connected && Date.now() - state.lastPacketAt >= PACKET_STALE_MS) {
      emit({ validFrame: false, gripped: false });
    }
  }, PACKET_STALE_MS + 100);
}

function matchesSignature(view: DataView, offset: number): boolean {
  if (view.byteLength < offset + 7) return false;
  for (let i = 0; i < QRMA_IN_SIGNATURE.length; i += 1) {
    if (view.getUint8(offset + 1 + i) !== QRMA_IN_SIGNATURE[i]) {
      return false;
    }
  }
  return true;
}

function handleInputReport(ev: HIDInputReportEventLike) {
  let sensorByte: number | null = null;
  if (ev.reportId === QRMA_IN_REPORT_ID && matchesSignature(ev.data, 0)) {
    sensorByte = ev.data.getUint8(0);
  } else if (ev.reportId === 0 && ev.data.byteLength >= 8 && ev.data.getUint8(0) === QRMA_IN_REPORT_ID && matchesSignature(ev.data, 1)) {
    sensorByte = ev.data.getUint8(1);
  }

  if (sensorByte === null) return;

  const now = Date.now();
  const nextGripped = state.gripped ? sensorByte < GRIP_OFF_THRESHOLD : sensorByte < GRIP_ON_THRESHOLD;

  const changed =
    !state.validFrame ||
    state.gripped !== nextGripped ||
    state.sensorValue !== sensorByte ||
    now - state.lastPacketAt > 250;

  state = {
    ...state,
    sensorValue: sensorByte,
    validFrame: true,
    gripped: nextGripped,
    lastPacketAt: now,
    error: '',
  };

  scheduleStaleCheck();
  if (changed) {
    listeners.forEach((cb) => cb(state));
  }
}

function handleGlobalDisconnect(ev: HIDConnectionEventLike) {
  if (activeDevice && ev.device === activeDevice) {
    cleanupDeviceRef();
    emit({
      connected: false,
      deviceName: '',
      sensorValue: null,
      validFrame: false,
      gripped: false,
      lastPacketAt: 0,
      error: 'Koneksi USB QRMA 999 terputus.',
    });
  }
}

function ensureDisconnectListener() {
  const hid = getHidApi();
  if (!hid || disconnectBound) return;
  hid.addEventListener('disconnect', handleGlobalDisconnect);
  disconnectBound = true;
}

function cleanupDeviceRef() {
  clearStaleTimer();
  if (activeDevice) {
    try {
      activeDevice.removeEventListener('inputreport', handleInputReport);
    } catch {
      // ignore
    }
    activeDevice = null;
  }
}

async function openAndBindDevice(device: HIDDeviceLike): Promise<void> {
  if (activeDevice && activeDevice !== device) {
    await disconnectQrmaHid();
  }
  if (!device.opened) {
    await device.open();
  }
  cleanupDeviceRef();
  activeDevice = device;
  ensureDisconnectListener();
  device.addEventListener('inputreport', handleInputReport);

  const label = device.productName?.trim() || 'QRMA 999';
  emit({
    supported: true,
    connected: true,
    deviceName: label,
    sensorValue: null,
    validFrame: false,
    gripped: false,
    lastPacketAt: 0,
    error: '',
  });

  // Start with lamp OFF matching initial capture packet [27]: 01 00 03 00 00 00 00 00
  await sendQrmaIdleLamp(false);
}

export function subscribeQrmaHid(listener: Listener): () => void {
  listeners.add(listener);
  listener(state);
  return () => {
    listeners.delete(listener);
  };
}

export function getQrmaHidState(): QrmaHidState {
  return state;
}

export async function autoReconnectQrmaHid(): Promise<void> {
  const hid = getHidApi();
  if (!hid || activeDevice) return;
  try {
    const devices = await hid.getDevices();
    const match =
      devices.find((d) => d.vendorId === QRMA_VENDOR_ID && d.productId === QRMA_PRODUCT_ID) ??
      devices.find((d) => d.vendorId === QRMA_VENDOR_ID);
    if (match) {
      await openAndBindDevice(match);
    }
  } catch {
    // silent auto-reconnect failure
  }
}

export async function connectQrmaHid(): Promise<boolean> {
  const hid = getHidApi();
  if (!hid) {
    emit({
      supported: false,
      error: 'WebHID tidak didukung di browser ini. Gunakan Chrome/Edge atau aplikasi desktop Windows.',
    });
    return false;
  }

  try {
    const devices = await hid.requestDevice({
      filters: [
        { vendorId: QRMA_VENDOR_ID, productId: QRMA_PRODUCT_ID },
        { vendorId: QRMA_VENDOR_ID },
      ],
    });
    const device = devices[0];
    if (!device) {
      emit({ error: 'Pemilihan perangkat USB dibatalkan.' });
      return false;
    }
    await openAndBindDevice(device);
    return true;
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.name === 'NotAllowedError'
          ? 'Izin akses USB ditolak.'
          : err.message
        : 'Gagal menghubungkan alat QRMA 999 via USB.';
    emit({ error: msg });
    return false;
  }
}

export async function disconnectQrmaHid(): Promise<void> {
  const device = activeDevice;
  if (!device) {
    emit({
      connected: false,
      deviceName: '',
      sensorValue: null,
      validFrame: false,
      gripped: false,
      lastPacketAt: 0,
      error: '',
    });
    return;
  }

  try {
    await sendQrmaIdleLamp(false);
  } catch {
    // ignore write errors during teardown
  }

  cleanupDeviceRef();
  try {
    if (device.opened) {
      await device.close();
    }
  } catch {
    // ignore close errors
  }

  emit({
    connected: false,
    deviceName: '',
    sensorValue: null,
    validFrame: false,
    gripped: false,
    lastPacketAt: 0,
    error: '',
  });
}

function enqueueOutReport(bytes7: number[]): Promise<void> {
  const payload = new Uint8Array(new ArrayBuffer(7));
  for (let i = 0; i < 7; i += 1) {
    payload[i] = bytes7[i] & 0xff;
  }

  writeChain = writeChain
    .then(async () => {
      if (!activeDevice || !activeDevice.opened) return;
      await activeDevice.sendReport(QRMA_OUT_REPORT_ID, payload);
    })
    .catch(() => {
      // swallow transient USB write errors so timer keeps running cleanly
    });

  return writeChain;
}

export function sendQrmaIdleLamp(lampOn: boolean): Promise<void> {
  return enqueueOutReport([0x00, QRMA_CONTROL_BYTE, 0x00, 0x00, lampOn ? 0x80 : 0x00, 0x00, 0x00]);
}

export function sendQrmaScanTick(elapsedMs: number, lampOn: boolean, ledStep: number): Promise<void> {
  const totalSec = Math.min(60, Math.max(0, Math.floor(elapsedMs / 1000)));
  const secOnes = totalSec % 10;
  const secTens = Math.floor(totalSec / 10);
  const ledBar = QRMA_LED_CYCLE[ledStep % QRMA_LED_CYCLE.length];
  return enqueueOutReport([ledBar, QRMA_CONTROL_BYTE, secOnes, secTens, lampOn ? 0x80 : 0x00, 0x00, 0x00]);
}

export async function sendQrmaScanDone(): Promise<void> {
  // Exact end-of-scan packet from capture [15707]: 01 fc 03 00 06 00 00 00
  await enqueueOutReport([0xfc, QRMA_CONTROL_BYTE, 0x00, 0x06, 0x00, 0x00, 0x00]);
  // Turn all LEDs and lamp completely OFF
  await enqueueOutReport([0x00, QRMA_CONTROL_BYTE, 0x00, 0x00, 0x00, 0x00, 0x00]);
}

export function sensorByteToQuality(sensorValue: number | null): number {
  if (sensorValue === null) return 0;
  // Capture: gripped ~ 11..32 (strongest ~ 88..98%), released ~ 154..158 (0%)
  const pct = Math.round(((GRIP_OFF_THRESHOLD - sensorValue) / (GRIP_OFF_THRESHOLD - 12)) * 100);
  return Math.min(99, Math.max(0, pct));
}
