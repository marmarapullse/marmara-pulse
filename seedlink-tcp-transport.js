'use strict';

const { EventEmitter } = require('node:events');
const net = require('node:net');

const CONNECTING = 0;
const OPEN = 1;
const CLOSING = 2;
const CLOSED = 3;
const MAX_FRAME_BYTES = 2 * 1024 * 1024;
const MAX_BUFFER_BYTES = 4 * 1024 * 1024;

class SeedLinkTcpTransport extends EventEmitter {
  constructor(url, options = {}) {
    super();
    this.url = url;
    this.readyState = CONNECTING;
    this.buffer = Buffer.alloc(0);
    this.socket = null;
    this.closed = false;
    this.closeTimer = null;

    const endpoint = new URL(url);
    if (endpoint.protocol !== 'seedlink+tcp:' || !endpoint.hostname) {
      throw new Error('SeedLink TCP endpoint must use seedlink+tcp://host:port');
    }
    const port = Number(endpoint.port || 18000);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('SeedLink TCP port is invalid');
    }

    const connect = options.connect || net.connect;
    this.socket = connect({
      host: options.address || endpoint.hostname,
      port
    });
    this.socket.setNoDelay?.(true);
    this.socket.setTimeout?.(options.connectTimeoutMs || 15000, () => {
      this._fail(new Error('SeedLink TCP connection timed out'));
    });
    this.socket.on('connect', () => {
      if (this.closed) return;
      this.readyState = OPEN;
      this.socket.setTimeout?.(0);
      this.emit('open');
    });
    this.socket.on('data', chunk => {
      if (this.closed) return;
      this._append(chunk);
      this._parse();
    });
    this.socket.on('error', error => this._fail(error));
    this.socket.on('end', () => this._finish(1000, Buffer.from('upstream ended')));
    this.socket.on('close', () => this._finish(1000, Buffer.from('upstream closed')));
  }

  diagnostics() {
    return {
      readyState: this.readyState,
      bytesRead: Number(this.socket?.bytesRead) || 0,
      bytesWritten: Number(this.socket?.bytesWritten) || 0,
      remoteAddress: this.socket?.remoteAddress || null,
      remotePort: this.socket?.remotePort || null,
      serverName: new URL(this.url).hostname,
      bufferedBytes: this.buffer.length
    };
  }

  send(data) {
    if (this.readyState !== OPEN || !this.socket || this.socket.destroyed) {
      throw new Error('SeedLink TCP transport is not open');
    }
    this.socket.write(Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8'));
  }

  close(code = 1000, reason = '') {
    if (this.closed || this.readyState >= CLOSING) return;
    this.readyState = CLOSING;
    try { this.socket?.end(); } catch {}
    this.closeTimer = setTimeout(() => {
      try { this.socket?.destroy(); } catch {}
      this._finish(code, Buffer.from(String(reason)));
    }, 1000);
    this.closeTimer.unref?.();
  }

  terminate() {
    if (this.closed) return;
    this.readyState = CLOSING;
    try { this.socket?.destroy(); } catch {}
    this._finish(1006, Buffer.from('transport terminated'));
  }

  _append(chunk) {
    const next = Buffer.from(chunk);
    if (this.buffer.length + next.length > MAX_BUFFER_BYTES) {
      this._fail(new Error('SeedLink TCP receive buffer exceeded its safety limit'));
      return;
    }
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, next]) : next;
  }

  _parse() {
    while (!this.closed && this.buffer.length) {
      // SeedLink v4 data/INFO frame:
      // SE | format | subformat | uint32le payload length | uint64le sequence
      // | uint8 station-id length | station-id | payload.
      if (this.buffer.length >= 2 && this.buffer.toString('ascii', 0, 2) === 'SE') {
        if (this.buffer.length < 17) return;
        const payloadLength = this.buffer.readUInt32LE(4);
        const stationLength = this.buffer.readUInt8(16);
        const frameLength = 17 + stationLength + payloadLength;
        if (payloadLength > MAX_FRAME_BYTES || stationLength > 64 || frameLength < 18 || frameLength > MAX_FRAME_BYTES + 81) {
          this._fail(new Error('SeedLink TCP frame header is invalid or too large'));
          return;
        }
        if (this.buffer.length < frameLength) return;
        const frame = this.buffer.subarray(0, frameLength);
        this.buffer = this.buffer.subarray(frameLength);
        this.emit('message', Buffer.from(frame), true);
        continue;
      }

      const newline = this.buffer.indexOf(0x0a);
      if (newline < 0) {
        if (this.buffer.length > 8192) this._fail(new Error('SeedLink TCP text line exceeded 8 KiB'));
        return;
      }
      const line = this.buffer.subarray(0, newline + 1);
      this.buffer = this.buffer.subarray(newline + 1);
      this.emit('message', Buffer.from(line), false);
    }
  }

  _fail(error) {
    if (this.closed) return;
    this.emit('error', error);
    try { this.socket?.destroy(); } catch {}
    this._finish(1006, Buffer.from(error?.message || 'TCP transport error'));
  }

  _finish(code, reason) {
    if (this.closed) return;
    this.closed = true;
    this.readyState = CLOSED;
    if (this.closeTimer) clearTimeout(this.closeTimer);
    this.emit('close', code, reason);
  }
}

SeedLinkTcpTransport.CONNECTING = CONNECTING;
SeedLinkTcpTransport.OPEN = OPEN;
SeedLinkTcpTransport.CLOSING = CLOSING;
SeedLinkTcpTransport.CLOSED = CLOSED;

module.exports = { SeedLinkTcpTransport };
