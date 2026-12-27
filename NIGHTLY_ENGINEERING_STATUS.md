# Marmara Pulse — Engineering completion status

**As of:** 27 December 2026  
**Branch:** `region/sakarya-duzce-bolu-observatory-dec-2026`  
**Scope:** Sakarya, Düzce and Bolu only.

This status is intentionally evidence-based. “Implemented”, “unit-tested”, “live-observed”, “validated on real events” and “deployed” are separate states.

## 1. Data sources and access

**Implemented**
- Documented AFAD TDVMS provider coverage, station metadata and the public continuous-data request/archive workflow in `TDVMS_ACCESS_RESEARCH.md`.
- Added `LIVE_FEED_ACCESS_REQUEST_TEMPLATE_TR.md` for a limited, read-only pilot request for the eight regional KO stations.
- The app does not treat the TDVMS archive-request process as a push-based live stream.

**External dependency still open**
- No institutional live-feed access approval has been obtained. Any additional official feeds must be explicitly authorised by their providers.

## 2. Regional station inventory

The allowlist contains eight KO stations:

- Sakarya: KO.SAUV
- Düzce: KO.UVEZ
- Bolu: KO.BOLI, KO.GOYN, KO.MDUB, KO.YUVA, KO.RUZG, KO.GERE

**Live evidence**
- KO.MDUB was found in the EarthScope SeedLink v4 catalogue and accepted STATION/SELECT/DATA.
- It is the only one of the eight stations directly observed in the verified EarthScope stream tests.
- The other seven inventory entries are not described as live until independently observed.

## 3. Waveform transport and instrument correction

**Production default**
- Node service defaults to the directly observed EarthScope SeedLink v4 WebSocket endpoint.
- Latest provider CI probe completed a handshake, found KO.MDUB, accepted the station subscription and received four raw SeedLink data frames in its observation window.

**Independent official-client evidence**
- EarthScope's official Python client used TLS port 18500, found KO.MDUB and decoded 41 real MiniSEED packets over a 45-second window.
- The records contained HHZ, HHN and HHE at 100 Hz.
- All three records were matched with ten-stage StationXML and calibrated using full-stage EarthScope Evalresp into m/s²; the captured channels passed with zero calibration failures.
- This sample window is approximately 46 seconds, not a long-duration continuity test.
- Latest independently verified sample age at receive was 4.23–12.29 seconds, median 7.71 seconds; a prior successful capture measured 3.85–12.19 seconds, median 7.64 seconds. The five-second freshness goal is not consistently met. The five-second freshness objective was not consistently met; this is sample age, not end-to-end alert delivery latency.

**Node TLS adapter**
- A native TLS transport and unit tests were added.
- The live Node probe connected TLS to two resolved EarthScope IPv4 addresses, but the upstream closed before sending the SeedLink HELLO banner.
- The TLS adapter is therefore opt-in only (`SEEDLINK_ENABLE_EXPERIMENTAL_TLS=1`) and must not be used as a production fallback until it independently receives HELLO and waveform packets.
- The normal service default remains WSS.
- SeedLink reconnection now uses bounded equal-jitter exponential backoff (5 seconds initial ceiling, 120 seconds maximum); it resets only after a fresh, calibrated, non-delayed waveform sample is accepted, not merely when the transport opens.
- The independent official SeedLink client probe retries transient disconnects or silent subscribed streams once, does not retry providers whose station catalogue has no regional target, and preserves per-attempt packet/error history.

## 4. Signal processing and event solution

**Production path**
- Response-corrected, calibrated and sufficiently fresh vertical SeedLink samples enter the conservative STA/LTA candidate engine. The default candidate quorum is four distinct stations, aligned with the separate readiness gate.
- Samples older than the five-second live-analysis threshold are not used to create live trigger candidates.
- A station trigger candidate is explicitly not a confirmed P-phase pick. Its default quorum is four distinct stations, aligned with the separate operational readiness gate.
- The readiness evaluator keeps public warning disabled and blocks operational readiness without a validated phase picker and event-location model.

**Research-only modules added**
- `experimental-three-component-picker.js`: validates synchronised E/N/Z physical acceleration, computes vector magnitude and proposes an AIC change-point onset. It returns no confirmed phase and is not connected to the production warning path.
- `experimental-event-locator.js`: requires externally validated fresh P picks from at least four distinct stations, adequate geometry, and an explicit velocity model and geographic/depth grid. It returns an experimental location candidate with residuals; it never marks a location confirmed or warning-eligible.
- Tests for both modules use synthetic signals/travel times only. They do not establish accuracy on Turkish earthquake records or validate a local velocity model.
- PhaseNet and EQTransformer remain candidates for offline benchmarking against labelled local waveform records.

## 5. Health, resilience and test status

**Implemented**
- Health metrics distinguish handshake, raw packet receipt, calibrated samples, sample age, sample rate, upstream latency, processing time and continuity gaps.
- Fixed accepted-station count double-counting when the same station appears in both live and archive feeds.
- Health output now reports the configured SeedLink transport accurately.
- Provider workflows no longer suppress failed probe steps with `continue-on-error`.
- The 60-minute / five-second soak harness records sample advancement, duplicate sample polls, continuity gaps and failures, and writes an explicit passed/failed acceptance summary.
- Added a manual GitHub Actions workflow requiring a deployed HTTPS candidate URL. Its default regional soak quorum is four distinct fresh, advancing stations; the quorum can be varied explicitly for narrower transport diagnostics.

**Latest observed CI**
- Main application suite: **167 passed, 0 failed**.
- Research catalogue suite: **9 passed, 0 failed**.
- KO.MDUB StationXML/Evalresp validation: 3 channels passed.
- Latest completed public WSS provider probe: 4 raw KO.MDUB SeedLink data frames.
- Latest completed independent official-client run: 41 real MiniSEED packets decoded; HHZ/HHN/HHE at 100 Hz; 3/3 channels calibrated. Receive-time sample age: 3.85–12.19 seconds, median 7.64 seconds.
- The official-client live probe now retries a transient disconnect or a quiet target stream once, preserves per-attempt history, and still fails when no target packets are decoded after retries. The latest retry-enabled run is being checked separately.

**Testing still required**
- Run the manually triggered 60-minute / five-second soak test against a deployed candidate build. The workflow is ready; it has not yet been run because this PR is not deployed.
- Repeat fresh real MiniSEED capture/calibration at multiple times and measure whether the data age can consistently meet five seconds.
- Acquire live evidence for additional regional stations.
- Benchmark the experimental three-component picker against labelled local P-phase picks and compare classical pickers with PhaseNet/EQTransformer.
- Validate the velocity model and event-location residuals against independently located regional events.
- Measure notification delivery end-to-end on real devices.

## Deployment and public-warning status

- PR #25 remains draft-only, not merged and not deployed.
- No public-warning thresholds or authorization were changed.
- The remaining external and field-validation items cannot be closed by source-code changes alone. Until they pass, Marmara Pulse is an experimental seismic-data research system, not a certified public earthquake early-warning service.


## Latest Node three-component integration finding
- The independent provider probe accepted all three selectors for KO.MDUB and observed 11 raw MiniSEED2 frames in one 15-second window: HHZ 4, HHN 4, HHE 3.
- A separate 75-second run of the actual Node server handshook and received 63 raw frames; it built three channel buffers but did not produce a calibrated vertical packet or an aligned E/N/Z window. This is not being counted as successful application-level three-component ingestion.
- The reason was identified in the regional freshness policy: Bolu lies outside the older inner-Marmara bounds, so samples older than five seconds were rejected before they could reach calibration/research buffering. The production five-second threshold must remain unchanged for live STA/LTA and warning decisions.
- A new isolation path has been added: calibrated samples aged 5–10 seconds may populate the three-component research buffer with explicit delayed/non-operational flags; samples aged 10 seconds or more remain rejected. The buffer separately reports research-ready stations and operationally fresh stations. This latest path still requires its CI/integration rerun before it can be called verified.


## 27 December 2026 — final audit snapshot

This entry supersedes the earlier test counts and the pending Node-integration note above.

### Completed checks on the reviewed PR head
- Main application test suite: **181 tests passed, 0 failed** (Node.js test runner, commit `127ab3f5c448236de656ee44ce2915bb8a3a9e0e`).
- Research-catalog test workflow: **passed**.
- Public SeedLink WSS provider verification: **passed**; target KO.MDUB was discovered and raw SeedLink frames were received.
- Independent official EarthScope client: **passed**; 4 providers connected, 2 offered regional target data, and 78 MiniSEED packets were decoded during the 45-second observation. Captures were obtained only for KO.MDUB HHZ/HHN/HHE.
- Real-waveform calibration: **3/3 channels passed** using EIDA Federator StationXML with ten response stages and full-stage EarthScope Evalresp; output units were m/s² and no calibration errors were reported. The captured 45-second channel windows were not fully contiguous end-to-end, so this does not establish sustained stream continuity.
- Station metadata source register now lists all eight Sakarya–Düzce–Bolu KO inventory points with MDA links. This proves inventory metadata only, not live delivery.

### Remaining blocking live Node check
- Node WebSocket integration: **failed** and intentionally remains a required PR gate.
- The Node process connected and completed the SeedLink handshake. Across the 75-second run it received 61 raw frames with HHZ/HHN/HHE channel records, but the latest HHE record was **11.3 seconds old**, beyond the explicit ten-second research cutoff. It was correctly rejected; only HHZ/HHN were retained in the final research snapshot, and no aligned E/N/Z window was produced.
- Latest per-channel ages were approximately HHZ 7.7 s, HHN 6.9 s and HHE 11.3 s. Operational five-second freshness was not achieved; calibrated vertical operational packets remained zero. The public-warning flag stayed false.
- The research buffer now retains up to ten seconds (without changing the five-second operational threshold or the ten-second age cutoff). A deterministic regression test proves that staggered 5–10 s E/N/Z records can align while remaining delayed and warning-ineligible. The real WSS stream did not meet that research gate in this observation window.

### Merge and deployment decision
- PR #25 remains **draft, open, unmerged and undeployed**. Do not merge until the actual Node integration receives all three components within the research cutoff and creates an aligned research window. Do not relax the ten-second rejection or five-second operational limits to make CI green.
- The official-client calibration result is an independent provider/client proof; it is not a substitute for the Node production-path gate.
- No public station dashboard, waveform UI, public siren or automatic earthquake warning has been re-enabled. Station handling remains background-only.
- The regional 60-minute soak test has not been run against a deployed candidate. No Render deployment was performed as part of this audit.
