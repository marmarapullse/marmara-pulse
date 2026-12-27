#!/usr/bin/env python3
"""Fetch and response-correct archived KOERI vertical waveforms for the 2022 Duzce event.

This is a retrospective algorithm validation, not a live-feed claim.
"""
import io
import json
import sys
from datetime import datetime, timezone

import numpy as np
import requests
from obspy import UTCDateTime, read, read_inventory
from filterpicker import filterpicker as FP

BASE = "https://eida.koeri.boun.edu.tr/fdsnws"
STATIONS = ["SAUV", "BOLI", "GOYN", "MDUB", "YUVA", "RUZG", "UVEZ", "GERE"]
START = UTCDateTime("2022-11-23T01:07:30")
END = UTCDateTime("2022-11-23T01:10:30")
OUT = "historical-duzce-2022-waveforms.json"

def request_bytes(url, params):
    response = requests.get(url, params=params, timeout=90)
    if response.status_code in (204, 404):
        return None
    response.raise_for_status()
    return response.content or None

traces = []
picks = []
errors = []
for station in STATIONS:
    try:
        params = {
            "network": "KO", "station": station, "location": "*", "channel": "??Z",
            "starttime": START.isoformat(), "endtime": END.isoformat()
        }
        raw = request_bytes(BASE + "/dataselect/1/query", params)
        if not raw:
            errors.append({"station": station, "reason": "no-waveform-data"})
            continue
        stream = read(io.BytesIO(raw), format="MSEED")
        stream.merge(method=1, fill_value="interpolate")
        channel_priority = {"HN": 0, "HH": 1, "BH": 2, "EH": 3, "SH": 4, "LH": 5}
        vertical_traces = sorted(
            [trace for trace in stream if trace.stats.channel.endswith("Z")],
            key=lambda trace: (channel_priority.get(trace.stats.channel[:2], 9), -trace.stats.sampling_rate)
        )
        selected_trace = vertical_traces[0] if vertical_traces else None
        if selected_trace is None:
            errors.append({"station": station, "reason": "no-vertical-channel"})
            continue
        stream = type(stream)([selected_trace])
        inv_raw = request_bytes(BASE + "/station/1/query", {
            "network": "KO", "station": station, "location": "*", "channel": "??Z",
            "starttime": START.isoformat(), "endtime": END.isoformat(),
            "level": "response", "format": "xml"
        })
        if not inv_raw:
            errors.append({"station": station, "reason": "no-response-metadata"})
            continue
        inventory = read_inventory(io.BytesIO(inv_raw), format="STATIONXML")
        for trace in stream:
            if not trace.stats.channel.endswith("Z"):
                continue
            trace.detrend("demean")
            trace.taper(max_percentage=0.02)
            nyquist = trace.stats.sampling_rate / 2
            pre_filt = (0.05, 0.1, min(15.0, nyquist * 0.65), min(18.0, nyquist * 0.85))
            if pre_filt[2] <= pre_filt[1] or pre_filt[3] <= pre_filt[2]:
                errors.append({"station": station, "reason": "sample-rate-too-low"})
                continue
            trace.remove_response(inventory=inventory, output="ACC", pre_filt=pre_filt, water_level=60)
            coords = inventory.get_coordinates(trace.id, trace.stats.starttime)
            data = np.asarray(trace.data, dtype=np.float64)
            if not np.isfinite(data).all():
                errors.append({"station": station, "reason": "response-corrected-trace-has-nonfinite-samples"})
                continue
            if len(data) < int(trace.stats.sampling_rate * 10):
                continue
            dt = float(trace.stats.delta)
            picker = FP.FilterPicker(dt, data, filter_window=1.6, longterm_window=3.2,
                                     t_up=0.16, threshold_1=20, threshold_2=10)
            pick_times, pick_uncertainties, pick_frequencies = picker.run()
            station_info = {
                "network": "KO", "code": station,
                "lat": float(coords["latitude"]), "lon": float(coords["longitude"])
            }
            traces.append({
                "station": station_info,
                "startTimeMs": float(trace.stats.starttime.timestamp) * 1000,
                "sampleRate": float(trace.stats.sampling_rate),
                "unit": "m/s2",
                "samples": data.tolist()
            })
            for index, pick_time in enumerate(np.asarray(pick_times).reshape(-1)):
                picks.append({
                    "station": "KO." + station,
                    "arrivalTimeMs": float(trace.stats.starttime.timestamp + float(pick_time)) * 1000,
                    "uncertaintySec": float(np.asarray(pick_uncertainties).reshape(-1)[index]) if len(pick_uncertainties) > index else None,
                    "frequencyBand": int(np.asarray(pick_frequencies).reshape(-1)[index]) if len(pick_frequencies) > index else None
                })
    except Exception as exc:
        errors.append({"station": station, "reason": str(exc)[:400]})

payload = {
    "event": {
        "id": "us7000irp8",
        "originTimeMs": 1669165695435,
        "lat": 40.836,
        "lon": 30.983,
        "depthKm": 10,
        "magnitude": 6.1
    },
    "source": "KOERI EIDA FDSN archived waveforms; response removed to acceleration",
    "window": {"start": START.isoformat(), "end": END.isoformat()},
    "traces": traces,
    "filterPickerReferencePicks": picks,
    "errors": errors
}
with open(OUT, "w", encoding="utf-8") as handle:
    json.dump(payload, handle, separators=(",", ":"))
print(json.dumps({
    "traces": len(traces),
    "stations": sorted({x["station"]["code"] for x in traces}),
    "referencePicks": len(picks),
    "errors": errors,
    "output": OUT
}, indent=2))
if len(traces) < 5:
    sys.exit("Historical Duzce replay requires at least five response-corrected vertical station traces.")
