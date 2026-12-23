#!/usr/bin/env python3
"""Build the bundled drum sample bank from locally downloaded source packs.

This script is a development helper. It reads source WAV files from /tmp/drumzips,
trims and normalises one hard hit per kit/voice, encodes them to small mono MP3s
and packs them into public/drums/samples.bin plus src/audio/drumSampleBank.ts.

Sources and licences are listed in public/drums/ATTRIBUTION.txt.
"""
from __future__ import annotations

import array
import json
import math
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = Path('/tmp/drumzips')
FFMPEG = '/tmp/ffmpeg/node_modules/ffmpeg-static/ffmpeg'
OUT_BIN = ROOT / 'public' / 'drums' / 'samples.bin'
OUT_MANIFEST = ROOT / 'src' / 'audio' / 'drumSampleBank.ts'
SAMPLE_RATE = 48000

# Max length in seconds for each voice. Cymbals keep a long natural tail.
MAX_SECONDS = {
    'kick': 0.9,
    'snare': 0.8,
    'clap': 0.8,
    'closedHat': 0.4,
    'openHat': 1.5,
    'highTom': 1.5,
    'midTom': 1.5,
    'floorTom': 1.6,
    'crash': 2.6,
    'ride': 2.6,
    'rideBell': 1.8,
    'splash': 1.8,
    'china': 2.2,
    'rimshot': 0.35,
    'cowbell': 0.8,
}
LONG_VOICES = {'crash', 'ride', 'rideBell', 'splash', 'china', 'openHat'}

KIT_ROOTS = {
    'electric': SRC / 'cr78',
    '808': SRC / 'tr808' / 'sounds-tr808-fischer-main',
    '909': SRC / 'tr909',
    'lofi': SRC / 'lm2',
    'acoustic': SRC / 'virtuosity-jazz',
    'jazz': SRC / 'swirly-brushes',
    'blues': SRC / 'drs-kit',
    'rock': SRC / 'big-rusty',
    'classicRock': SRC / 'gogodze-seventies',
    'punk': SRC / 'muldjord-kit',
    'indie': SRC / 'unruly-snares',
    'crocell': SRC / 'crocellkit',
}

# kit -> voice -> exact source file basename (or relative path for the 808 folders).
MAPPING = {
    'electric': {
        'kick': 'kick.wav',
        'snare': 'snare.wav',
        'closedHat': 'hihat.wav',
        'openHat': 'hihat-metal.wav',
        'crash': 'cymbal.wav',
        'cowbell': 'cowbell.wav',
        'rimshot': 'rim.wav',
    },
    '808': {
        'kick': 'bd8/BD0000.WAV',
        'snare': 'sd8/SD0000.WAV',
        'clap': 'cp8/CP.WAV',
        'closedHat': 'ch8/CH.WAV',
        'openHat': 'oh8/OH00.WAV',
        'highTom': 'ht8/HT00.WAV',
        'midTom': 'mt8/MT00.WAV',
        'floorTom': 'lt8/LT00.WAV',
        'crash': 'cy8/CY0000.WAV',
        'cowbell': 'cb8/CB.WAV',
        'rimshot': 'rs8/RS.WAV',
    },
    '909': {
        'kick': 'kick.wav',
        'snare': 'snare.wav',
        'clap': 'clap-1.wav',
        'closedHat': 'hihat-closed.wav',
        'openHat': 'hihat-open-1.wav',
        'highTom': 'tom-h.wav',
        'floorTom': 'tom-l.wav',
        'crash': 'cymbal.wav',
        'ride': 'ride.wav',
        'rimshot': 'rim.wav',
    },
    'lofi': {
        'kick': 'kick.wav',
        'snare': 'snare-m.wav',
        'clap': 'clap.wav',
        'closedHat': 'hihat-closed.wav',
        'openHat': 'hihat-open.wav',
        'highTom': 'tom-h.wav',
        'midTom': 'tom-m.wav',
        'floorTom': 'tom-l.wav',
        'crash': 'crash.wav',
        'ride': 'ride.wav',
        'cowbell': 'cowb.wav',
        'rimshot': 'stick-h.wav',
    },
    'acoustic': {
        'kick': 'Virtuosity Jazz - Kick (hard).wav',
        'snare': 'Virtuosity Jazz - Snare (hard).wav',
        'rimshot': 'Virtuosity Jazz - Rimshot (hard).wav',
        'closedHat': 'Virtuosity Jazz - Closed Hat (hard).wav',
        'openHat': 'Virtuosity Jazz - Open Hat (hard).wav',
        'highTom': 'Virtuosity Jazz - Rack Tom (hard).wav',
        'floorTom': 'Virtuosity Jazz - Floor Tom (hard).wav',
        'crash': 'Virtuosity Jazz - Crash (hard).wav',
        'ride': 'Virtuosity Jazz - Ride (hard).wav',
        'rideBell': 'Virtuosity Jazz - Ride Bell (hard).wav',
    },
    'jazz': {
        'kick': 'Swirly Brushes - Cajon Kick (hard).wav',
        'snare': 'Swirly Brushes - Snare (hard).wav',
        'rimshot': 'Swirly Brushes - Snare Edge (hard).wav',
        'closedHat': 'Swirly Brushes - Closed Hat (hard).wav',
        'openHat': 'Swirly Brushes - Open Hat (hard).wav',
        'highTom': 'Swirly Brushes - Tom 10 (hard).wav',
        'midTom': 'Swirly Brushes - Tom 13 (hard).wav',
        'floorTom': 'Swirly Brushes - Tom 16 (hard).wav',
        'crash': 'Swirly Brushes - Crash (hard).wav',
        'ride': 'Swirly Brushes - Ride (hard).wav',
        'splash': 'Swirly Brushes - Splash (hard).wav',
        'china': 'Swirly Brushes - China (hard).wav',
        'cowbell': 'Swirly Brushes - Cowbell (hard).wav',
    },
    'blues': {
        'kick': 'DRS Kit - Kick (hard).wav',
        'snare': 'DRS Kit - Snare (hard).wav',
        'rimshot': 'DRS Kit - Rim Click (hard).wav',
        'closedHat': 'DRS Kit - Closed Hat (hard).wav',
        'openHat': 'DRS Kit - Open Hat (hard).wav',
        'highTom': 'DRS Kit - Rack Tom (hard).wav',
        'midTom': 'DRS Kit - Floor Tom 1 (hard).wav',
        'floorTom': 'DRS Kit - Floor Tom 2 (hard).wav',
        'crash': 'DRS Kit - Crash Right (hard).wav',
        'ride': 'DRS Kit - Ride (hard).wav',
        'rideBell': 'DRS Kit - Ride Bell (hard).wav',
    },
    'rock': {
        'kick': 'Big Rusty - Kick (hard).wav',
        'snare': 'Big Rusty - Snare (hard).wav',
        'rimshot': 'Big Rusty - Rimshot (hard).wav',
        'closedHat': 'Big Rusty - Closed Hat (hard).wav',
        'openHat': 'Big Rusty - Open Hat (hard).wav',
        'highTom': 'Big Rusty - Tom 14 (hard).wav',
        'midTom': 'Big Rusty - Tom 18 (hard).wav',
        'floorTom': 'Big Rusty - Floor Tom 22 (hard).wav',
        'crash': 'Big Rusty - Crash (hard).wav',
        'ride': 'Big Rusty - Ride (hard).wav',
        'rideBell': 'Big Rusty - Ride Bell (hard).wav',
        'china': 'Big Rusty - China (hard).wav',
    },
    'classicRock': {
        'kick': 'Gogodze Seventies - Kick (hard).wav',
        'snare': 'Gogodze Seventies - Snare (hard).wav',
        'rimshot': 'Gogodze Seventies - Side Stick (hard).wav',
        'closedHat': 'Gogodze Seventies - Closed Hat (hard).wav',
        'openHat': 'Gogodze Seventies - Open Hat (hard).wav',
        'highTom': 'Gogodze Seventies - High Tom (hard).wav',
        'midTom': 'Gogodze Seventies - Mid Tom (hard).wav',
        'floorTom': 'Gogodze Seventies - Low Tom (hard).wav',
        'crash': 'Big Rusty - Crash (hard).wav',
        'ride': 'Big Rusty - Ride (hard).wav',
        'rideBell': 'Big Rusty - Ride Bell (hard).wav',
        'china': 'Big Rusty - China (hard).wav',
    },
    'punk': {
        'kick': 'Muldjord Kit - Kick Left (hard).wav',
        'snare': 'Muldjord Kit - Snare (hard).wav',
        'closedHat': 'Muldjord Kit - Closed Hat (hard).wav',
        'openHat': 'Muldjord Kit - Open Hat (hard).wav',
        'highTom': 'Muldjord Kit - Tom 1 (hard).wav',
        'midTom': 'Muldjord Kit - Tom 2 (hard).wav',
        'floorTom': 'Muldjord Kit - Tom 3 (hard).wav',
        'crash': 'Muldjord Kit - Crash Right (hard).wav',
        'ride': 'Muldjord Kit - Ride (hard).wav',
        'rideBell': 'Muldjord Kit - Ride Bell (hard).wav',
        'china': 'Muldjord Kit - China (hard).wav',
    },
    'indie': {
        'kick': 'Unruly - Kick (hard).wav',
        'snare': 'Unruly - Snare 14 (hard).wav',
        'rimshot': 'Unruly - Rimshot 14 (hard).wav',
        'closedHat': 'Unruly - Closed Hat (hard).wav',
        'openHat': 'Unruly - Open Hat (hard).wav',
        'highTom': 'Unruly - High Tom 13 (hard).wav',
        'midTom': 'Unruly - Mid Tom 14 (hard).wav',
        'floorTom': 'Unruly - Low Tom 22 (hard).wav',
        'crash': 'Unruly - Crash (hard).wav',
        'ride': 'Unruly - Ride (hard).wav',
        'rideBell': 'Unruly - Ride Bell (hard).wav',
    },
    'crocell': {
        'kick': 'Crocell - kick (hard).wav',
        'snare': 'Crocell - snare (hard).wav',
        'rimshot': 'Crocell - rimshot (hard).wav',
        'closedHat': 'Crocell - closedHat (hard).wav',
        'openHat': 'Crocell - openHat (hard).wav',
        'highTom': 'Crocell - highTom (hard).wav',
        'midTom': 'Crocell - midTom (hard).wav',
        'floorTom': 'Crocell - floorTom (hard).wav',
        'crash': 'Crocell - crash (hard).wav',
        'ride': 'Crocell - ride (hard).wav',
        'rideBell': 'Crocell - rideBell (hard).wav',
        'splash': 'Crocell - splash (hard).wav',
        'china': 'Crocell - china (hard).wav',
    },
}

# Cymbals share the Big Rusty cymbals in classicRock, so resolve them from rock's root.
EXTRA_ROOTS = {'rock': KIT_ROOTS['rock']}


def find_file(kit: str, relative: str) -> Path:
    root = KIT_ROOTS[kit]
    direct = root / relative
    if direct.exists():
        return direct
    name = relative.split('/')[-1].lower()
    candidates = [p for p in root.rglob('*') if p.is_file() and p.name.lower() == name]
    if candidates:
        return candidates[0]
    if kit == 'classicRock':
        root2 = EXTRA_ROOTS['rock']
        candidates = [p for p in root2.rglob('*') if p.is_file() and p.name.lower() == name]
        if candidates:
            return candidates[0]
    raise FileNotFoundError(f'{kit}: {relative} not found in {root}')


def decode(path: Path) -> array.array:
    result = subprocess.run(
        [FFMPEG, '-v', 'error', '-i', str(path), '-f', 'f32le', '-ac', '1', '-ar', str(SAMPLE_RATE), '-'],
        check=True,
        stdout=subprocess.PIPE,
    )
    data = array.array('f')
    data.frombytes(result.stdout)
    if sys.byteorder != 'little':
        data.byteswap()
    return data


def trim_and_normalise(data: array.array, voice: str) -> array.array:
    if not data:
        return data
    peak = max(abs(v) for v in data) or 1.0
    threshold = peak * 0.008
    start = 0
    while start < len(data) and abs(data[start]) < threshold:
        start += 1
    if start > 48:
        start -= 48
    end = len(data) - 1
    while end > start and abs(data[end]) < peak * 0.004:
        end -= 1
    end = min(len(data), end + int(0.012 * SAMPLE_RATE))
    max_frames = int(MAX_SECONDS[voice] * SAMPLE_RATE)
    end = min(end, start + max_frames)
    trimmed = data[start:end]

    peak = max(abs(v) for v in trimmed) or 1.0
    gain = 0.9 / peak
    normalised = array.array('f', (max(-1.0, min(1.0, v * gain)) for v in trimmed))

    fade_in = min(int(0.001 * SAMPLE_RATE), len(normalised) // 4)
    for i in range(fade_in):
        normalised[i] *= i / fade_in
    fade_out = min(int(0.02 * SAMPLE_RATE), len(normalised) // 3)
    if fade_out > 0:
        for i in range(fade_out):
            normalised[len(normalised) - 1 - i] *= i / fade_out
    return normalised


def encode_mp3(data: array.array, voice: str) -> bytes:
    if sys.byteorder != 'little':
        data = array.array('f', data)
        data.byteswap()
    bitrate = '128k' if voice in LONG_VOICES else '96k'
    result = subprocess.run(
        [
            FFMPEG, '-v', 'error', '-f', 'f32le', '-ar', str(SAMPLE_RATE), '-ac', '1',
            '-i', 'pipe:0', '-c:a', 'libmp3lame', '-b:a', bitrate, '-ar', str(SAMPLE_RATE),
            '-ac', '1', '-f', 'mp3', 'pipe:1',
        ],
        input=data.tobytes(),
        check=True,
        stdout=subprocess.PIPE,
    )
    return result.stdout


def main() -> None:
    if not Path(FFMPEG).exists():
        raise SystemExit(f'ffmpeg not found at {FFMPEG}')
    OUT_BIN.parent.mkdir(parents=True, exist_ok=True)
    OUT_MANIFEST.parent.mkdir(parents=True, exist_ok=True)

    chunks: list[bytes] = []
    entries: list[dict[str, object]] = []
    offset = 0
    report: dict[str, list[dict[str, object]]] = {}
    for kit, voices in MAPPING.items():
        report[kit] = []
        for voice, relative in voices.items():
            source = find_file(kit, relative)
            trimmed = trim_and_normalise(decode(source), voice)
            mp3 = encode_mp3(trimmed, voice)
            key = f'{kit}:{voice}'
            entries.append({
                'key': key,
                'offset': offset,
                'length': len(mp3),
            })
            chunks.append(mp3)
            offset += len(mp3)
            report[kit].append({
                'voice': voice,
                'source': relative,
                'seconds': round(len(trimmed) / SAMPLE_RATE, 2),
                'mp3_kb': round(len(mp3) / 1024, 1),
            })
            print(f'{key:20s} {len(trimmed) / SAMPLE_RATE:5.2f}s  {len(mp3) / 1024:6.1f}KB  <- {source.name}')

    OUT_BIN.write_bytes(b''.join(chunks))
    lines = [
        '// Generated by scripts/build_drum_samples.py. Do not edit by hand.',
        'export const DRUM_SAMPLE_BANK_PATH = \'drums/samples.bin\';',
        '',
        'export type DrumSampleEntry = {',
        '  key: string;',
        '  offset: number;',
        '  length: number;',
        '};',
        '',
        'export const DRUM_SAMPLE_MANIFEST: DrumSampleEntry[] = [',
    ]
    for entry in entries:
        lines.append(
            f"  {{ key: '{entry['key']}', offset: {entry['offset']}, length: {entry['length']} }},"
        )
    lines.append('];')
    lines.append('')
    OUT_MANIFEST.write_text('\n'.join(lines))
    print(f'\nWrote {OUT_BIN} ({offset / 1024 / 1024:.2f} MB) with {len(entries)} samples')
    print(json.dumps({k: len(v) for k, v in report.items()}))


if __name__ == '__main__':
    main()
