import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { ReelEngine } from '../engine/ReelEngine';
import type { ProductionManifest } from '../types';

interface Props {
  manifest: ProductionManifest | null;
  onJumpToSceneEdit?: (sceneId: string) => void;
}

export const LivePreviewPlayer: React.FC<Props> = ({ manifest, onJumpToSceneEdit }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const engineRef = useRef<ReelEngine | null>(null);
  const rafRef = useRef<number | null>(null);

  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [currentFrame, setCurrentFrame] = useState(0);

  useEffect(() => {
    if (!manifest || !canvasRef.current) return;
    let cancelled = false;
    setReady(false);
    setError(null);
    setPlaying(false);
    setCurrentFrame(0);

    const eng = new ReelEngine(canvasRef.current, manifest, './');
    engineRef.current = eng;

    eng
      .init()
      .then(() => {
        if (cancelled) return;
        const posterFrame = Math.min(18, Math.max(0, manifest.totalFrames - 1));
        eng.renderFrame(posterFrame);
        setReady(true);
      })
      .catch((err) => {
        if (!cancelled) setError(String(err));
      });

    return () => {
      cancelled = true;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      eng.dispose();
      engineRef.current = null;
    };
  }, [manifest]);

  useEffect(() => {
    if (!playing || !manifest || !ready) return;

    const tick = () => {
      const audio = audioRef.current;
      const eng = engineRef.current;
      if (!audio || !eng) return;

      const t = audio.currentTime;
      const f = Math.min(manifest.totalFrames - 1, Math.floor(t * manifest.fps));
      eng.renderFrame(f);
      setCurrentFrame(f);

      if (audio.ended || f >= manifest.totalFrames - 1) {
        setPlaying(false);
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [playing, manifest, ready]);

  const seekToFrame = (frame: number) => {
    if (!manifest || !engineRef.current) return;
    const clamped = Math.max(0, Math.min(manifest.totalFrames - 1, frame));
    setCurrentFrame(clamped);
    engineRef.current.renderFrame(clamped);
    if (audioRef.current) {
      audioRef.current.currentTime = clamped / manifest.fps;
    }
  };

  const togglePlay = async () => {
    if (!manifest || !audioRef.current || !ready) return;
    if (playing) {
      audioRef.current.pause();
      setPlaying(false);
    } else {
      if (currentFrame >= manifest.totalFrames - 2) {
        seekToFrame(0);
      }
      try {
        await audioRef.current.play();
        setPlaying(true);
      } catch (e) {
        setError(`Audio tidak bisa diputar otomatis: ${String(e)}`);
      }
    }
  };

  if (!manifest) {
    return (
      <div className="empty-box">
        <p>Belum ada aset audio &amp; lip-sync untuk episode ini.</p>
        <p className="muted">
          Review naskah di tab <strong>Naskah &amp; Storyboard</strong> lalu klik{' '}
          <strong>Approve Naskah → Produksi Aset</strong> untuk menghasilkan preview interaktif.
        </p>
      </div>
    );
  }

  const activeScene =
    manifest.scenes.find((s) => currentFrame >= s.startFrame && currentFrame < s.endFrame) ||
    manifest.scenes[manifest.scenes.length - 1];
  const curSec = (currentFrame / manifest.fps).toFixed(1);

  return (
    <div className="preview-layout">
      <div className="phone-stage">
        <div className="phone-viewport">
          <canvas ref={canvasRef} className="reel-canvas" />
          {!ready && !error && <div className="stage-overlay">Memuat Three.js &amp; Rig Maskot...</div>}
          {error && <div className="stage-overlay error">{error}</div>}
        </div>
        <audio
          ref={audioRef}
          src={`./${manifest.audioUrl}`}
          muted={muted}
          preload="auto"
          onEnded={() => setPlaying(false)}
        />
      </div>

      <div className="preview-controls-panel">
        <div className="panel-head">
          <h3>Live 3D Preview (Three.js + Lip-Sync)</h3>
          <span className="mono-chip">
            {curSec}s / {manifest.totalDuration.toFixed(1)}s · {manifest.fps} fps
          </span>
        </div>

        <div className="transport-row">
          <button type="button" className="btn btn-primary" onClick={togglePlay} disabled={!ready}>
            {playing ? <Pause size={16} /> : <Play size={16} />}
            <span>{playing ? 'Jeda' : 'Putar Preview'}</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              if (audioRef.current) audioRef.current.pause();
              setPlaying(false);
              seekToFrame(0);
            }}
            disabled={!ready}
          >
            <RotateCcw size={15} />
            <span>Ulang</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setMuted((m) => !m)}
            aria-label="Toggle mute"
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
        </div>

        <div className="scrubber-wrap">
          <input
            type="range"
            min={0}
            max={Math.max(0, manifest.totalFrames - 1)}
            value={currentFrame}
            onChange={(e) => seekToFrame(Number(e.target.value))}
            disabled={!ready}
          />
        </div>

        <div className="scene-jump-list">
          <div className="section-label">Loncat Per Scene (Cek Alur &amp; Lip-Sync)</div>
          {manifest.scenes.map((sc, idx) => {
            const isAct = activeScene?.id === sc.id;
            return (
              <div key={sc.id} className={`scene-jump-row ${isAct ? 'active' : ''}`}>
                <button
                  type="button"
                  className="scene-jump-btn"
                  onClick={() => seekToFrame(sc.startFrame)}
                >
                  <span className="scene-num">{idx + 1}</span>
                  <span className="scene-meta">
                    <strong>{sc.title}</strong>
                    <small>
                      {sc.flashcard.front} · {sc.duration.toFixed(1)}s · {sc.mood}
                    </small>
                  </span>
                </button>
                {onJumpToSceneEdit && (
                  <button
                    type="button"
                    className="btn-link"
                    onClick={() => onJumpToSceneEdit(sc.id)}
                  >
                    Revisi
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
