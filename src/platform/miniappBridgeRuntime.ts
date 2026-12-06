import {
  canonicalAppearance,
  canonicalHello,
  canonicalHelloAck,
  canonicalQrResult,
  canonicalTransfer,
  constantTimeEqual,
  decodeChunkFrame,
  encodeChunkFrame,
  generateHexId,
  hasValidDocumentMagic,
  hasValidImageMagic,
  hmacSha256Hex,
  sha256Hex,
} from './miniappBridgeCrypto';
import type {
  BridgeSessionConfig,
  HostAppearancePayload,
  PickFileOptions,
  PickFileResult,
  PickImageResult,
  RuntimeSaveResult,
  ScanQrResult,
} from './host/types';

const CHUNK_SIZE_BYTES = 131072; // 128 KiB
const MAX_CHUNK_SIZE_BYTES = 524288; // 512 KiB
const WINDOW_CHUNKS = 8;
const ACK_EVERY_CHUNKS = 4;
const RECONNECT_DELAYS_MS = [400, 1000, 2000, 4000, 8000];
const DEFAULT_MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const TRANSFER_IDLE_TIMEOUT_MS = 30000;
const FILE_HANDOFF_TIMEOUT_MS = 300000;
const INTERACTIVE_REQ_TIMEOUT_MS = 120000;
const DEFAULT_IDLE_RELEASE_MS = 120000;
const DEFAULT_CONNECT_TIMEOUT_MS = 10000;

interface OutgoingTransfer {
  id: string;
  totalChunks: number;
  ackedIndex: number;
  notifyAck: () => void;
  resolveDone: (res: RuntimeSaveResult) => void;
  timer: ReturnType<typeof setTimeout> | null;
}

interface IncomingUpload {
  id: string;
  reqId: string;
  kind: 'image' | 'file';
  filename: string;
  mime: string;
  size: number;
  chunkSize: number;
  totalChunks: number;
  sha256: string;
  chunks: Array<Uint8Array | null>;
  receivedCount: number;
  receivedBytes: number;
  timer: ReturnType<typeof setTimeout> | null;
}

interface PendingInteractiveRequest<T> {
  reqId: string;
  kind?: 'image' | 'file';
  maxBytes?: number;
  resolve: (val: T) => void;
  timer: ReturnType<typeof setTimeout> | null;
}

export class MiniappBridgeRuntime {
  private readonly session: BridgeSessionConfig;
  private socket: WebSocket | null = null;
  private peerVerified = false;
  private terminated = false;
  private myNonce = '';
  private reconnectAttempt = 0;
  private consecutivePreOpenCloses = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private lastActivityAt = Date.now();
  private readonly idleTimeoutMs: number;
  private onVisibilityChange: (() => void) | null = null;
  private onOnline: (() => void) | null = null;

  private latestAppearance: HostAppearancePayload | null = null;
  private latestAppearanceTs = 0;
  private lastSentAppearanceSig = '';
  private inboundQueue: Promise<void> = Promise.resolve();
  private saveQueue: Promise<void> = Promise.resolve();

  private readonly openWaiters: Array<(ok: boolean) => void> = [];
  private readonly outgoingTransfers = new Map<string, OutgoingTransfer>();
  private readonly incomingUploads = new Map<string, IncomingUpload>();
  private readonly pendingPickRequests = new Map<string, PendingInteractiveRequest<PickImageResult>>();
  private readonly pendingScanRequests = new Map<string, PendingInteractiveRequest<ScanQrResult>>();
  private readonly onSessionClosed?: (clearStorage: boolean) => void;
  private readonly onIdleRelease?: () => void;

  constructor(
    session: BridgeSessionConfig,
    opts?: {
      onSessionClosed?: (clearStorage: boolean) => void;
      onIdleRelease?: () => void;
      idleTimeoutMs?: number;
    }
  ) {
    this.session = session;
    this.onSessionClosed = opts?.onSessionClosed;
    this.onIdleRelease = opts?.onIdleRelease;
    this.idleTimeoutMs =
      typeof opts?.idleTimeoutMs === 'number' ? opts.idleTimeoutMs : DEFAULT_IDLE_RELEASE_MS;
  }

  start(): void {
    if (this.terminated) return;
    this.lastActivityAt = Date.now();
    this.bindLifecycleListeners();
    this.connect();
    this.touchActivity();
  }

  isTerminated(): boolean {
    return this.terminated;
  }

  private hasActiveWork(): boolean {
    return (
      this.outgoingTransfers.size > 0 ||
      this.incomingUploads.size > 0 ||
      this.pendingPickRequests.size > 0 ||
      this.pendingScanRequests.size > 0
    );
  }

  isIdleExpired(): boolean {
    if (this.terminated || this.idleTimeoutMs <= 0 || this.hasActiveWork()) {
      return false;
    }
    return Date.now() - this.lastActivityAt >= this.idleTimeoutMs;
  }

  isReady(): boolean {
    return Boolean(
      !this.terminated &&
        this.socket &&
        this.socket.readyState === WebSocket.OPEN &&
        this.peerVerified
    );
  }

  setAppearance(
    payload: HostAppearancePayload,
    opts?: { sendNow?: boolean; ts?: number }
  ): void {
    this.latestAppearance = { ...payload };
    if (typeof opts?.ts === 'number') {
      this.latestAppearanceTs = opts.ts;
    }
    this.touchActivity();
    if (opts?.sendNow === false) {
      this.lastSentAppearanceSig = canonicalAppearance(this.session.roomId, payload);
      return;
    }
    if (this.isReady()) {
      void this.flushAppearance();
    }
  }

  private async flushAppearance(): Promise<void> {
    const p = this.latestAppearance;
    if (!p || !this.isReady()) return;
    const canon = canonicalAppearance(this.session.roomId, p);
    if (canon === this.lastSentAppearanceSig) return;
    const mac = await hmacSha256Hex(this.session.sessionKey, canon);
    const payload: Record<string, unknown> = {
      v: 2,
      type: 'appearance_sync',
      ...p,
      mac,
      ...(this.latestAppearanceTs > 0 ? { ts: this.latestAppearanceTs } : {}),
    };
    if (this.sendJson(payload)) {
      this.lastSentAppearanceSig = canon;
    }
  }

  saveFile(
    blob: Blob,
    filename: string,
    kind: 'document' | 'image'
  ): Promise<RuntimeSaveResult> {
    const run = () => this.performSaveFile(blob, filename, kind);
    const chained = this.saveQueue.then(run, run);
    this.saveQueue = chained.then(
      () => undefined,
      () => undefined
    );
    return chained;
  }

  private async performSaveFile(
    blob: Blob,
    filename: string,
    kind: 'document' | 'image'
  ): Promise<RuntimeSaveResult> {
    this.touchActivity();
    const connected = await this.ensureConnected(DEFAULT_CONNECT_TIMEOUT_MS);
    if (!connected || !this.socket || !this.peerVerified) {
      return { ok: false, reason: 'NOT_CONNECTED' };
    }
    this.touchActivity();

    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (bytes.byteLength === 0) {
      return { ok: false, reason: 'EMPTY_FILE' };
    }
    if (kind === 'image' && !hasValidImageMagic(bytes)) {
      return { ok: false, reason: 'INVALID_IMAGE_FORMAT' };
    }
    if (kind === 'document' && !hasValidDocumentMagic(bytes, filename)) {
      return { ok: false, reason: 'INVALID_DOCUMENT_FORMAT' };
    }

    const transferId = generateHexId(16);
    const totalChunks = Math.ceil(bytes.byteLength / CHUNK_SIZE_BYTES);
    const mime =
      blob.type ||
      (kind === 'image'
        ? 'image/png'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    const sha256 = await sha256Hex(bytes);
    const mac = await hmacSha256Hex(
      this.session.sessionKey,
      canonicalTransfer(
        'w2h',
        this.session.roomId,
        transferId,
        '',
        kind,
        filename,
        mime,
        bytes.byteLength,
        totalChunks,
        sha256
      )
    );

    let wakeAck: (() => void) | null = null;
    const donePromise = new Promise<RuntimeSaveResult>((resolve) => {
      const tx: OutgoingTransfer = {
        id: transferId,
        totalChunks,
        ackedIndex: -1,
        notifyAck: () => {
          const fn = wakeAck;
          wakeAck = null;
          fn?.();
        },
        resolveDone: (res) => {
          const fn = wakeAck;
          wakeAck = null;
          fn?.();
          resolve(res);
        },
        timer: setTimeout(() => {
          this.outgoingTransfers.delete(transferId);
          wakeAck?.();
          wakeAck = null;
          resolve({ ok: false, reason: 'TRANSFER_TIMEOUT' });
        }, TRANSFER_IDLE_TIMEOUT_MS),
      };
      this.outgoingTransfers.set(transferId, tx);
    });

    const sentOffer = this.sendJson({
      v: 2,
      type: 'file_offer',
      id: transferId,
      kind,
      filename,
      mime,
      size: bytes.byteLength,
      chunkSize: CHUNK_SIZE_BYTES,
      totalChunks,
      sha256,
      mac,
    });
    if (!sentOffer) {
      this.abortOutgoingTransfer(transferId, { ok: false, reason: 'SEND_FAILED' });
      return donePromise;
    }

    for (let i = 0; i < totalChunks; i += 1) {
      while (true) {
        const tx = this.outgoingTransfers.get(transferId);
        if (!tx) return donePromise;
        if (i - tx.ackedIndex <= WINDOW_CHUNKS) break;
        await new Promise<void>((resolve) => {
          wakeAck = resolve;
        });
      }
      if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
        this.abortOutgoingTransfer(transferId, { ok: false, reason: 'SOCKET_CLOSED' });
        return donePromise;
      }

      const start = i * CHUNK_SIZE_BYTES;
      const end = Math.min(bytes.byteLength, start + CHUNK_SIZE_BYTES);
      const frame = encodeChunkFrame(transferId, i, bytes.subarray(start, end));
      this.socket.send(frame.buffer);

      const tx = this.outgoingTransfers.get(transferId);
      if (tx) {
        this.resetOutgoingTransferTimer(tx);
      }

      if (this.socket.bufferedAmount > 512 * 1024) {
        await new Promise<void>((resolve) => setTimeout(resolve, 16));
      }
    }

    return donePromise;
  }

  private async requestInteractivePick(
    kind: 'image' | 'file',
    maxBytes: number,
    extensions?: string[]
  ): Promise<PickImageResult> {
    this.touchActivity();
    const connected = await this.ensureConnected(DEFAULT_CONNECT_TIMEOUT_MS);
    if (!connected || !this.peerVerified) {
      return { status: 'error', message: 'NOT_CONNECTED' };
    }
    this.touchActivity();
    const reqId = generateHexId(12);
    return new Promise<PickImageResult>((resolve) => {
      const entry: PendingInteractiveRequest<PickImageResult> = {
        reqId,
        kind,
        maxBytes,
        resolve,
        timer: setTimeout(() => {
          this.pendingPickRequests.delete(reqId);
          this.touchActivity();
          resolve({ status: 'error', message: 'TIMEOUT' });
        }, INTERACTIVE_REQ_TIMEOUT_MS),
      };
      this.pendingPickRequests.set(reqId, entry);
      const payload: Record<string, unknown> = {
        v: 2,
        type: kind === 'file' ? 'req_pick_file' : 'req_pick_image',
        reqId,
        maxBytes,
      };
      if (extensions && extensions.length > 0) {
        payload.extensions = extensions;
      }
      if (!this.sendJson(payload)) {
        if (entry.timer !== null) clearTimeout(entry.timer);
        this.pendingPickRequests.delete(reqId);
        resolve({ status: 'error', message: 'SEND_FAILED' });
      }
    });
  }

  async pickImage(maxBytes = DEFAULT_MAX_UPLOAD_BYTES): Promise<PickImageResult> {
    return this.requestInteractivePick('image', maxBytes);
  }

  async pickFile(options?: PickFileOptions): Promise<PickFileResult> {
    const rawMax = options?.maxBytes;
    const maxBytes =
      typeof rawMax === 'number' && Number.isFinite(rawMax) && rawMax > 0
        ? Math.min(DEFAULT_MAX_UPLOAD_BYTES, Math.floor(rawMax))
        : DEFAULT_MAX_UPLOAD_BYTES;
    const extensions: string[] = [];
    if (Array.isArray(options?.extensions)) {
      for (const item of options.extensions) {
        const clean = String(item || '')
          .trim()
          .toLowerCase()
          .replace(/^\.+/, '');
        if (/^[a-z0-9]{1,16}$/.test(clean) && !extensions.includes(clean)) {
          extensions.push(clean);
        }
      }
    }
    return this.requestInteractivePick('file', maxBytes, extensions);
  }

  async scanQr(): Promise<ScanQrResult> {
    this.touchActivity();
    const connected = await this.ensureConnected(DEFAULT_CONNECT_TIMEOUT_MS);
    if (!connected || !this.peerVerified) {
      return { status: 'error', message: 'NOT_CONNECTED' };
    }
    this.touchActivity();
    const reqId = generateHexId(12);
    return new Promise<ScanQrResult>((resolve) => {
      const entry: PendingInteractiveRequest<ScanQrResult> = {
        reqId,
        resolve,
        timer: setTimeout(() => {
          this.pendingScanRequests.delete(reqId);
          this.touchActivity();
          resolve({ status: 'error', message: 'TIMEOUT' });
        }, INTERACTIVE_REQ_TIMEOUT_MS),
      };
      this.pendingScanRequests.set(reqId, entry);
      if (!this.sendJson({ v: 2, type: 'req_scan_qr', reqId })) {
        if (entry.timer !== null) clearTimeout(entry.timer);
        this.pendingScanRequests.delete(reqId);
        resolve({ status: 'error', message: 'SEND_FAILED' });
      }
    });
  }

  destroy(): void {
    this.terminated = true;
    this.clearIdleTimer();
    this.unbindLifecycleListeners();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    for (const id of Array.from(this.outgoingTransfers.keys())) {
      this.abortOutgoingTransfer(id, { ok: false, reason: 'BRIDGE_DESTROYED' });
    }
    for (const [, up] of this.incomingUploads) {
      if (up.timer !== null) clearTimeout(up.timer);
    }
    this.incomingUploads.clear();
    for (const [, req] of this.pendingPickRequests) {
      if (req.timer !== null) clearTimeout(req.timer);
      req.resolve({ status: 'error', message: 'BRIDGE_DESTROYED' });
    }
    this.pendingPickRequests.clear();
    for (const [, req] of this.pendingScanRequests) {
      if (req.timer !== null) clearTimeout(req.timer);
      req.resolve({ status: 'error', message: 'BRIDGE_DESTROYED' });
    }
    this.pendingScanRequests.clear();
    this.resolveOpenWaiters(false);
    try {
      this.socket?.close();
    } catch {
      // ignore
    }
    this.socket = null;
    this.peerVerified = false;
  }

  private connect(): void {
    if (this.terminated || typeof WebSocket === 'undefined') return;
    if (
      this.socket &&
      (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    const sep = this.session.wsUrl.includes('?') ? '&' : '?';
    const target = `${this.session.wsUrl}${sep}token=${encodeURIComponent(this.session.token)}`;

    let ws: WebSocket;
    try {
      ws = new WebSocket(target);
    } catch {
      this.resolveOpenWaiters(false);
      this.scheduleReconnect();
      return;
    }

    ws.binaryType = 'arraybuffer';
    this.socket = ws;

    let openedThisSocket = false;

    ws.addEventListener('open', () => {
      if (this.socket !== ws) return;
      openedThisSocket = true;
      this.reconnectAttempt = 0;
      this.consecutivePreOpenCloses = 0;
      this.peerVerified = false;
      this.lastSentAppearanceSig = '';
      void this.sendSignedHello(ws);
    });

    ws.addEventListener('message', (event: MessageEvent) => {
      if (this.socket !== ws) return;
      const data = event.data;
      this.inboundQueue = this.inboundQueue
        .then(async () => {
          if (this.socket !== ws) return;
          if (typeof data === 'string') {
            await this.handleTextMessage(data);
          } else if (data instanceof ArrayBuffer) {
            await this.handleBinaryMessage(data);
          } else if (typeof Blob !== 'undefined' && data instanceof Blob) {
            const buf = await data.arrayBuffer();
            if (this.socket === ws) await this.handleBinaryMessage(buf);
          }
        })
        .catch(() => {
          // Keep inbound queue alive
        });
    });

    ws.addEventListener('close', (event: CloseEvent) => {
      if (this.socket !== ws) return;
      this.socket = null;
      this.peerVerified = false;
      for (const id of Array.from(this.outgoingTransfers.keys())) {
        this.abortOutgoingTransfer(id, { ok: false, reason: 'SOCKET_CLOSED' });
      }
      if (!openedThisSocket && event.code === 1006) {
        this.consecutivePreOpenCloses += 1;
      } else {
        this.consecutivePreOpenCloses = 0;
      }
      if (
        event.code === 4000 ||
        event.code === 4001 ||
        this.consecutivePreOpenCloses >= 3
      ) {
        const shouldClearStorage = event.code === 4000 || this.consecutivePreOpenCloses >= 3;
        this.destroy();
        this.onSessionClosed?.(shouldClearStorage);
        return;
      }
      this.scheduleReconnect();
    });

    ws.addEventListener('error', () => {
      // close listener handles teardown
    });
  }

  private async sendSignedHello(ws: WebSocket): Promise<void> {
    this.myNonce = generateHexId(16);
    const mac = await hmacSha256Hex(
      this.session.sessionKey,
      canonicalHello(this.session.roomId, 'web', this.myNonce)
    );
    if (this.socket !== ws || ws.readyState !== WebSocket.OPEN) return;
    this.sendJson({ v: 2, type: 'hello', role: 'web', nonce: this.myNonce, mac });
  }

  private scheduleReconnect(): void {
    if (this.terminated || this.reconnectTimer !== null) return;
    const idx = Math.min(this.reconnectAttempt, RECONNECT_DELAYS_MS.length - 1);
    const delay = RECONNECT_DELAYS_MS[idx]!;
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private bindLifecycleListeners(): void {
    if (this.onVisibilityChange || typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }
    this.onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && !this.terminated) {
        if (this.isIdleExpired()) {
          this.destroy();
          this.onIdleRelease?.();
          return;
        }
        this.reconnectAttempt = 0;
        this.connect();
      }
    };
    this.onOnline = () => {
      if (!this.terminated) {
        this.reconnectAttempt = 0;
        this.connect();
      }
    };
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    window.addEventListener('online', this.onOnline);
  }

  private unbindLifecycleListeners(): void {
    if (typeof document !== 'undefined' && this.onVisibilityChange) {
      document.removeEventListener?.('visibilitychange', this.onVisibilityChange);
      this.onVisibilityChange = null;
    }
    if (typeof window !== 'undefined' && this.onOnline) {
      window.removeEventListener?.('online', this.onOnline);
      this.onOnline = null;
    }
  }

  private clearIdleTimer(): void {
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private touchActivity(): void {
    if (this.terminated || this.idleTimeoutMs <= 0) return;
    this.lastActivityAt = Date.now();
    this.clearIdleTimer();
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.terminated) return;
      if (this.hasActiveWork()) {
        this.touchActivity();
        return;
      }
      this.destroy();
      this.onIdleRelease?.();
    }, this.idleTimeoutMs);
  }

  private resolveOpenWaiters(ok: boolean): void {
    while (this.openWaiters.length > 0) {
      this.openWaiters.shift()?.(ok);
    }
  }

  public ensureConnected(timeoutMs = DEFAULT_CONNECT_TIMEOUT_MS): Promise<boolean> {
    if (this.terminated) return Promise.resolve(false);
    if (this.isReady()) return Promise.resolve(true);
    this.connect();
    return new Promise<boolean>((resolve) => {
      let settled = false;
      const timer = setTimeout(() => finish(false), timeoutMs);
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(ok);
      };
      this.openWaiters.push(finish);
    });
  }

  private sendJson(payload: Record<string, unknown>): boolean {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return false;
    try {
      this.socket.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  private resetOutgoingTransferTimer(tx: OutgoingTransfer): void {
    if (tx.timer !== null) clearTimeout(tx.timer);
    const timeoutMs =
      tx.ackedIndex >= tx.totalChunks - 1
        ? FILE_HANDOFF_TIMEOUT_MS
        : TRANSFER_IDLE_TIMEOUT_MS;
    tx.timer = setTimeout(() => {
      this.abortOutgoingTransfer(tx.id, { ok: false, reason: 'TRANSFER_TIMEOUT' });
    }, timeoutMs);
  }

  private abortOutgoingTransfer(id: string, res: RuntimeSaveResult): void {
    const tx = this.outgoingTransfers.get(id);
    if (!tx) return;
    if (tx.timer !== null) clearTimeout(tx.timer);
    this.outgoingTransfers.delete(id);
    this.touchActivity();
    tx.resolveDone(res);
  }

  private async markPeerVerified(): Promise<void> {
    const newlyVerified = !this.peerVerified;
    this.peerVerified = true;
    this.resolveOpenWaiters(true);
    if (newlyVerified) {
      await this.flushAppearance();
    }
  }

  private async handleTextMessage(raw: string): Promise<void> {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    const type = typeof msg.type === 'string' ? msg.type : '';
    this.touchActivity();

    if (type === 'hello') {
      if (msg.v !== 2 || msg.role !== 'host' || typeof msg.nonce !== 'string' || typeof msg.mac !== 'string') {
        return;
      }
      const expected = await hmacSha256Hex(
        this.session.sessionKey,
        canonicalHello(this.session.roomId, 'host', msg.nonce)
      );
      if (!constantTimeEqual(msg.mac, expected)) return;
      const ackMac = await hmacSha256Hex(
        this.session.sessionKey,
        canonicalHelloAck(this.session.roomId, 'web', msg.nonce)
      );
      this.sendJson({ v: 2, type: 'hello_ack', role: 'web', nonce: msg.nonce, mac: ackMac });
      await this.markPeerVerified();
      return;
    }

    if (type === 'hello_ack') {
      if (
        msg.v !== 2 ||
        msg.role !== 'host' ||
        typeof msg.nonce !== 'string' ||
        typeof msg.mac !== 'string' ||
        !this.myNonce ||
        !constantTimeEqual(msg.nonce, this.myNonce)
      ) {
        return;
      }
      const expected = await hmacSha256Hex(
        this.session.sessionKey,
        canonicalHelloAck(this.session.roomId, 'host', msg.nonce)
      );
      if (!constantTimeEqual(msg.mac, expected)) return;
      await this.markPeerVerified();
      return;
    }

    if (!this.peerVerified) return;

    switch (type) {
      case 'file_ack': {
        const id = typeof msg.id === 'string' ? msg.id : '';
        const tx = this.outgoingTransfers.get(id);
        if (!tx) break;
        const acked = typeof msg.acked === 'number' ? msg.acked : tx.ackedIndex;
        if (acked > tx.ackedIndex) tx.ackedIndex = acked;
        this.resetOutgoingTransferTimer(tx);
        tx.notifyAck();
        break;
      }
      case 'file_done': {
        const id = typeof msg.id === 'string' ? msg.id : '';
        this.abortOutgoingTransfer(id, {
          ok: Boolean(msg.ok),
          action: typeof msg.action === 'string' ? msg.action : undefined,
          reason: typeof msg.reason === 'string' ? msg.reason : undefined,
        });
        break;
      }
      case 'req_pick_image_cancel':
      case 'req_pick_file_cancel': {
        this.resolvePick(String(msg.reqId || ''), { status: 'cancel' });
        break;
      }
      case 'req_pick_image_error':
      case 'req_pick_file_error': {
        this.resolvePick(String(msg.reqId || ''), {
          status: 'error',
          message: typeof msg.message === 'string' ? msg.message : 'PICK_FAILED',
        });
        break;
      }
      case 'upload_offer': {
        await this.handleUploadOffer(msg);
        break;
      }
      case 'scan_qr_result': {
        const reqId = typeof msg.reqId === 'string' ? msg.reqId : '';
        const rawValue = typeof msg.rawValue === 'string' ? msg.rawValue : '';
        const mac = typeof msg.mac === 'string' ? msg.mac : '';
        const expected = await hmacSha256Hex(
          this.session.sessionKey,
          canonicalQrResult(this.session.roomId, reqId, rawValue)
        );
        if (!rawValue || !constantTimeEqual(mac, expected)) {
          this.resolveScan(reqId, { status: 'error', message: 'INTEGRITY_CHECK_FAILED' });
        } else {
          this.resolveScan(reqId, { status: 'ok', rawValue });
        }
        break;
      }
      case 'scan_qr_cancel': {
        this.resolveScan(String(msg.reqId || ''), { status: 'cancel' });
        break;
      }
      case 'scan_qr_error': {
        this.resolveScan(String(msg.reqId || ''), {
          status: 'error',
          message: typeof msg.message === 'string' ? msg.message : 'SCAN_FAILED',
        });
        break;
      }
      default:
        break;
    }
  }

  private async handleUploadOffer(msg: Record<string, unknown>): Promise<void> {
    const reqId = typeof msg.reqId === 'string' ? msg.reqId : '';
    const id = typeof msg.id === 'string' ? msg.id : '';
    const req = this.pendingPickRequests.get(reqId);
    if (!req || !/^[0-9a-f]{32}$/i.test(id)) return;
    if (this.incomingUploads.has(id)) return;

    const expectedKind: 'image' | 'file' = req.kind === 'file' ? 'file' : 'image';
    if (msg.kind !== undefined && msg.kind !== 'image' && msg.kind !== 'file') {
      this.sendJson({ v: 2, type: 'upload_done', id, ok: false, reason: 'INTEGRITY_CHECK_FAILED' });
      this.resolvePick(reqId, { status: 'error', message: 'INTEGRITY_CHECK_FAILED' });
      return;
    }
    const offerKind: 'image' | 'file' = msg.kind === 'file' ? 'file' : 'image';
    if (offerKind !== expectedKind) {
      this.sendJson({ v: 2, type: 'upload_done', id, ok: false, reason: 'INTEGRITY_CHECK_FAILED' });
      this.resolvePick(reqId, { status: 'error', message: 'INTEGRITY_CHECK_FAILED' });
      return;
    }

    const defaultFilename = offerKind === 'file' ? 'schedule.json' : 'wallpaper.jpg';
    const defaultMime = offerKind === 'file' ? 'application/json' : 'image/jpeg';
    const filename = typeof msg.filename === 'string' ? msg.filename : defaultFilename;
    const mime = typeof msg.mime === 'string' ? msg.mime : defaultMime;
    const size = typeof msg.size === 'number' ? Math.floor(msg.size) : 0;
    const chunkSize = typeof msg.chunkSize === 'number' ? Math.floor(msg.chunkSize) : 0;
    const totalChunks = typeof msg.totalChunks === 'number' ? Math.floor(msg.totalChunks) : 0;
    const sha256 = typeof msg.sha256 === 'string' ? msg.sha256.toLowerCase() : '';
    const mac = typeof msg.mac === 'string' ? msg.mac.toLowerCase() : '';

    const effectiveMaxBytes =
      typeof req.maxBytes === 'number' && req.maxBytes > 0
        ? req.maxBytes
        : DEFAULT_MAX_UPLOAD_BYTES;
    if (
      msg.v !== 2 ||
      size <= 0 ||
      size > effectiveMaxBytes ||
      chunkSize <= 0 ||
      chunkSize > MAX_CHUNK_SIZE_BYTES ||
      totalChunks !== Math.ceil(size / chunkSize) ||
      !/^[0-9a-f]{64}$/.test(sha256)
    ) {
      this.sendJson({ v: 2, type: 'upload_done', id, ok: false, reason: 'INTEGRITY_CHECK_FAILED' });
      this.resolvePick(reqId, { status: 'error', message: 'INTEGRITY_CHECK_FAILED' });
      return;
    }

    const expectedMac = await hmacSha256Hex(
      this.session.sessionKey,
      canonicalTransfer('h2w', this.session.roomId, id, reqId, offerKind, filename, mime, size, totalChunks, sha256)
    );
    if (!constantTimeEqual(mac, expectedMac)) {
      this.sendJson({ v: 2, type: 'upload_done', id, ok: false, reason: 'INTEGRITY_CHECK_FAILED' });
      this.resolvePick(reqId, { status: 'error', message: 'INTEGRITY_CHECK_FAILED' });
      return;
    }

    const upload: IncomingUpload = {
      id,
      reqId,
      kind: offerKind,
      filename,
      mime,
      size,
      chunkSize,
      totalChunks,
      sha256,
      chunks: new Array<Uint8Array | null>(totalChunks).fill(null),
      receivedCount: 0,
      receivedBytes: 0,
      timer: setTimeout(() => this.failUpload(upload, 'UPLOAD_TIMEOUT'), TRANSFER_IDLE_TIMEOUT_MS),
    };
    this.incomingUploads.set(id, upload);
    this.sendJson({ v: 2, type: 'upload_ack', id, acked: -1, received: 0 });
  }

  private async handleBinaryMessage(raw: ArrayBuffer): Promise<void> {
    if (!this.peerVerified) return;
    this.touchActivity();
    const frame = decodeChunkFrame(raw);
    if (!frame) return;
    const upload = this.incomingUploads.get(frame.transferIdHex);
    if (!upload) return;

    if (
      frame.chunkIndex < 0 ||
      frame.chunkIndex >= upload.totalChunks ||
      frame.payload.byteLength > upload.chunkSize
    ) {
      this.failUpload(upload, 'INTEGRITY_CHECK_FAILED');
      return;
    }

    const existing = upload.chunks[frame.chunkIndex];
    if (existing !== null) {
      if (existing.byteLength !== frame.payload.byteLength) {
        this.failUpload(upload, 'INTEGRITY_CHECK_FAILED');
      }
      return;
    }

    if (upload.receivedBytes + frame.payload.byteLength > upload.size) {
      this.failUpload(upload, 'INTEGRITY_CHECK_FAILED');
      return;
    }

    const copy = new Uint8Array(frame.payload.byteLength);
    copy.set(frame.payload);
    upload.chunks[frame.chunkIndex] = copy;
    upload.receivedCount += 1;
    upload.receivedBytes += copy.byteLength;

    if (upload.timer !== null) clearTimeout(upload.timer);
    upload.timer = setTimeout(() => this.failUpload(upload, 'UPLOAD_TIMEOUT'), TRANSFER_IDLE_TIMEOUT_MS);

    if (upload.receivedCount === upload.totalChunks || upload.receivedCount % ACK_EVERY_CHUNKS === 0) {
      this.sendJson({
        v: 2,
        type: 'upload_ack',
        id: upload.id,
        acked: frame.chunkIndex,
        received: upload.receivedCount,
      });
    }

    if (upload.receivedCount < upload.totalChunks) return;

    if (upload.timer !== null) clearTimeout(upload.timer);
    this.incomingUploads.delete(upload.id);

    if (upload.receivedBytes !== upload.size) {
      this.sendJson({ v: 2, type: 'upload_done', id: upload.id, ok: false, reason: 'INTEGRITY_CHECK_FAILED' });
      this.resolvePick(upload.reqId, { status: 'error', message: 'INTEGRITY_CHECK_FAILED' });
      return;
    }

    const merged = new Uint8Array(upload.size);
    let offset = 0;
    for (let i = 0; i < upload.totalChunks; i += 1) {
      const part = upload.chunks[i];
      if (!part) {
        this.sendJson({ v: 2, type: 'upload_done', id: upload.id, ok: false, reason: 'MISSING_CHUNK' });
        this.resolvePick(upload.reqId, { status: 'error', message: 'MISSING_CHUNK' });
        return;
      }
      merged.set(part, offset);
      offset += part.byteLength;
    }

    const actualSha256 = await sha256Hex(merged);
    if (!constantTimeEqual(actualSha256, upload.sha256)) {
      this.sendJson({ v: 2, type: 'upload_done', id: upload.id, ok: false, reason: 'INTEGRITY_CHECK_FAILED' });
      this.resolvePick(upload.reqId, { status: 'error', message: 'INTEGRITY_CHECK_FAILED' });
      return;
    }
    if (upload.kind === 'image' && !hasValidImageMagic(merged)) {
      this.sendJson({ v: 2, type: 'upload_done', id: upload.id, ok: false, reason: 'INVALID_IMAGE_FORMAT' });
      this.resolvePick(upload.reqId, { status: 'error', message: 'INVALID_IMAGE_FORMAT' });
      return;
    }

    const fallbackName = upload.kind === 'file' ? 'schedule.json' : 'wallpaper.jpg';
    const fallbackMime = upload.kind === 'file' ? 'application/json' : 'image/jpeg';
    const file = new File([merged.buffer], upload.filename || fallbackName, {
      type: upload.mime || fallbackMime,
    });
    this.sendJson({ v: 2, type: 'upload_done', id: upload.id, ok: true });
    this.resolvePick(upload.reqId, { status: 'ok', file });
  }

  private failUpload(upload: IncomingUpload, reason: string): void {
    if (upload.timer !== null) clearTimeout(upload.timer);
    this.incomingUploads.delete(upload.id);
    this.sendJson({ v: 2, type: 'upload_done', id: upload.id, ok: false, reason });
    this.resolvePick(upload.reqId, { status: 'error', message: reason });
  }

  private resolvePick(reqId: string, result: PickImageResult): void {
    const req = this.pendingPickRequests.get(reqId);
    if (!req) return;
    if (req.timer !== null) clearTimeout(req.timer);
    this.pendingPickRequests.delete(reqId);
    this.touchActivity();
    req.resolve(result);
  }

  private resolveScan(reqId: string, result: ScanQrResult): void {
    const req = this.pendingScanRequests.get(reqId);
    if (!req) return;
    if (req.timer !== null) clearTimeout(req.timer);
    this.pendingScanRequests.delete(reqId);
    this.touchActivity();
    req.resolve(result);
  }
}
