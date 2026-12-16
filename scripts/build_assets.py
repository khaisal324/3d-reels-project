#!/usr/bin/env python3
"""
Per-Scene Cached Production Asset Builder (0-token local pipeline):
- Reads an episode JSON (e.g. episodes/ep01-aisatsu.json)
- For each scene, hashes {segments, voices, fps} to enable Per-Scene Cache
- Synthesizes dual-language voiceover (Indonesian + Japanese) via edge-tts
- Extracts word-level subtitle cues (with proportional fallback)
- Runs Rhubarb Lip Sync (-r phonetic) to generate mouth visemes (X, A-H)
- Computes 30fps audio RMS curve for organic head nod / talking bounce
- Generates royalty-free warm Japanese pentatonic kalimba BGM & mixes final audio
- Emits production.json + structured quiet log JSON for GitHub Pages Studio
"""

import asyncio
import hashlib
import json
import math
import os
import shutil
import subprocess
import sys
import time
import wave
from datetime import datetime, timezone
from pathlib import Path

import edge_tts
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT / ".cache"
PUBLIC_DATA = ROOT / "public" / "data"


def find_rhubarb() -> str:
    candidates = [
        os.environ.get("RHUBARB_BIN", ""),
        shutil.which("rhubarb") or "",
        "/home/antigravity/.local/rhubarb/Rhubarb-Lip-Sync-1.14.0-Linux/rhubarb",
        str(ROOT / ".tools" / "rhubarb" / "rhubarb"),
    ]
    for c in candidates:
        if c and os.path.isfile(c) and os.access(c, os.X_OK):
            return c
    raise FileNotFoundError(
        "Rhubarb binary not found. Set RHUBARB_BIN or install rhubarb on PATH."
    )


def sha256_obj(obj) -> str:
    raw = json.dumps(obj, sort_keys=True, ensure_ascii=False).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()[:16]


def run_cmd(cmd: list[str], log_lines: list[str]):
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        log_lines.append(f"CMD FAILED: {' '.join(cmd)}")
        log_lines.append(res.stderr[-800:])
        raise RuntimeError(f"Command failed ({res.returncode}): {' '.join(cmd)}\n{res.stderr[-400:]}")
    return res


def probe_duration(path: Path) -> float:
    res = subprocess.run(
        [
            "ffprobe",
            "-v", "error",
            "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    return float(res.stdout.strip())


async def synthesize_segment(text: str, voice: str, rate: str, out_mp3: Path) -> list[dict]:
    """Synthesize a segment with edge-tts and capture word timing cues."""
    comm = edge_tts.Communicate(text=text, voice=voice, rate=rate)
    word_cues = []
    audio_bytes = bytearray()

    async for chunk in comm.stream():
        ctype = chunk.get("type")
        if ctype == "audio":
            audio_bytes.extend(chunk["data"])
        elif ctype == "WordBoundary":
            # offset & duration are in 100-nanosecond ticks
            start = chunk["offset"] / 1e7
            dur = chunk["duration"] / 1e7
            word_cues.append({
                "text": chunk["text"],
                "start": round(start, 3),
                "end": round(start + dur, 3),
            })

    out_mp3.write_bytes(bytes(audio_bytes))
    dur_total = probe_duration(out_mp3)

    # Fallback: if voice didn't emit WordBoundary events, distribute proportionally
    if not word_cues:
        tokens = text.split() if " " in text.strip() else [text.strip()]
        total_chars = max(1, sum(len(t) for t in tokens))
        # Slight speech padding inside audio
        lead = min(0.08, dur_total * 0.08)
        usable = max(0.2, dur_total - lead * 1.5)
        cursor = lead
        for tok in tokens:
            w_dur = usable * (len(tok) / total_chars)
            word_cues.append({
                "text": tok,
                "start": round(cursor, 3),
                "end": round(cursor + w_dur, 3),
            })
            cursor += w_dur

    return word_cues


def compute_rms_curve(wav_path: Path, fps: int) -> list[float]:
    with wave.open(str(wav_path), "rb") as wf:
        sr = wf.getframerate()
        nframes = wf.getnframes()
        raw = wf.readframes(nframes)
        samples = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0

    dur = nframes / float(sr)
    total_video_frames = max(1, int(math.ceil(dur * fps)))
    win = max(1, int(sr / fps))
    vals = []
    for f in range(total_video_frames):
        i0 = int(f * sr / fps)
        i1 = min(len(samples), i0 + win)
        if i1 <= i0:
            vals.append(0.0)
        else:
            rms = float(np.sqrt(np.mean(samples[i0:i1] ** 2)))
            vals.append(rms)

    peak = max(vals) if vals else 1.0
    if peak < 1e-5:
        peak = 1.0
    # Normalize smoothly 0..1 with slight soft compression
    return [round(min(1.0, (v / peak) ** 0.75), 3) for v in vals]


def generate_cozy_bgm(duration_sec: float, out_wav: Path):
    """
    Synthesizes a warm, copyright-free Japanese pentatonic kalimba/bell loop
    (C5-D5-E5-G5-A5) with soft warm pad so educational Reels feel cozy & lively.
    """
    sr = 44100
    n = int(math.ceil((duration_sec + 0.5) * sr))
    t = np.arange(n, dtype=np.float32) / sr
    mix = np.zeros(n, dtype=np.float32)

    # Gentle warm pad chord progression (Cmaj7 -> Am7 -> Fmaj7 -> G6), 2s per bar
    chords = [
        [261.63, 329.63, 392.00, 493.88],
        [220.00, 261.63, 329.63, 392.00],
        [174.61, 220.00, 261.63, 329.63],
        [196.00, 246.94, 293.66, 329.63],
    ]
    bar_sec = 2.0
    for bar_idx in range(int(math.ceil(duration_sec / bar_sec)) + 1):
        b0 = int(bar_idx * bar_sec * sr)
        b1 = min(n, int((bar_idx + 1) * bar_sec * sr))
        if b0 >= n:
            break
        bt = np.arange(b1 - b0, dtype=np.float32) / sr
        env = np.sin(np.pi * bt / bar_sec) ** 0.6
        chord = chords[bar_idx % len(chords)]
        pad = np.zeros_like(bt)
        for freq in chord:
            pad += 0.045 * np.sin(2.0 * np.pi * freq * bt)
        mix[b0:b1] += pad * env

    # Playful plucked kalimba pentatonic arpeggio (0.5s steps)
    melody = [
        523.25, 659.25, 783.99, 659.25,
        587.33, 659.25, 880.00, 783.99,
        698.46, 659.25, 587.33, 523.25,
        587.33, 783.99, 659.25, 523.25,
    ]
    step = 0.5
    for step_idx in range(int(math.ceil(duration_sec / step))):
        s0 = int(step_idx * step * sr)
        note_len = int(0.85 * sr)
        s1 = min(n, s0 + note_len)
        if s0 >= n:
            break
        nt = np.arange(s1 - s0, dtype=np.float32) / sr
        f = melody[step_idx % len(melody)]
        # Kalimba timbre: fundamental + gentle 2nd harmonic + fast warm decay
        env = np.exp(-nt * 5.2) * (1.0 - np.exp(-nt * 120.0))
        pluck = 0.14 * np.sin(2.0 * np.pi * f * nt) + 0.03 * np.sin(2.0 * np.pi * (f * 2.0) * nt)
        mix[s0:s1] += pluck * env

    # Fade in (0.4s) and fade out (0.8s)
    fi = min(n, int(0.4 * sr))
    fo = min(n, int(0.8 * sr))
    mix[:fi] *= np.linspace(0.0, 1.0, fi, dtype=np.float32)
    mix[n - fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)

    mix = np.clip(mix, -0.95, 0.95)
    pcm = (mix * 32767.0).astype(np.int16)
    # Stereo duplicate
    stereo = np.column_stack([pcm, pcm]).ravel()
    with wave.open(str(out_wav), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(stereo.tobytes())


async def build_scene_assets(
    ep_id: str,
    scene: dict,
    voices: dict,
    fps: int,
    rhubarb_bin: str,
    log_lines: list[str],
) -> dict:
    t0 = time.time()
    scene_id = scene["id"]
    scene_hash = sha256_obj({
        "segments": scene["segments"],
        "voices": voices,
        "fps": fps,
        "v": 2,
    })

    sdir = CACHE_DIR / "episodes" / ep_id / scene_id
    sdir.mkdir(parents=True, exist_ok=True)
    meta_file = sdir / "scene_meta.json"
    wav_file = sdir / "scene.wav"
    mp3_file = sdir / "scene.mp3"
    lip_file = sdir / "lipsync.json"

    if meta_file.exists() and wav_file.exists() and mp3_file.exists() and lip_file.exists():
        cached = json.loads(meta_file.read_text(encoding="utf-8"))
        if cached.get("hash") == scene_hash:
            cached["cacheStatus"] = "CACHED"
            cached["buildMs"] = int((time.time() - t0) * 1000)
            return cached

    # Synthesize each segment in this scene
    seg_wavs = []
    subtitles = []
    cursor_sec = 0.0
    gap_sec = 0.16  # crisp natural breath between language switches

    # Generate tiny silence WAV once
    gap_wav = sdir / "_gap.wav"
    run_cmd([
        "ffmpeg", "-y", "-loglevel", "error",
        "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono",
        "-t", str(gap_sec), str(gap_wav),
    ], log_lines)

    # Small scene lead-in (0.14s) and tail breath (0.28s)
    lead_wav = sdir / "_lead.wav"
    tail_wav = sdir / "_tail.wav"
    run_cmd(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono", "-t", "0.14", str(lead_wav)], log_lines)
    run_cmd(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono", "-t", "0.28", str(tail_wav)], log_lines)

    seg_wavs.append(lead_wav)
    cursor_sec += 0.14

    for idx, seg in enumerate(scene["segments"]):
        lang = seg.get("lang", "id")
        voice = voices.get(lang, voices.get("id", "id-ID-GadisNeural"))
        rate = seg.get("rate", "+0%")
        text = seg["text"].strip()

        seg_mp3 = sdir / f"seg_{idx}.mp3"
        seg_wav = sdir / f"seg_{idx}.wav"
        word_cues = await synthesize_segment(text, voice, rate, seg_mp3)

        # Convert segment mp3 to uniform 44.1kHz mono wav, trimming trailing dead silence slightly
        run_cmd([
            "ffmpeg", "-y", "-loglevel", "error",
            "-i", str(seg_mp3),
            "-af", "silenceremove=stop_periods=-1:stop_duration=0.18:stop_threshold=-45dB",
            "-ar", "44100", "-ac", "1",
            str(seg_wav),
        ], log_lines)
        seg_dur = probe_duration(seg_wav)
        raw_mp3_dur = max(0.01, probe_duration(seg_mp3))
        scale_t = min(1.0, seg_dur / raw_mp3_dur)

        for wc in word_cues:
            subtitles.append({
                "lang": lang,
                "text": wc["text"],
                "start": round(cursor_sec + wc["start"] * scale_t, 3),
                "end": round(cursor_sec + min(seg_dur, wc["end"] * scale_t), 3),
            })

        seg_wavs.append(seg_wav)
        cursor_sec += seg_dur

        if idx < len(scene["segments"]) - 1:
            seg_wavs.append(gap_wav)
            cursor_sec += gap_sec

    seg_wavs.append(tail_wav)
    cursor_sec += 0.28

    # Concatenate all scene audio chunks cleanly
    concat_txt = sdir / "concat.txt"
    concat_txt.write_text(
        "\n".join(f"file '{p.resolve()}'" for p in seg_wavs) + "\n",
        encoding="utf-8",
    )
    scene_44k = sdir / "scene_44k.wav"
    run_cmd([
        "ffmpeg", "-y", "-loglevel", "error",
        "-f", "concat", "-safe", "0", "-i", str(concat_txt),
        "-c:a", "pcm_s16le", "-ar", "44100", "-ac", "1",
        str(scene_44k),
    ], log_lines)

    # 16kHz mono WAV for Rhubarb Lip Sync
    run_cmd([
        "ffmpeg", "-y", "-loglevel", "error",
        "-i", str(scene_44k), "-ar", "16000", "-ac", "1", str(wav_file),
    ], log_lines)

    # High quality MP3 for web & final mix
    run_cmd([
        "ffmpeg", "-y", "-loglevel", "error",
        "-i", str(scene_44k), "-ar", "44100", "-ac", "2", "-b:a", "128k", str(mp3_file),
    ], log_lines)

    # Run Rhubarb Lip Sync (phonetic recognizer supports Indonesian + Japanese!)
    run_cmd([
        rhubarb_bin, "-f", "json", "-r", "phonetic",
        str(wav_file), "-o", str(lip_file),
    ], log_lines)

    lip_data = json.loads(lip_file.read_text(encoding="utf-8"))
    duration = round(probe_duration(scene_44k), 3)
    rms = compute_rms_curve(wav_file, fps)

    result = {
        "id": scene_id,
        "hash": scene_hash,
        "duration": duration,
        "frames": int(math.ceil(duration * fps)),
        "mouthCues": lip_data.get("mouthCues", []),
        "subtitles": subtitles,
        "rms": rms,
        "wavPath": str(scene_44k),
        "mp3Path": str(mp3_file),
        "cacheStatus": "REBUILT",
        "buildMs": int((time.time() - t0) * 1000),
    }
    meta_file.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    return result


async def build_episode(episode_path: Path):
    t_start = time.time()
    log_lines = []
    ep = json.loads(episode_path.read_text(encoding="utf-8"))
    ep_id = ep["id"]
    settings = ep.get("settings", {})
    fps = int(settings.get("fps", 30))
    width = int(settings.get("width", 1080))
    height = int(settings.get("height", 1920))
    voices = settings.get("voices", {"id": "id-ID-GadisNeural", "ja": "ja-JP-NanamiNeural"})
    bgm_cfg = settings.get("bgm", {"enabled": True, "volume": 0.12})

    rhubarb_bin = find_rhubarb()
    out_ep_dir = PUBLIC_DATA / "episodes" / ep_id
    out_ep_dir.mkdir(parents=True, exist_ok=True)
    log_dir = PUBLIC_DATA / "logs"
    log_dir.mkdir(parents=True, exist_ok=True)
    (CACHE_DIR / "logs").mkdir(parents=True, exist_ok=True)

    scene_outputs = []
    scene_wav_paths = []
    global_cursor = 0.0
    global_frame_cursor = 0

    for sc in ep["scenes"]:
        s_res = await build_scene_assets(ep_id, sc, voices, fps, rhubarb_bin, log_lines)
        start_sec = round(global_cursor, 3)
        end_sec = round(global_cursor + s_res["duration"], 3)
        start_frame = global_frame_cursor
        frames = s_res["frames"]
        end_frame = start_frame + frames

        # Copy scene mp3 into public folder for per-scene web preview
        pub_scene_mp3 = out_ep_dir / f"{sc['id']}.mp3"
        shutil.copy2(s_res["mp3Path"], pub_scene_mp3)

        scene_outputs.append({
            "id": sc["id"],
            "title": sc["title"],
            "mood": sc.get("mood", "studio"),
            "expression": sc.get("expression", "open"),
            "flashcard": sc.get("flashcard", {}),
            "visualNote": sc.get("visualNote", ""),
            "hash": s_res["hash"],
            "cacheStatus": s_res["cacheStatus"],
            "buildMs": s_res["buildMs"],
            "startSec": start_sec,
            "endSec": end_sec,
            "duration": s_res["duration"],
            "startFrame": start_frame,
            "endFrame": end_frame,
            "frames": frames,
            "audioUrl": f"data/episodes/{ep_id}/{sc['id']}.mp3",
            "mouthCues": s_res["mouthCues"],
            "subtitles": s_res["subtitles"],
            "rms": s_res["rms"],
        })
        scene_wav_paths.append(Path(s_res["wavPath"]))
        global_cursor += s_res["duration"]
        global_frame_cursor = end_frame

    total_duration = round(global_cursor, 3)
    total_frames = global_frame_cursor

    # Concatenate full episode voiceover
    ep_cache_dir = CACHE_DIR / "episodes" / ep_id
    ep_cache_dir.mkdir(parents=True, exist_ok=True)
    voice_concat = ep_cache_dir / "voice_concat.txt"
    voice_concat.write_text(
        "\n".join(f"file '{p.resolve()}'" for p in scene_wav_paths) + "\n",
        encoding="utf-8",
    )
    voice_full_wav = ep_cache_dir / "voice_full.wav"
    run_cmd([
        "ffmpeg", "-y", "-loglevel", "error",
        "-f", "concat", "-safe", "0", "-i", str(voice_concat),
        "-c:a", "pcm_s16le", "-ar", "44100", "-ac", "2",
        str(voice_full_wav),
    ], log_lines)

    # Mix with cozy procedural BGM if enabled
    final_audio_mp3 = out_ep_dir / "audio.mp3"
    if bgm_cfg.get("enabled", True):
        bgm_wav = ep_cache_dir / "bgm.wav"
        generate_cozy_bgm(total_duration, bgm_wav)
        bgm_vol = float(bgm_cfg.get("volume", 0.12))
        run_cmd([
            "ffmpeg", "-y", "-loglevel", "error",
            "-i", str(voice_full_wav),
            "-i", str(bgm_wav),
            "-filter_complex",
            f"[0:a]loudnorm=I=-16:TP=-1.5:LRA=11[v];[1:a]volume={bgm_vol}[b];[v][b]amix=inputs=2:duration=first:dropout_transition=2[out]",
            "-map", "[out]",
            "-ar", "44100", "-ac", "2", "-b:a", "160k",
            str(final_audio_mp3),
        ], log_lines)
    else:
        run_cmd([
            "ffmpeg", "-y", "-loglevel", "error",
            "-i", str(voice_full_wav),
            "-af", "loudnorm=I=-16:TP=-1.5:LRA=11",
            "-ar", "44100", "-ac", "2", "-b:a", "160k",
            str(final_audio_mp3),
        ], log_lines)

    # Write production manifest used by BOTH Remotion/Three.js render & GitHub Pages Live Preview
    production = {
        "episodeId": ep_id,
        "title": ep["title"],
        "topic": ep.get("topic", ""),
        "fps": fps,
        "width": width,
        "height": height,
        "totalDuration": total_duration,
        "totalFrames": total_frames,
        "audioUrl": f"data/episodes/{ep_id}/audio.mp3",
        "videoUrl": f"data/episodes/{ep_id}/final.mp4",
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "scenes": scene_outputs,
    }
    prod_path = out_ep_dir / "production.json"
    prod_path.write_text(json.dumps(production, ensure_ascii=False, indent=2), encoding="utf-8")

    # Save structured log for GitHub Pages Logs Tab
    elapsed = round(time.time() - t_start, 2)
    run_log = {
        "runId": f"assets-{ep_id}-{int(time.time())}",
        "stage": "produce_assets",
        "episodeId": ep_id,
        "status": "success",
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "elapsedSec": elapsed,
        "totalDurationSec": total_duration,
        "totalFrames": total_frames,
        "scenes": [
            {
                "id": s["id"],
                "title": s["title"],
                "cacheStatus": s["cacheStatus"],
                "duration": s["duration"],
                "visemeCount": len(s["mouthCues"]),
                "buildMs": s["buildMs"],
            }
            for s in scene_outputs
        ],
    }
    (log_dir / f"{ep_id}-assets.json").write_text(json.dumps(run_log, ensure_ascii=False, indent=2), encoding="utf-8")

    # Update logs index (keep latest 30 entries)
    idx_file = log_dir / "index.json"
    existing = json.loads(idx_file.read_text(encoding="utf-8")) if idx_file.exists() else {"runs": []}
    existing["runs"].insert(0, run_log)
    existing["runs"] = existing["runs"][:30]
    idx_file.write_text(json.dumps(existing, ensure_ascii=False, indent=2), encoding="utf-8")

    # Quiet concise summary (token-friendly!)
    cached_n = sum(1 for s in scene_outputs if s["cacheStatus"] == "CACHED")
    rebuilt_n = len(scene_outputs) - cached_n
    print(
        f"[{ep_id}] Assets OK in {elapsed}s | Duration: {total_duration}s ({total_frames}f) | "
        f"Scenes: {rebuilt_n} rebuilt, {cached_n} cached"
    )
    for s in scene_outputs:
        print(f"  - {s['id']}: {s['cacheStatus']} ({s['duration']}s, {len(s['mouthCues'])} visemes)")


def main():
    if len(sys.argv) < 2:
        print("Usage: python3 scripts/build_assets.py episodes/<id>.json")
        sys.exit(1)
    ep_path = Path(sys.argv[1])
    if not ep_path.is_absolute():
        ep_path = ROOT / ep_path
    asyncio.run(build_episode(ep_path))


if __name__ == "__main__":
    main()
