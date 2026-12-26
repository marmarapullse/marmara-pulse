'use strict';

function evaluateStationSoak(report, options = {}) {
  const minPollSuccessRatio = Number.isFinite(options.minPollSuccessRatio) ? options.minPollSuccessRatio : 0.99;
  const minLivePollRatio = Number.isFinite(options.minLivePollRatio) ? options.minLivePollRatio : 0.95;
  const minFreshStations = Number.isInteger(options.minFreshStations) ? Math.max(1, options.minFreshStations) : 4;
  const minAdvancingSamples = Number.isInteger(options.minAdvancingSamples) ? Math.max(2, options.minAdvancingSamples) : 10;
  const maxAllowedGapMs = Number.isFinite(options.maxAllowedGapMs) ? options.maxAllowedGapMs : 2000;
  const minimumDurationRatio = Number.isFinite(options.minimumDurationRatio) ? options.minimumDurationRatio : 0.99;

  const successfulPolls = Number(report?.pollCount) || 0;
  const failedPolls = Number(report?.failedPolls) || 0;
  const attempts = successfulPolls + failedPolls;
  const pollSuccessRatio = attempts ? successfulPolls / attempts : 0;
  const actualDurationMs = Number(report?.actualDurationMs) || 0;
  const plannedDurationMs = Number(report?.plannedDurationMs) || 0;
  const durationRatio = plannedDurationMs > 0 ? actualDurationMs / plannedDurationMs : 0;
  const stations = Object.entries(report?.stations || {});
  const passingStations = stations.filter(([, stat]) =>
    Number(stat?.livePollRatio) >= minLivePollRatio
    && Number(stat?.advancedSamples) >= minAdvancingSamples
    && Number(stat?.gapEvents || 0) === 0
    && Number(stat?.maxReportedGapMs || 0) <= maxAllowedGapMs
  ).map(([id]) => id);

  const checks = [
    { name: 'minimum-poll-success-ratio', passed: pollSuccessRatio >= minPollSuccessRatio, observed: pollSuccessRatio, required: minPollSuccessRatio },
    { name: 'minimum-duration', passed: durationRatio >= minimumDurationRatio, observed: durationRatio, required: minimumDurationRatio },
    { name: 'fresh-advancing-stations', passed: passingStations.length >= minFreshStations, observed: passingStations.length, required: minFreshStations }
  ];
  return {
    passed: checks.every(check => check.passed),
    attemptedPolls: attempts,
    successfulPolls,
    failedPolls,
    pollSuccessRatio,
    actualDurationMs,
    plannedDurationMs,
    durationRatio,
    stationsObserved: stations.length,
    passingFreshStations: passingStations,
    requirements: { minPollSuccessRatio, minLivePollRatio, minFreshStations, minAdvancingSamples, maxAllowedGapMs, minimumDurationRatio },
    checks
  };
}

module.exports = { evaluateStationSoak };
