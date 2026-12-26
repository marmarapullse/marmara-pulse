# Marmara Pulse — Global EEW benchmark and acceptance criteria

**Status date:** 27 December 2026  
**Scope:** KO network stations in Sakarya, Düzce and Bolu only.  
**Purpose:** Engineering design and validation record. This document does not authorize public alerts and does not claim an operational earthquake early-warning service.

## 1. What this project is trying to do

Marmara Pulse is intended to detect the first usable seismic observations after an earthquake has begun, assess whether those observations are consistent with a real event, and—only after sufficient validation—support a rapid, location-specific protective notification. It is not an earthquake prediction system.

The possible benefit is a few seconds of extra time for people and automated systems that are far enough from the source. No warning can be guaranteed before strong shaking, especially close to the rupture. This is a physical limitation, not a software defect.

## 2. What leading systems do

### United States — USGS ShakeAlert

ShakeAlert does not depend on one trigger or one magnitude estimate. Its production architecture combines independent source algorithms, a solution aggregator, ground-motion estimation and a decision module. EPIC detects P-wave arrivals and estimates source parameters; FinDer adds finite-fault information from observed acceleration; GFAST-PGD adds GNSS displacement information for very large events. The decision module checks publication thresholds before messages are sent to licensed alert partners.

The published EPIC description requires P-wave triggers at four or more stations and at least 40% of nearby stations to have triggered. FinDer requires at least four spatially connected stations to exceed its PGA trigger threshold (the published ShakeAlert page specifies 2 cm/s²). These are examples of measured multi-station evidence—not numbers that can safely be copied into an eight-station regional network without local validation.

**Marmara Pulse implication:** retain separate detection and decision stages; update event estimates as more stations report; calculate station coverage and evidence quality; never treat one station or one packet as a public alert.

### Japan — JMA Earthquake Early Warning

JMA estimates the hypocenter, magnitude, expected intensity and arrival time of stronger motion from early waveform data recorded close to the source. The agency explicitly warns that lead time is often only seconds to a few tens of seconds and that areas close to the focus may receive no warning before strong shaking.

**Marmara Pulse implication:** show a location-specific estimate and its uncertainty; avoid a universal “X seconds left” promise; include a near-source limitation in user education and operational reporting.

### Mexico — SASMEX / CENAPRED

CENAPRED describes city-specific decisions that consider whether at least two sensor stations exceed preset energy levels, the estimated seismic energy, estimated magnitude and distance to the city being considered. Not every earthquake causes an alert.

**Marmara Pulse implication:** a trigger must be spatially coherent and relevant to the threatened settlement. Station count alone is insufficient; energy, distance, data freshness and the region exposed all matter.

### Taiwan — Central Weather Administration

Taiwan's real-time seismic network uses three-component observations transmitted to a central facility for real-time processing and archiving. The CWA describes rapid automated analysis and dissemination through public-warning channels, followed by more detailed intensity information.

**Marmara Pulse implication:** preserve all available components, centralise quality-controlled processing, and measure the complete route from sensor packet to notification—not just algorithm runtime.

### Phase picking — classical triggers versus modern machine-learning pickers

A classic STA/LTA trigger is useful as a fast, low-cost candidate generator, but it is not by itself a verified P-wave picker. Current open research implementations include **PhaseNet** and **EQTransformer**, available through the SeisBench ecosystem. PhaseNet produces probability traces for P, S and noise; EQTransformer combines earthquake detection and P/S phase picking and can provide model uncertainty. A multi-dataset benchmark compared six deep-learning pickers with a classical Baer–Kradolfer picker and found strong performance from PhaseNet, EQTransformer and GPD, while also showing that dataset/domain match matters.

**Marmara Pulse implication:** keep recursive STA/LTA as a low-latency fallback/candidate generator; benchmark PhaseNet and EQTransformer offline against labelled Turkish/Kandilli/AFAD waveforms before choosing a production picker. Their documented 3-component input means the model path needs synchronised vertical plus both horizontal channels. The current low-latency SeedLink analysis subscription is vertical-only, so a 3-component ML picker is **not yet enabled**. Where an authorised source supports it, acquire all three components into a separate aligned waveform buffer; do not feed N/E/Z traces into one station-keyed STA/LTA state. Do not add a heavy PyTorch inference dependency to the main Render web process before measuring CPU/RAM and latency; use a separately measured worker if inference proves suitable.

## 3. Architecture to build

1. **Acquisition:** connect only to identified and authorised streams. Record provider, station, channel, protocol, packet sequence, sample times and receive time.
2. **Freshness and integrity:** separately measure transport state, handshake, last raw packet age, MiniSEED decode result, clock skew, sequence loss, sample rate and continuity gap.
3. **Instrument correction:** match the waveform time interval to the correct channel response in StationXML; remove the complete instrument response (including every applicable stage) with a validated response engine such as Evalresp; record units and processing metadata.
4. **Signal analysis:** use a short-term/long-term trigger as a candidate generator, not as proof of P-wave arrival. Add waveform quality checks, channel checks, noise assessment, phase discrimination, station-to-station timing, spatial coherence and event de-duplication.
5. **Event solution:** update origin time, location, magnitude proxy and uncertainty as observations arrive. Use ground-motion relations only within a documented validity range; distinguish measured motion from modelled shaking.
6. **Decision and delivery:** apply a separately governed decision policy, then measure notification publication and receipt latency on real devices. Until independent validation and required institutional authorisation exist, event candidates remain experimental and public-warning behaviour remains disabled.

### New experimental research modules added in this branch

- `experimental-three-component-picker.js` validates fresh, calibrated, response-corrected E/N/Z waveforms from the same station, checks their timing alignment, forms a vector-magnitude trace and applies a research-only AIC variance-change onset estimator. It returns `experimental_onset_candidate`; it **does not label a confirmed P phase** and is not wired to the production STA/LTA or warning path.
- `experimental-event-locator.js` accepts only externally supplied, independently validated, fresh SeedLink P picks from at least four distinct stations with adequate spatial baseline. It requires the caller to provide the P-wave velocity and geographic/depth grid explicitly; there is no default Sakarya–Düzce–Bolu velocity model. It returns an experimental location candidate with residuals and keeps `locationConfirmed=false` and `warningEligible=false`.
- Their current tests use synthetic signals and synthetic travel times only. They prove input validation and algorithm mechanics, **not** picker accuracy on Turkish earthquake records, the suitability of a local velocity model, event-location accuracy, or early-warning performance.
- The current production live subscription remains vertical-channel-only for the lightweight STA/LTA candidate path. Three-component research processing is separate until E/N/Z stream capture, channel response correction, cross-channel time alignment and labelled-event benchmarking pass.

## 4. Acceptance ladder — never collapse these states

| Level | Evidence required | What may be claimed |
|---|---|---|
| A0 Inventory | Station metadata and location verified | Station is in the regional inventory |
| A1 Transport | TCP/TLS/WebSocket connection established | Provider endpoint is reachable |
| A2 Protocol | SeedLink greeting and commands accepted | Protocol session works |
| A3 Station | Provider catalogue or direct subscription confirms target station | Provider offers this station |
| A4 Raw waveform | SeedLink data frame parsed, followed by MiniSEED record decode with source ID and sample time | Raw data arrived; freshness must still be measured |
| A5 Live stream | Repeated advancing samples, acceptable sample age, no unacceptable continuity gaps | Stream met the defined live criteria during the measured interval |
| A6 Calibrated motion | Correct time-matched StationXML response, full-stage correction, physical units and plausibility checks | This channel's waveform was response-corrected |
| A7 Regional event candidate | Independent station evidence, phase/quality checks, timing and spatial consistency | Experimental event candidate; not a public warning |
| A8 Validated decision | Independently evaluated source solution, uncertainty, exposed-area estimate, false/missed alert assessment and approved decision policy | Decision is eligible for the separately authorised delivery process |
| A9 Delivery | Alert server, partner/device receipt and end-to-end latency measured | Notification delivery was confirmed for the measured recipients |

A successful handshake is not data. A station catalogue entry is not a live stream. A SeedLink frame envelope is not yet a decoded MiniSEED sample series. A 100 Hz sample rate is not a latency measurement. A mathematically valid response curve is not proof that a real waveform was calibrated. A locally generated test packet is not field evidence.

## 5. Current evidence in this branch

### Regional inventory

The implementation limits the station allowlist to:

- Sakarya: KO.SAUV
- Düzce: KO.UVEZ
- Bolu: KO.BOLI, KO.GOYN, KO.MDUB, KO.YUVA, KO.RUZG, KO.GERE

Inventory coordinates and instrument labels are descriptive metadata; they do not prove that a provider currently serves data.

### Live provider evidence

- EarthScope SeedLink v4 WebSocket endpoint: `wss://rtserve.earthscope.org/seedlink`.
- The latest WSS probe completed the handshake, discovered nine stations in the provider catalogue, found KO.MDUB among the regional targets, accepted STATION/SELECT/DATA and received four recognised raw SeedLink target data frames in its 15-second observation window.
- The other seven target stations were not listed by this provider in that test.
- ORFEUS ODC was confirmed as native SeedLink v3.3 TCP on port 18000; its observed catalogue contained no target station. It is not a regional live fallback.
- The independent official EarthScope Python client connected through TLS on port 18500, negotiated SeedLink v4.0, received the station catalogue (4,164 entries), found KO.MDUB and decoded 41 real MiniSEED packets during a 45-second observation window. Plain TCP port 18000 was unreachable from that runner; TLS 18500 worked. **This is an independent verification/capture path; the main Node service still uses its WebSocket SeedLink adapter and has not yet been switched to this TLS/TCP client.**
- At receive time, packet data age in the latest run ranged from 4,229 ms to 12,290 ms (median 7,714 ms); a prior capture measured 3,851–12,190 ms (median 7,640 ms). Thus a subset arrived within 5 seconds, but the 5-second freshness target was not consistently met; the data-age distribution is not an end-to-end notification-latency measurement.
- The 40 decoded packets populated HHZ, HHN and HHE captures (100 Hz). Each resulting time series was contiguous within the captured window; all three channels matched ten-stage StationXML responses and passed full-stage EarthScope Evalresp calibration to m/s² (3/3 channels, zero calibration failures). The captured time span was approximately 46 seconds, not a long-duration continuity test.

The WSS probe's packet evidence is point-in-time evidence. It does not establish 60-minute continuity, continuous availability, or public-release readiness.
- EarthScope documents this as an archive-ingest stream: availability, completeness and latency are not guaranteed, and the service's own internal processing is normally well below one second. Therefore our measured 7–8 second median data age needs upstream feed investigation; it cannot be attributed solely to the Marmara Pulse client without additional source-side measurements. EarthScope also asks clients to use no more than five concurrent connections and to send protocol keepalive packets no more frequently than once every four minutes. Marmara Pulse's Node service uses one shared upstream WSS connection.

### Calibration evidence

An earlier real MiniSEED capture from KO.MDUB contained HHZ, HHN and HHE records at 100 Hz. The earlier captured channels passed a full 10-stage StationXML/Evalresp workflow. However, the latest independent-client run produced no capture files, so its real-waveform calibration step correctly failed. The separate StationXML/Evalresp metadata probe uses a synthetic spectral test vector and must not be described as an end-to-end real-waveform calibration.

### Processing and resilience

The branch contains an experimental STA/LTA and station-quorum candidate engine, waveform validation, an authenticated ingest path and a station health API. The station candidate is explicitly not a confirmed P-phase pick or a public alert. The 60-minute / 5-second deployment soak test is prepared but has not been run against a deployed build.

## 6. Release gates still open

- If desired, debug the Node TLS/18500 upstream-close behaviour; keep it opt-in until the same live HELLO and raw MiniSEED acceptance checks as WSS pass. The current Node service's production default remains the directly verified WSS path. Obtain and verify a reliable, authorised live feed for additional stations in Sakarya, Düzce and Bolu; do not fabricate coverage where the provider does not offer it.
- Re-run the official client cross-check over TLS 18500 and the WSS stream; preserve the raw reports and confirm packet age, sample progression and decode quality.
- Demonstrate full-stage response correction on fresh real MiniSEED for every channel that will enter analysis.
- Run a deployment-backed 60-minute / 5-second soak test; report downtime, stale intervals, sample advancement, gaps, packet loss and recovery.
- Validate the new AIC 3-component onset candidates against labelled local P picks; compare classical FilterPicker/Baer–Kradolfer, PhaseNet and EQTransformer on the same held-out waveform set; validate synchronised E/N/Z response correction, multi-station coincidence, the local velocity model, source-location uncertainty and expected shaking against labelled historical waveforms and independent test events.
- Test public notification latency end to end, including real device receipt; document false alarms and missed detections.
- Conduct public-warning review and institutional coordination as a separate approval process. No public-warning threshold is changed by this engineering branch.

## 7. Operational metrics required in every report

- Provider and station identity; transport and protocol state.
- Raw packet receive time, sample start/end time, data age at receive and upstream latency where measurable.
- Sequence progression, packet count, sample rate, continuity gaps and clock skew.
- Decode time, response-correction time, analysis time and queue delay.
- Number of stations with fresh raw data and number with calibrated advancing samples.
- Candidate creation time, update count, source uncertainty and the exact evidence used.
- Decision time, publication time, partner receipt time, device receipt time and total delivery latency.
- False-positive, false-negative, missed-event, late-alert and recovery metrics from labelled tests.

## 8. References

- SeisBench PhaseNet and EQTransformer waveform-model catalogue: https://seisbench.readthedocs.io/en/stable/pages/documentation/models/waveform_models.html
- Quantitative benchmark of deep-learning phase pickers (including cross-domain transfer): https://agupubs.onlinelibrary.wiley.com/doi/10.1029/2021JB023499
- PhaseNet original method and P/S probability outputs: https://arxiv.org/abs/1803.03211
- EarthScope SeedLink service limits, connection and latency expectations: https://docs.earthscope.org/service/seedlink
- USGS ShakeAlert algorithms and processing chain: https://www.shakealert.org/system-information/shakealert-system-algorithms/
- USGS, ShakeAlert overview and alert partners: https://www.usgs.gov/programs/earthquake-hazards/science/earthquake-early-warning-overview
- USGS, Alaska ShakeAlert implementation plan (system architecture, aggregators, decision module and health messages): https://pubs.usgs.gov/publication/ofr20251003/full
- Japan Meteorological Agency, Earthquake Early Warning: https://www.jma.go.jp/jma/en/Activities/eew1.html
- Japan Meteorological Agency, examples and limitations: https://www.jma.go.jp/jma/en/Activities/eew2.html
- CENAPRED, SASMEX alert criteria: https://www.gob.mx/cenapred/articulos/como-funciona-la-alerta-sismica-la-ciencia-detras-de-esos-segundos-de-prevencion
- Taiwan Central Weather Administration, real-time seismic network: https://scweb.cwa.gov.tw/en-us/guidance/faqdetail/183
- Taiwan Central Weather Administration, seismic monitoring and warning missions: https://scweb.cwa.gov.tw/en-us/page/intro/33

---

**Important:** This is an engineering research and validation plan. It is not a certified public earthquake warning service and must never be represented as one before the open gates above have been closed.
