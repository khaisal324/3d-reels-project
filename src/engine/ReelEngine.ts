import * as THREE from 'three';
import type {
  FlashcardSpec,
  ProducedScene,
  ProductionManifest,
  RigMetadata,
  SceneMood,
  SubtitleCue,
} from '../types';

interface MoodTheme {
  skyTop: string;
  skyBottom: string;
  accent: string;
  accentDark: string;
  podiumColor: number;
  particleColor: number;
  lightColor: number;
  lightIntensity: number;
  isDark: boolean;
}

const MOOD_THEMES: Record<SceneMood, MoodTheme> = {
  studio: {
    skyTop: '#fdf9f1',
    skyBottom: '#efe1c9',
    accent: '#e05a47',
    accentDark: '#263659',
    podiumColor: 0xe6d3b3,
    particleColor: 0xf497a9,
    lightColor: 0xfff4e2,
    lightIntensity: 1.5,
    isDark: false,
  },
  morning: {
    skyTop: '#fff5d9',
    skyBottom: '#ffc884',
    accent: '#d96b27',
    accentDark: '#352748',
    podiumColor: 0xf2c58a,
    particleColor: 0xffe07d,
    lightColor: 0xffdfaa,
    lightIntensity: 1.7,
    isDark: false,
  },
  day: {
    skyTop: '#d7f0ff',
    skyBottom: '#8cc9f7',
    accent: '#1e6bb8',
    accentDark: '#1b3556',
    podiumColor: 0xbfe2fc,
    particleColor: 0xffffff,
    lightColor: 0xf0f8ff,
    lightIntensity: 1.65,
    isDark: false,
  },
  evening: {
    skyTop: '#1c2848',
    skyBottom: '#354878',
    accent: '#f0b849',
    accentDark: '#131c33',
    podiumColor: 0x2c3c66,
    particleColor: 0xffdf7a,
    lightColor: 0xdce7ff,
    lightIntensity: 1.4,
    isDark: true,
  },
};

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(new Error(`Failed to load image: ${url} (${String(e)})`));
    img.src = url;
  });
}

function easeOutBack(x: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function easeInOutCubic(x: number): number {
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function createFlashcardTexture(card: FlashcardSpec, theme: MoodTheme, side: 'front' | 'back'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 580;
  const ctx = c.getContext('2d')!;

  if (side === 'front') {
    // Warm cream Japanese stationery card
    ctx.fillStyle = '#fffdf8';
    ctx.fillRect(0, 0, c.width, c.height);

    // Subtle inset paper border
    ctx.strokeStyle = 'rgba(38, 54, 89, 0.14)';
    ctx.lineWidth = 8;
    drawRoundedRect(ctx, 22, 22, c.width - 44, c.height - 44, 30);
    ctx.stroke();

    // Top accent pill badge
    const badgeText = card.badge || 'BELAJAR JEPANG';
    ctx.font = '800 38px "Plus Jakarta Sans", "Noto Sans JP", sans-serif';
    const bw = Math.min(c.width - 140, ctx.measureText(badgeText).width + 72);
    ctx.fillStyle = theme.accent;
    drawRoundedRect(ctx, (c.width - bw) / 2, 54, bw, 72, 36);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeText, c.width / 2, 91);

    // Hero Japanese Hiragana/Kanji
    const jp = card.front || '';
    const jpSize = jp.length <= 4 ? 148 : jp.length <= 6 ? 124 : 98;
    ctx.font = `900 ${jpSize}px "M PLUS Rounded 1c", "Noto Sans CJK JP", "Noto Sans JP", sans-serif`;
    ctx.fillStyle = '#1f2b47';
    ctx.fillText(jp, c.width / 2, 286);

    // Romaji pill underneath
    ctx.font = '700 54px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = theme.accent;
    ctx.fillText(card.romaji || '', c.width / 2, 434);

    // Subtle bottom Japanese study stripe
    ctx.fillStyle = 'rgba(217, 155, 56, 0.25)';
    ctx.fillRect(260, 492, c.width - 520, 10);
  } else {
    // Back side: deep indigo stationery card showing Indonesian meaning!
    ctx.fillStyle = theme.accentDark;
    ctx.fillRect(0, 0, c.width, c.height);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 8;
    drawRoundedRect(ctx, 22, 22, c.width - 44, c.height - 44, 30);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Top small reminder of the Japanese word
    ctx.font = '800 54px "M PLUS Rounded 1c", "Noto Sans CJK JP", "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#f4c76b';
    ctx.fillText(`${card.front}  ·  ${card.romaji}`, c.width / 2, 124);

    // Divider
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.fillRect(220, 184, c.width - 440, 4);

    // Label "ARTINYA"
    ctx.font = '700 34px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.fillText('ARTINYA', c.width / 2, 248);

    // Big bold Indonesian meaning
    const meaning = card.back || '';
    const mSize = meaning.length <= 15 ? 92 : meaning.length <= 22 ? 74 : 60;
    ctx.font = `800 ${mSize}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(meaning, c.width / 2, 368);

    // Accent bar
    ctx.fillStyle = theme.accent;
    drawRoundedRect(ctx, c.width / 2 - 120, 466, 240, 14, 7);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export class ReelEngine {
  readonly width: number;
  readonly height: number;
  private manifest: ProductionManifest;
  private basePath: string;
  private outputCanvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;

  // Three.js objects
  private glCanvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene3d: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private dirLight: THREE.DirectionalLight;
  private ambLight: THREE.AmbientLight;
  private podiumMesh!: THREE.Mesh;
  private cardGroup!: THREE.Group;
  private cardMesh!: THREE.Mesh;
  private cardSideMat!: THREE.MeshStandardMaterial;
  private particles: Array<{ mesh: THREE.Mesh; baseX: number; baseY: number; baseZ: number; speed: number; phase: number }> = [];
  private orbMesh!: THREE.Mesh;
  private cardTexCache = new Map<string, { front: THREE.CanvasTexture; back: THREE.CanvasTexture }>();
  private activeCardKey = '';

  // 2.5D Mascot rig assets
  private rigMeta!: RigMetadata;
  private mascotBase!: HTMLImageElement;
  private mouths: Record<string, HTMLImageElement> = {};
  private eyes: Record<string, HTMLImageElement> = {};
  private ready = false;

  constructor(canvas: HTMLCanvasElement, manifest: ProductionManifest, basePath = './') {
    this.outputCanvas = canvas;
    this.width = manifest.width || 1080;
    this.height = manifest.height || 1920;
    this.outputCanvas.width = this.width;
    this.outputCanvas.height = this.height;
    this.ctx = this.outputCanvas.getContext('2d')!;
    this.manifest = manifest;
    this.basePath = basePath.endsWith('/') ? basePath : `${basePath}/`;

    // Offscreen Three.js WebGL canvas at 0.75x (810x1440) for fast CPU & mobile rendering while keeping crisp 3D card text
    const glW = Math.round(this.width * 0.75);
    const glH = Math.round(this.height * 0.75);
    this.glCanvas = document.createElement('canvas');
    this.glCanvas.width = glW;
    this.glCanvas.height = glH;

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.glCanvas,
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(glW, glH, false);
    this.renderer.setPixelRatio(1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene3d = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, this.width / this.height, 0.1, 100);
    this.camera.position.set(0, 0.4, 8.6);

    this.ambLight = new THREE.AmbientLight(0xffffff, 1.05);
    this.scene3d.add(this.ambLight);

    this.dirLight = new THREE.DirectionalLight(0xfff4e2, 1.5);
    this.dirLight.position.set(3.5, 5.5, 6.0);
    this.scene3d.add(this.dirLight);

    const rimLight = new THREE.DirectionalLight(0xaad0ff, 0.45);
    rimLight.position.set(-4, 2, -3);
    this.scene3d.add(rimLight);

    this.buildStage3D();
  }

  private buildStage3D() {
    // 1. Low-poly hexagonal floor podium below mascot sneakers (cleanly above subtitle box)
    const podGeo = new THREE.CylinderGeometry(1.38, 1.56, 0.22, 12);
    const podMat = new THREE.MeshStandardMaterial({
      color: 0xe6d3b3,
      flatShading: true,
      roughness: 0.72,
      metalness: 0.05,
    });
    this.podiumMesh = new THREE.Mesh(podGeo, podMat);
    this.podiumMesh.position.set(0.05, -1.56, -0.4);
    this.scene3d.add(this.podiumMesh);

    // 2. Decorative low-poly sun/moon orb in upper-right sky
    const orbGeo = new THREE.IcosahedronGeometry(0.32, 1);
    const orbMat = new THREE.MeshStandardMaterial({
      color: 0xffd56b,
      emissive: 0xffb84d,
      emissiveIntensity: 0.45,
      flatShading: true,
      roughness: 0.35,
    });
    this.orbMesh = new THREE.Mesh(orbGeo, orbMat);
    this.orbMesh.position.set(1.42, 2.38, -2.2);
    this.scene3d.add(this.orbMesh);

    // 3. Floating 3D low-poly atmospheric particles (sakura / stars / motes)
    const petalGeo = new THREE.OctahedronGeometry(0.08, 0);
    for (let i = 0; i < 20; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xf497a9,
        flatShading: true,
        roughness: 0.5,
      });
      const mesh = new THREE.Mesh(petalGeo, mat);
      const seed = (i + 1) * 137.508;
      const bx = Math.sin(seed) * 2.45;
      const by = ((i / 20) * 6.0) - 2.4;
      const bz = -2.4 + (Math.cos(seed * 1.7) * 0.85);
      mesh.scale.set(1.3, 0.55, 0.9);
      mesh.position.set(bx, by, bz);
      this.scene3d.add(mesh);
      this.particles.push({
        mesh,
        baseX: bx,
        baseY: by,
        baseZ: bz,
        speed: 0.45 + (i % 5) * 0.14,
        phase: seed,
      });
    }

    // 4. Hero 3D Rotating Flashcard Slab (clean breathing room below badge & above mascot head)
    this.cardGroup = new THREE.Group();
    this.cardGroup.position.set(0, 1.56, 0.2);

    const cardGeo = new THREE.BoxGeometry(2.18, 1.18, 0.1);
    this.cardSideMat = new THREE.MeshStandardMaterial({
      color: 0xd99b38,
      roughness: 0.32,
      metalness: 0.25,
    });
    const blankMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    // BoxGeometry material order: +x, -x, +y, -y, +z (front), -z (back)
    this.cardMesh = new THREE.Mesh(cardGeo, [
      this.cardSideMat,
      this.cardSideMat,
      this.cardSideMat,
      this.cardSideMat,
      blankMat,
      blankMat,
    ]);
    this.cardGroup.add(this.cardMesh);
    this.scene3d.add(this.cardGroup);
  }

  async init(): Promise<void> {
    if (this.ready) return;
    if (typeof document !== 'undefined' && document.fonts) {
      try {
        await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]);
      } catch {
        // ignore font loading timeout
      }
    }

    const metaRes = await fetch(`${this.basePath}rig/rig_metadata.json`);
    this.rigMeta = (await metaRes.json()) as RigMetadata;

    const visemes = ['X', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    const eyeModes = ['half', 'closed', 'happy'];

    const [baseImg, ...rest] = await Promise.all([
      loadImage(`${this.basePath}rig/mascot_base.png`),
      ...visemes.map((v) => loadImage(`${this.basePath}rig/mouth_${v}.png`)),
      ...eyeModes.map((e) => loadImage(`${this.basePath}rig/eyes_${e}.png`)),
    ]);
    this.mascotBase = baseImg;
    visemes.forEach((v, i) => {
      this.mouths[v] = rest[i];
    });
    eyeModes.forEach((e, i) => {
      this.eyes[e] = rest[visemes.length + i];
    });

    for (const sc of this.manifest.scenes) {
      const theme = MOOD_THEMES[sc.mood] || MOOD_THEMES.studio;
      const key = `${sc.id}:${sc.flashcard.front}:${sc.flashcard.back}:${sc.mood}`;
      this.cardTexCache.set(key, {
        front: createFlashcardTexture(sc.flashcard, theme, 'front'),
        back: createFlashcardTexture(sc.flashcard, theme, 'back'),
      });
    }

    this.ready = true;
  }

  public updateManifest(manifest: ProductionManifest) {
    this.manifest = manifest;
    for (const sc of manifest.scenes) {
      const theme = MOOD_THEMES[sc.mood] || MOOD_THEMES.studio;
      const key = `${sc.id}:${sc.flashcard.front}:${sc.flashcard.back}:${sc.mood}`;
      if (!this.cardTexCache.has(key)) {
        this.cardTexCache.set(key, {
          front: createFlashcardTexture(sc.flashcard, theme, 'front'),
          back: createFlashcardTexture(sc.flashcard, theme, 'back'),
        });
      }
    }
  }

  private getSceneAtFrame(frame: number): { scene: ProducedScene; sceneIdx: number; localFrame: number; localSec: number } {
    const scenes = this.manifest.scenes;
    for (let i = 0; i < scenes.length; i++) {
      const sc = scenes[i];
      if (frame < sc.endFrame || i === scenes.length - 1) {
        const localFrame = Math.max(0, frame - sc.startFrame);
        return {
          scene: sc,
          sceneIdx: i,
          localFrame,
          localSec: localFrame / this.manifest.fps,
        };
      }
    }
    const last = scenes[scenes.length - 1];
    return { scene: last, sceneIdx: scenes.length - 1, localFrame: 0, localSec: 0 };
  }

  private getViseme(scene: ProducedScene, localSec: number): string {
    for (const cue of scene.mouthCues) {
      if (localSec >= cue.start && localSec < cue.end) {
        return cue.value;
      }
    }
    return 'X';
  }

  private getEyeMode(scene: ProducedScene, globalFrame: number, rms: number): 'open' | 'half' | 'closed' | 'happy' {
    if (scene.expression === 'happy') {
      const localSec = (globalFrame - scene.startFrame) / this.manifest.fps;
      if (localSec < 0.75 || (rms > 0.58 && localSec > 1.2)) {
        return 'happy';
      }
    }
    const cycle = (globalFrame + 36) % 102;
    if (cycle === 0 || cycle === 4) return 'half';
    if (cycle >= 1 && cycle <= 3) return 'closed';
    return 'open';
  }

  private applyCardTextures(scene: ProducedScene, theme: MoodTheme) {
    const key = `${scene.id}:${scene.flashcard.front}:${scene.flashcard.back}:${scene.mood}`;
    if (this.activeCardKey === key) return;
    let pair = this.cardTexCache.get(key);
    if (!pair) {
      pair = {
        front: createFlashcardTexture(scene.flashcard, theme, 'front'),
        back: createFlashcardTexture(scene.flashcard, theme, 'back'),
      };
      this.cardTexCache.set(key, pair);
    }
    // Use MeshBasicMaterial on front/back faces so stationery cream stays crisp & bright
    const mats = this.cardMesh.material as THREE.Material[];
    mats[4] = new THREE.MeshBasicMaterial({ map: pair.front });
    mats[5] = new THREE.MeshBasicMaterial({ map: pair.back });
    this.activeCardKey = key;
  }

  public renderFrame(globalFrame: number) {
    if (!this.ready) return;
    const { scene, sceneIdx, localFrame, localSec } = this.getSceneAtFrame(globalFrame);
    const fps = this.manifest.fps;
    const globalSec = globalFrame / fps;
    const progress = Math.min(1, localSec / Math.max(0.1, scene.duration));
    const theme = MOOD_THEMES[scene.mood] || MOOD_THEMES.studio;
    const rms = scene.rms[Math.min(scene.rms.length - 1, localFrame)] ?? 0;

    // 1. Update Three.js 3D Stage & Render WebGL
    this.dirLight.color.setHex(theme.lightColor);
    this.dirLight.intensity = theme.lightIntensity;
    (this.podiumMesh.material as THREE.MeshStandardMaterial).color.setHex(theme.podiumColor);
    this.podiumMesh.rotation.y = globalSec * 0.25;

    // Orb visibility & mood color (sun for morning, moon for evening)
    const orbMat = this.orbMesh.material as THREE.MeshStandardMaterial;
    if (scene.mood === 'morning') {
      this.orbMesh.visible = true;
      orbMat.color.setHex(0xffc857);
      orbMat.emissive.setHex(0xff9f1c);
      this.orbMesh.position.set(1.48, 2.38 + Math.sin(globalSec * 1.4) * 0.06, -2.2);
    } else if (scene.mood === 'evening') {
      this.orbMesh.visible = true;
      orbMat.color.setHex(0xfff1b8);
      orbMat.emissive.setHex(0xe8c96b);
      this.orbMesh.position.set(1.48, 2.38 + Math.sin(globalSec * 1.1) * 0.05, -2.2);
    } else {
      this.orbMesh.visible = false;
    }
    this.orbMesh.rotation.y = globalSec * 0.4;
    this.orbMesh.rotation.x = globalSec * 0.25;

    // Animate 3D atmospheric particles
    for (const p of this.particles) {
      const mat = p.mesh.material as THREE.MeshStandardMaterial;
      mat.color.setHex(theme.particleColor);
      if (scene.mood === 'evening') {
        p.mesh.position.set(p.baseX, p.baseY + Math.sin(globalSec * 0.8 + p.phase) * 0.06, p.baseZ);
        const tw = 0.55 + 0.45 * Math.sin(globalSec * 3.2 + p.phase);
        p.mesh.scale.setScalar(0.85 * tw);
      } else {
        const fall = ((p.baseY - globalSec * p.speed * 0.55 + 3.2) % 6.4) - 3.2;
        const driftX = p.baseX + Math.sin(globalSec * 1.2 + p.phase) * 0.22;
        p.mesh.position.set(driftX, fall, p.baseZ);
        p.mesh.scale.set(1.3, 0.52, 0.9);
      }
      p.mesh.rotation.x = globalSec * p.speed + p.phase;
      p.mesh.rotation.y = globalSec * p.speed * 0.8;
    }

    // 3D Hero Flashcard animation
    this.applyCardTextures(scene, theme);
    const enterT = Math.min(1, localSec / 0.42);
    const enterScale = easeOutBack(enterT);
    const isLessonCard = sceneIdx >= 1 && sceneIdx <= this.manifest.scenes.length - 2;
    let flipAngle = 0;
    if (isLessonCard && progress > 0.52) {
      const flipT = Math.min(1, (progress - 0.52) / 0.16);
      flipAngle = easeInOutCubic(flipT) * Math.PI;
    }
    this.cardGroup.scale.setScalar(Math.max(0.01, enterScale));
    this.cardGroup.position.y = 1.56 + Math.sin(globalSec * 2.1) * 0.045;
    this.cardGroup.rotation.y = flipAngle + Math.sin(globalSec * 1.5) * 0.08;
    this.cardGroup.rotation.x = 0.05 + Math.cos(globalSec * 1.8) * 0.025;
    this.cardGroup.rotation.z = Math.sin(globalSec * 1.1) * 0.015;

    // Gentle living camera parallax
    this.camera.position.x = Math.sin(globalSec * 0.65) * 0.12;
    this.camera.position.y = 0.36 + Math.cos(globalSec * 0.5) * 0.05;
    this.camera.lookAt(0, 0.22, 0);

    this.renderer.render(this.scene3d, this.camera);

    // 2. Composite onto 1080x1920 Output Canvas
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);

    // 2a. Background Sky Gradient
    const grad = ctx.createLinearGradient(0, 0, 0, this.height);
    grad.addColorStop(0, theme.skyTop);
    grad.addColorStop(1, theme.skyBottom);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.width, this.height);

    // Soft studio radial vignette / glow behind mascot
    const glow = ctx.createRadialGradient(540, 1020, 60, 540, 1020, 620);
    glow.addColorStop(0, theme.isDark ? 'rgba(130, 165, 255, 0.22)' : 'rgba(255, 255, 255, 0.55)');
    glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, this.width, this.height);

    // 2b. Draw 3D Stage (podium, particles, sun/moon, 3D spinning flashcard)
    ctx.drawImage(this.glCanvas, 0, 0, this.width, this.height);

    // 2c. Soft ground contact shadow beneath mascot sneakers on podium
    ctx.save();
    ctx.fillStyle = theme.isDark ? 'rgba(8, 12, 24, 0.42)' : 'rgba(65, 48, 30, 0.16)';
    ctx.beginPath();
    ctx.ellipse(548, 1460, 165, 24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 2d. Draw 2.5D Mascot Rig with Breathing, Voice Bounce, Auto-Blink, Lip-Sync & Held Card Text
    this.drawMascot(ctx, scene, globalFrame, globalSec, localSec, rms);

    // 2e. Draw Reels HUD (Top progress bars, badge, Outro summary, Karaoke Subtitles)
    this.drawHud(ctx, scene, sceneIdx, localSec, progress, theme);
  }

  private drawMascot(
    ctx: CanvasRenderingContext2D,
    scene: ProducedScene,
    globalFrame: number,
    globalSec: number,
    localSec: number,
    rms: number
  ) {
    const cw = this.rigMeta.canvas.width; // 576
    const ch = this.rigMeta.canvas.height; // 1024
    const targetH = 920;
    const scale = targetH / ch;
    const drawW = cw * scale;
    const drawH = ch * scale;

    // Grounded cleanly on top of the 3D podium, well above subtitle pill!
    const footAnchorX = 548;
    const footAnchorY = 1476;

    // Organic idle breathing + voice-driven liveliness
    const breathe = Math.sin(globalSec * 2.3);
    const scaleY = 1.0 + breathe * 0.0075 + rms * 0.012;
    const scaleX = 1.0 - breathe * 0.0035 - rms * 0.004;
    const bobY = -rms * 11.0;
    const swayRot = Math.sin(globalSec * 1.4) * 0.008 + Math.sin(globalSec * 6.0) * rms * 0.015;

    ctx.save();
    ctx.translate(footAnchorX, footAnchorY + bobY);
    ctx.rotate(swayRot);
    ctx.scale(scaleX, scaleY);
    ctx.translate(-drawW / 2, -drawH * 0.945);

    // 1. Base mouth-free mascot body
    ctx.drawImage(this.mascotBase, 0, 0, drawW, drawH);

    // 2. Dynamic Japanese text directly on her held cream flashcard (left hand!)
    const fc = this.rigMeta.anchors.flashcard;
    const cardText = scene.flashcard.front || '';
    if (cardText) {
      ctx.save();
      ctx.translate(fc.centerX * scale, fc.centerY * scale);
      ctx.rotate((fc.rotationDeg * Math.PI) / 180);
      ctx.fillStyle = '#253559';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const fontSize = cardText.length <= 4 ? 26 : cardText.length <= 5 ? 21 : 18;
      ctx.font = `900 ${fontSize}px "M PLUS Rounded 1c", "Noto Sans CJK JP", "Noto Sans JP", sans-serif`;
      ctx.fillText(cardText, -4, 0, fc.width * scale * 0.92);
      ctx.restore();
    }

    // 3. Eye expression / blink overlay
    const eyeMode = this.getEyeMode(scene, globalFrame, rms);
    if (eyeMode !== 'open' && this.eyes[eyeMode]) {
      const e = this.rigMeta.eyes;
      ctx.drawImage(
        this.eyes[eyeMode],
        e.x * scale,
        e.y * scale,
        e.width * scale,
        e.height * scale
      );
    }

    // 4. Rhubarb Lip-Sync mouth viseme
    const viseme = this.getViseme(scene, localSec);
    const mImg = this.mouths[viseme] || this.mouths.X;
    if (mImg) {
      const m = this.rigMeta.mouth;
      ctx.drawImage(mImg, m.x * scale, m.y * scale, m.width * scale, m.height * scale);
    }

    ctx.restore();
  }

  private drawHud(
    ctx: CanvasRenderingContext2D,
    scene: ProducedScene,
    sceneIdx: number,
    localSec: number,
    progress: number,
    theme: MoodTheme
  ) {
    const scenes = this.manifest.scenes;

    // 1. Top Reels Story Progress Bars (safe margin y = 78)
    const barMarginX = 56;
    const gap = 12;
    const totalW = this.width - barMarginX * 2;
    const barW = (totalW - gap * (scenes.length - 1)) / scenes.length;
    for (let i = 0; i < scenes.length; i++) {
      const bx = barMarginX + i * (barW + gap);
      const fill = i < sceneIdx ? 1 : i === sceneIdx ? progress : 0;
      ctx.fillStyle = theme.isDark ? 'rgba(255,255,255,0.22)' : 'rgba(28,36,52,0.14)';
      drawRoundedRect(ctx, bx, 78, barW, 10, 5);
      ctx.fill();
      if (fill > 0) {
        ctx.fillStyle = theme.accent;
        drawRoundedRect(ctx, bx, 78, Math.max(10, barW * fill), 10, 5);
        ctx.fill();
      }
    }

    // 2. Top Episode Label Pill (y = 112)
    ctx.save();
    const label = `${this.manifest.title.toUpperCase()}`;
    ctx.font = '800 28px "Plus Jakarta Sans", sans-serif';
    const lw = Math.min(this.width - 140, ctx.measureText(label).width + 58);
    ctx.fillStyle = theme.isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 255, 255, 0.78)';
    drawRoundedRect(ctx, (this.width - lw) / 2, 112, lw, 56, 28);
    ctx.fill();
    ctx.fillStyle = theme.isDark ? '#f8f4ea' : '#1f2b47';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, this.width / 2, 141);
    ctx.restore();

    // 3. Outro 3-Card Summary Strip (only on last scene if >= 4 scenes)
    if (sceneIdx === scenes.length - 1 && scenes.length >= 4) {
      const lessons = scenes.slice(1, Math.min(4, scenes.length - 1));
      const pillW = 296;
      const pillH = 112;
      const startX = (this.width - (lessons.length * pillW + (lessons.length - 1) * 18)) / 2;
      const py = 1365;
      lessons.forEach((ls, idx) => {
        const px = startX + idx * (pillW + 18);
        ctx.save();
        ctx.fillStyle = 'rgba(255, 253, 248, 0.94)';
        ctx.shadowColor = 'rgba(24, 34, 56, 0.14)';
        ctx.shadowBlur = 18;
        ctx.shadowOffsetY = 6;
        drawRoundedRect(ctx, px, py, pillW, pillH, 22);
        ctx.fill();
        ctx.shadowColor = 'transparent';

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '900 38px "M PLUS Rounded 1c", "Noto Sans CJK JP", sans-serif';
        ctx.fillStyle = '#1f2b47';
        ctx.fillText(ls.flashcard.front, px + pillW / 2, py + 42);

        ctx.font = '700 24px "Plus Jakarta Sans", sans-serif';
        ctx.fillStyle = '#e05a47';
        ctx.fillText(ls.flashcard.back, px + pillW / 2, py + 84);
        ctx.restore();
      });
    }

    // 4. Dynamic Karaoke Subtitle Card (Lower-Center Safe Zone: y = 1525..1685)
    this.drawKaraokeSubtitles(ctx, scene.subtitles, localSec);
  }

  private drawKaraokeSubtitles(ctx: CanvasRenderingContext2D, cues: SubtitleCue[], localSec: number) {
    if (!cues.length) return;

    // Group cues into chunks of up to 5 words (or split whenever language changes to Japanese)
    const chunks: SubtitleCue[][] = [];
    let current: SubtitleCue[] = [];
    for (const cue of cues) {
      const langChanged = current.length > 0 && current[current.length - 1].lang !== cue.lang;
      if (current.length >= 5 || langChanged) {
        chunks.push(current);
        current = [];
      }
      current.push(cue);
    }
    if (current.length) chunks.push(current);

    // Find active chunk for current localSec
    let activeChunk = chunks[0];
    for (const ch of chunks) {
      const cStart = ch[0].start - 0.08;
      const cEnd = ch[ch.length - 1].end + 0.25;
      if (localSec >= cStart && localSec <= cEnd) {
        activeChunk = ch;
        break;
      }
      if (localSec > cEnd) {
        activeChunk = ch;
      }
    }

    const isJa = activeChunk[0].lang === 'ja';
    ctx.save();
    const fontSize = isJa ? 62 : 44;
    ctx.font = isJa
      ? `900 ${fontSize}px "M PLUS Rounded 1c", "Noto Sans CJK JP", sans-serif`
      : `800 ${fontSize}px "Plus Jakarta Sans", sans-serif`;

    // Measure total line width
    const spacer = isJa ? '' : ' ';
    const widths = activeChunk.map((w) => ctx.measureText(w.text).width);
    const spaceW = ctx.measureText(spacer).width;
    const totalLineW = widths.reduce((a, b) => a + b, 0) + spaceW * Math.max(0, activeChunk.length - 1);

    const boxW = Math.min(this.width - 96, Math.max(360, totalLineW + 96));
    const boxH = isJa ? 132 : 112;
    const boxX = (this.width - boxW) / 2;
    const boxY = 1542;

    // Clean warm dark ink pill with crisp elevation
    ctx.fillStyle = 'rgba(24, 34, 56, 0.90)';
    ctx.shadowColor = 'rgba(15, 22, 38, 0.28)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 30);
    ctx.fill();
    ctx.shadowColor = 'transparent';

    // Draw words with active karaoke highlight
    let cursorX = this.width / 2 - Math.min(totalLineW, boxW - 64) / 2;
    const scaleDown = totalLineW > boxW - 64 ? (boxW - 64) / totalLineW : 1;
    const textY = boxY + boxH / 2 + 2;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    activeChunk.forEach((word, idx) => {
      const isSpoken = localSec >= word.start - 0.04 && localSec <= word.end + 0.12;
      const wScaled = widths[idx] * scaleDown;
      ctx.save();
      if (scaleDown < 1) {
        ctx.translate(cursorX, textY);
        ctx.scale(scaleDown, scaleDown);
        ctx.fillStyle = isSpoken ? (isJa ? '#ffd166' : '#ff8c73') : '#fffdf8';
        ctx.fillText(word.text, 0, isSpoken ? -3 : 0);
      } else {
        ctx.fillStyle = isSpoken ? (isJa ? '#ffd166' : '#ff8c73') : '#fffdf8';
        ctx.fillText(word.text, cursorX, textY + (isSpoken ? -3 : 0));
      }
      ctx.restore();
      cursorX += wScaled + spaceW * scaleDown;
    });

    ctx.restore();
  }

  public dispose() {
    this.cardTexCache.forEach(({ front, back }) => {
      front.dispose();
      back.dispose();
    });
    this.cardTexCache.clear();
    this.renderer.dispose();
  }
}
