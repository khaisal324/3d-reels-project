#!/usr/bin/env node
/**
 * Quick headless browser smoke test & screenshot generator for Nihongo Reels Studio.
 * Verifies zero console/page errors across all 4 Studio tabs.
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const PUBLIC = path.join(ROOT, 'public');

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

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const p = decodeURIComponent((req.url || '/').split('?')[0]);
      const rel = p === '/' ? 'index.html' : p.replace(/^\/+/, '');
      for (const dir of [PUBLIC, DIST]) {
        const full = path.join(dir, rel);
        if (full.startsWith(dir) && fs.existsSync(full) && fs.statSync(full).isFile()) {
          const ext = path.extname(full).toLowerCase();
          res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
          fs.createReadStream(full).pipe(res);
          return;
        }
      }
      res.writeHead(404);
      res.end('Not found');
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

async function main() {
  const outDir = process.argv[2] || '/tmp/studio_qa';
  fs.mkdirSync(outDir, { recursive: true });
  const { server, port } = await startServer();
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: true,
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
  });
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
    page.on('pageerror', (e) => errors.push(`PAGEERROR: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`CONSOLE: ${m.text()}`);
    });

    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(outDir, 'tab_storyboard.png'), fullPage: false });

    await page.click('#tab-preview');
    await page.waitForTimeout(1600);
    await page.screenshot({ path: path.join(outDir, 'tab_preview.png'), fullPage: false });

    await page.click('#tab-logs');
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(outDir, 'tab_logs.png'), fullPage: false });

    await page.click('#tab-settings');
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(outDir, 'tab_settings.png'), fullPage: false });

    console.log(`Studio QA done. Errors: ${errors.length}`);
    if (errors.length) {
      console.error(errors.join('\n'));
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
    server.close();
  }
}

main();
