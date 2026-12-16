#!/usr/bin/env node
/**
 * Per-Scene Cached Headless Three.js + 2.5D Mascot Video Renderer.
 * - Serves dist/ locally on an ephemeral loopback port
 * - Opens render.html in headless Chrome with SwiftShader WebGL
 * - Renders ONLY scenes whose render-hash is missing from .cache/render/<epId>/
 * - Concatenates cached + newly rendered scene MP4s with final mixed audio via FFmpeg
 * - Writes structured quiet log to public/data/logs/ for GitHub Pages Studio
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const PUBLIC_DATA = path.join(ROOT, 'public', 'data');
const CACHE_RENDER = path.join(ROOT, '.cache', 'render');
const ENGINE_VERSION = 'v2';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.svg': 'image/svg+xml',
};

function findChrome() {
  const candidates = [
    process.env.CHROME_BIN,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('No Chrome/Chromium binary found. Install google-chrome or set CHROME_BIN.');
}

function startStaticServer(rootDirs) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      for (const base of rootDirs) {
        const full = path.join(base, rel);
        if (full.startsWith(base) && fs.existsSync(full) && fs.statSync(full).isFile()) {
          const ext = path.extname(full).toLowerCase();
          res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
          fs.createReadStream(full).pipe(res);
          return;
        }
      }
      res.writeHead(404);
      res.end('Not found');
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

function sha256(obj) {
  return crypto.createHash('sha256').update(JSON.stringify(obj)).digest('hex').slice(0, 16);
}

async function renderSceneToMp4(page, scene, fps, outPath) {
  return new Promise(async (resolve, reject) => {
    const ff = spawn('ffmpeg', [
      '-y',
      '-loglevel', 'error',
      '-f', 'image2pipe',
      '-vcodec', 'mjpeg',
      '-r', String(fps),
      '-i', '-',
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-preset', 'veryfast',
      '-crf', '20',
      '-r', String(fps),
      outPath,
    ]);

    let stderr = '';
    ff.stderr.on('data', (d) => { stderr += d.toString(); });
    ff.on('error', reject);
    ff.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`FFmpeg scene encode failed (${code}): ${stderr}`));
    });

    try {
      for (let f = scene.startFrame; f < scene.endFrame; f++) {
        const b64 = await page.evaluate((idx) => window.__RENDER_FRAME_B64__(idx, 0.93), f);
        const buf = Buffer.from(b64, 'base64');
        if (!ff.stdin.write(buf)) {
          await new Promise((r) => ff.stdin.once('drain', r));
        }
      }
      ff.stdin.end();
    } catch (err) {
      ff.kill('SIGKILL');
      reject(err);
    }
  });
}

async function main() {
  const t0 = Date.now();
  const epId = process.argv[2];
  if (!epId) {
    console.error('Usage: node scripts/render_reel.mjs <episodeId>');
    process.exit(1);
  }

  const epOutDir = path.join(PUBLIC_DATA, 'episodes', epId);
  const prodPath = path.join(epOutDir, 'production.json');
  if (!fs.existsSync(prodPath)) {
    throw new Error(`Missing production.json at ${prodPath}. Run produce-assets first.`);
  }
  const manifest = JSON.parse(fs.readFileSync(prodPath, 'utf-8'));

  // Ensure dist/ exists with fresh build
  if (!fs.existsSync(path.join(DIST_DIR, 'render.html'))) {
    const b = spawnSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'pipe' });
    if (b.status !== 0) {
      throw new Error(`Vite build failed: ${b.stderr?.toString().slice(-500)}`);
    }
  }

  const epRenderCache = path.join(CACHE_RENDER, epId);
  fs.mkdirSync(epRenderCache, { recursive: true });

  // Serve public/ first (always freshest production.json & rig) then dist/ (compiled render bundle)
  const { server, port } = await startStaticServer([path.join(ROOT, 'public'), DIST_DIR]);

  const chromePath = findChrome();
  const browser = await chromium.launch({
    executablePath: chromePath,
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
    ],
  });

  const sceneLogs = [];
  const sceneMp4Paths = [];

  try {
    const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
    await page.goto(`http://127.0.0.1:${port}/render.html`, { waitUntil: 'networkidle' });
    await page.evaluate((id) => window.__INIT_ENGINE__(id), epId);

    // Save 3 crisp preview keyframe thumbnails for visual QA / gallery
    const thumbFrame = manifest.scenes[1] ? manifest.scenes[1].startFrame + Math.floor(manifest.scenes[1].frames * 0.35) : 15;
    const thumbB64 = await page.evaluate((f) => window.__RENDER_FRAME_B64__(f, 0.90), thumbFrame);
    fs.writeFileSync(path.join(epOutDir, 'thumbnail.jpg'), Buffer.from(thumbB64, 'base64'));

    for (const sc of manifest.scenes) {
      const sStart = Date.now();
      const renderHash = sha256({
        sceneHash: sc.hash,
        title: manifest.title,
        mood: sc.mood,
        expression: sc.expression,
        flashcard: sc.flashcard,
        frames: sc.frames,
        engine: ENGINE_VERSION,
      });
      const sceneMp4 = path.join(epRenderCache, `${sc.id}_${renderHash}.mp4`);
      let status = 'CACHED';

      if (!fs.existsSync(sceneMp4)) {
        status = 'REBUILT';
        const tmpMp4 = `${sceneMp4}.tmp.mp4`;
        await renderSceneToMp4(page, sc, manifest.fps, tmpMp4);
        fs.renameSync(tmpMp4, sceneMp4);
      }

      sceneMp4Paths.push(sceneMp4);
      sceneLogs.push({
        id: sc.id,
        title: sc.title,
        cacheStatus: status,
        duration: sc.duration,
        renderMs: Date.now() - sStart,
      });
    }
  } finally {
    await browser.close();
    server.close();
  }

  // Concatenate per-scene MP4s (instant stream copy!) + mux final mixed audio
  const concatFile = path.join(epRenderCache, 'concat_video.txt');
  fs.writeFileSync(
    concatFile,
    sceneMp4Paths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n') + '\n',
    'utf-8'
  );

  const finalMp4 = path.join(epOutDir, 'final.mp4');
  const audioMp3 = path.join(epOutDir, 'audio.mp3');
  const mux = spawnSync(
    'ffmpeg',
    [
      '-y',
      '-loglevel', 'error',
      '-f', 'concat',
      '-safe', '0',
      '-i', concatFile,
      '-i', audioMp3,
      '-map', '0:v:0',
      '-map', '1:a:0',
      '-c:v', 'copy',
      '-c:a', 'aac',
      '-b:a', '160k',
      '-movflags', '+faststart',
      '-shortest',
      finalMp4,
    ],
    { encoding: 'utf-8' }
  );
  if (mux.status !== 0) {
    throw new Error(`Final FFmpeg mux failed: ${mux.stderr}`);
  }

  const sizeMB = Number((fs.statSync(finalMp4).size / (1024 * 1024)).toFixed(2));
  const elapsedSec = Number(((Date.now() - t0) / 1000).toFixed(2));

  // Save structured quiet log for GitHub Pages Logs Tab
  const logDir = path.join(PUBLIC_DATA, 'logs');
  fs.mkdirSync(logDir, { recursive: true });
  const runLog = {
    runId: `render-${epId}-${Math.floor(Date.now() / 1000)}`,
    stage: 'render_reel',
    episodeId: epId,
    status: 'success',
    timestamp: new Date().toISOString(),
    elapsedSec,
    totalDurationSec: manifest.totalDuration,
    totalFrames: manifest.totalFrames,
    videoSizeMB: sizeMB,
    scenes: sceneLogs,
  };
  fs.writeFileSync(path.join(logDir, `${epId}-render.json`), JSON.stringify(runLog, null, 2));

  const idxPath = path.join(logDir, 'index.json');
  const idx = fs.existsSync(idxPath) ? JSON.parse(fs.readFileSync(idxPath, 'utf-8')) : { runs: [] };
  idx.runs.unshift(runLog);
  idx.runs = idx.runs.slice(0, 30);
  fs.writeFileSync(idxPath, JSON.stringify(idx, null, 2));

  const cachedN = sceneLogs.filter((s) => s.cacheStatus === 'CACHED').length;
  const rebuiltN = sceneLogs.length - cachedN;
  console.log(
    `[${epId}] Render OK in ${elapsedSec}s | ${sizeMB} MB | Scenes: ${rebuiltN} rebuilt, ${cachedN} cached -> public/data/episodes/${epId}/final.mp4`
  );
  for (const s of sceneLogs) {
    console.log(`  - ${s.id}: ${s.cacheStatus} (${(s.renderMs / 1000).toFixed(2)}s)`);
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
