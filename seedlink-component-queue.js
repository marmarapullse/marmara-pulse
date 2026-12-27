'use strict';

class SeedLinkComponentQueue {
  constructor(options = {}) {
    this.ttlMs = Number.isFinite(options.ttlMs) ? Math.max(1000, options.ttlMs) : 15000;
    this.maxRecordsPerStation = Number.isInteger(options.maxRecordsPerStation)
      ? Math.max(1, options.maxRecordsPerStation)
      : 12;
    this.maxStations = Number.isInteger(options.maxStations)
      ? Math.max(1, options.maxStations)
      : 8;
    this.pending = new Map();
  }

  push(stationKey, record, now = Date.now()) {
    const key = String(stationKey || '').trim();
    const channel = String(record?.channel || '').trim().toUpperCase();
    const location = String(record?.location || '--');
    const rawRecord = Buffer.isBuffer(record?.rawRecord)
      ? Buffer.from(record.rawRecord)
      : Buffer.from(record?.rawRecord || []);
    if (!key || !/^[A-Z0-9]{3}$/.test(channel) || !['N', 'E'].includes(channel.slice(-1)) || !rawRecord.length) {
      return false;
    }

    const queue = (this.pending.get(key) || [])
      .filter(item => now >= item.receivedAt && now - item.receivedAt <= this.ttlMs);
    queue.push({
      network: String(record.network || ''),
      station: String(record.station || ''),
      location,
      channel,
      format: String(record.format || '2'),
      rawRecord,
      receivedAt: now
    });
    while (queue.length > this.maxRecordsPerStation) queue.shift();

    this.pending.delete(key);
    this.pending.set(key, queue);
    while (this.pending.size > this.maxStations) {
      this.pending.delete(this.pending.keys().next().value);
    }
    return true;
  }

  takeMatching(stationKey, vertical, now = Date.now()) {
    const key = String(stationKey || '').trim();
    const queue = this.pending.get(key) || [];
    this.pending.delete(key);
    const verticalChannel = String(vertical?.channel || '').trim().toUpperCase();
    const verticalLocation = String(vertical?.location || '--');
    if (!/^[A-Z0-9]{3}$/.test(verticalChannel)) return [];
    return queue.filter(item =>
      now >= item.receivedAt &&
      now - item.receivedAt <= this.ttlMs &&
      item.channel.slice(0, 2) === verticalChannel.slice(0, 2) &&
      item.location === verticalLocation
    );
  }

  clear(stationKey) {
    this.pending.delete(String(stationKey || '').trim());
  }

  clearAll() {
    this.pending.clear();
  }
}

module.exports = { SeedLinkComponentQueue };
