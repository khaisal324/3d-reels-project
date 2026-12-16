export type SceneMood = 'studio' | 'morning' | 'day' | 'evening';
export type EyeExpression = 'open' | 'happy';
export type EpisodeStatus =
  | 'draft'
  | 'approved_for_assets'
  | 'assets_ready'
  | 'approved_for_render'
  | 'rendered';

export interface ScriptSegment {
  lang: 'id' | 'ja';
  text: string;
  rate?: string;
}

export interface FlashcardSpec {
  front: string;
  romaji: string;
  back: string;
  badge: string;
}

export interface EpisodeScene {
  id: string;
  title: string;
  mood: SceneMood;
  expression: EyeExpression;
  flashcard: FlashcardSpec;
  segments: ScriptSegment[];
  visualNote?: string;
}

export interface EpisodeScript {
  id: string;
  title: string;
  topic: string;
  status: EpisodeStatus;
  approval: {
    scriptApproved: boolean;
    previewApproved: boolean;
    approvedAt: string | null;
  };
  settings: {
    fps: number;
    width: number;
    height: number;
    voices: {
      id: string;
      ja: string;
    };
    bgm: {
      enabled: boolean;
      volume: number;
    };
  };
  scenes: EpisodeScene[];
}

export interface MouthCue {
  start: number;
  end: number;
  value: 'X' | 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H';
}

export interface SubtitleCue {
  lang: 'id' | 'ja';
  text: string;
  start: number;
  end: number;
}

export interface ProducedScene {
  id: string;
  title: string;
  mood: SceneMood;
  expression: EyeExpression;
  flashcard: FlashcardSpec;
  visualNote?: string;
  hash: string;
  cacheStatus: 'CACHED' | 'REBUILT';
  buildMs: number;
  startSec: number;
  endSec: number;
  duration: number;
  startFrame: number;
  endFrame: number;
  frames: number;
  audioUrl: string;
  mouthCues: MouthCue[];
  subtitles: SubtitleCue[];
  rms: number[];
}

export interface ProductionManifest {
  episodeId: string;
  title: string;
  topic: string;
  fps: number;
  width: number;
  height: number;
  totalDuration: number;
  totalFrames: number;
  audioUrl: string;
  videoUrl: string;
  generatedAt: string;
  scenes: ProducedScene[];
}

export interface RigMetadata {
  canvas: { width: number; height: number };
  mouth: { x: number; y: number; width: number; height: number; visemes: string[] };
  eyes: { x: number; y: number; width: number; height: number; modes: string[] };
  anchors: {
    headPivot: { x: number; y: number };
    flashcard: { centerX: number; centerY: number; width: number; height: number; rotationDeg: number };
    openPalm: { x: number; y: number };
  };
}

export interface PipelineRunLog {
  runId: string;
  stage: 'produce_assets' | 'render_reel';
  episodeId: string;
  status: 'success' | 'failed';
  timestamp: string;
  elapsedSec: number;
  totalDurationSec?: number;
  totalFrames?: number;
  videoSizeMB?: number;
  scenes: Array<{
    id: string;
    title: string;
    cacheStatus: string;
    duration?: number;
    visemeCount?: number;
    buildMs?: number;
    renderMs?: number;
  }>;
}
