'use strict';

const DEFAULT_RECONNECT_DELAY_MS = 5000;
const MAX_RECONNECT_DELAY_MS = 120000;
const BACKOFF_FACTOR = 1.8;

function nextSeedLinkReconnect(currentDelayMs, randomValue = Math.random()) {
  const current = Number.isFinite(currentDelayMs)
    ? Math.max(1000, Math.min(MAX_RECONNECT_DELAY_MS, Math.round(currentDelayMs)))
    : DEFAULT_RECONNECT_DELAY_MS;
  const random = Number.isFinite(randomValue) ? Math.max(0, Math.min(1, randomValue)) : 0.5;
  // Equal jitter avoids synchronised reconnect storms without retrying immediately.
  const delayMs = Math.max(1000, Math.round(current * (0.5 + random * 0.5)));
  const nextDelayMs = Math.min(MAX_RECONNECT_DELAY_MS, Math.round(current * BACKOFF_FACTOR));
  return { delayMs, nextDelayMs };
}

module.exports = {
  DEFAULT_RECONNECT_DELAY_MS,
  MAX_RECONNECT_DELAY_MS,
  BACKOFF_FACTOR,
  nextSeedLinkReconnect
};
