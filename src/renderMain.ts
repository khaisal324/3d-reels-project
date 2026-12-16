import { ReelEngine } from './engine/ReelEngine';
import type { ProductionManifest } from './types';

declare global {
  interface Window {
    __INIT_ENGINE__?: (episodeId: string) => Promise<{ totalFrames: number; fps: number }>;
    __RENDER_FRAME_B64__?: (frame: number, quality?: number) => string;
  }
}

let engine: ReelEngine | null = null;
const canvas = document.getElementById('render-canvas') as HTMLCanvasElement;

window.__INIT_ENGINE__ = async (episodeId: string) => {
  const res = await fetch(`./data/episodes/${episodeId}/production.json`);
  if (!res.ok) throw new Error(`Failed to fetch production.json for ${episodeId}`);
  const manifest = (await res.json()) as ProductionManifest;
  engine = new ReelEngine(canvas, manifest, './');
  await engine.init();
  return { totalFrames: manifest.totalFrames, fps: manifest.fps };
};

window.__RENDER_FRAME_B64__ = (frame: number, quality = 0.93) => {
  if (!engine) throw new Error('Engine not initialized');
  engine.renderFrame(frame);
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  return dataUrl.slice(dataUrl.indexOf(',') + 1);
};
