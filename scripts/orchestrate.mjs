#!/usr/bin/env node
/**
 * Single-Command Orchestrator (0 AI handoff tokens!):
 * Usage:
 *   node scripts/orchestrate.mjs --stage=assets episodes/ep01-aisatsu.json
 *   node scripts/orchestrate.mjs --stage=render episodes/ep01-aisatsu.json
 *   node scripts/orchestrate.mjs --stage=all    episodes/ep01-aisatsu.json
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function run(cmd, args) {
  const res = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit' });
  if (res.status !== 0) {
    process.exit(res.status || 1);
  }
}

const args = process.argv.slice(2);
const stageArg = args.find((a) => a.startsWith('--stage='));
const stage = stageArg ? stageArg.split('=')[1] : 'all';
const epFile = args.find((a) => !a.startsWith('--')) || 'episodes/ep01-aisatsu.json';
const epFull = path.isAbsolute(epFile) ? epFile : path.join(ROOT, epFile);

if (!fs.existsSync(epFull)) {
  console.error(`Episode file not found: ${epFile}`);
  process.exit(1);
}

const ep = JSON.parse(fs.readFileSync(epFull, 'utf-8'));

// Enforce Human-in-the-Loop Gate unless --force is explicitly passed
const force = args.includes('--force');
if (!force && !ep.approval?.scriptApproved) {
  console.error(`[${ep.id}] BLOCKED: Script is not approved yet (status: ${ep.status}). Approve in Studio first or pass --force.`);
  process.exit(2);
}

// Sync episodes/index.json & copy episode JSON to public/data/episodes_src/ for Studio
const pubSrcDir = path.join(ROOT, 'public', 'data', 'episodes_src');
fs.mkdirSync(pubSrcDir, { recursive: true });

if (stage === 'assets' || stage === 'all') {
  run('python3', ['scripts/build_assets.py', epFile]);
  ep.status = stage === 'all' ? 'approved_for_render' : 'assets_ready';
  fs.writeFileSync(epFull, JSON.stringify(ep, null, 2) + '\n');
}

if (stage === 'render' || stage === 'all') {
  run('node', ['scripts/render_reel.mjs', ep.id]);
  ep.status = 'rendered';
  ep.approval = {
    ...ep.approval,
    scriptApproved: true,
    previewApproved: true,
    approvedAt: ep.approval?.approvedAt || new Date().toISOString(),
  };
  fs.writeFileSync(epFull, JSON.stringify(ep, null, 2) + '\n');
}

// Refresh public manifest copies for GitHub Pages Studio
const allFiles = fs
  .readdirSync(path.join(ROOT, 'episodes'))
  .filter((f) => f.endsWith('.json') && f !== 'index.json')
  .sort();

const indexEntries = [];
for (const f of allFiles) {
  const full = path.join(ROOT, 'episodes', f);
  const data = JSON.parse(fs.readFileSync(full, 'utf-8'));
  fs.copyFileSync(full, path.join(pubSrcDir, f));
  indexEntries.push({
    id: data.id,
    file: `episodes/${f}`,
    title: data.title,
    topic: data.topic || '',
    status: data.status || 'draft',
  });
}

const indexPayload = { episodes: indexEntries, updatedAt: new Date().toISOString() };
fs.writeFileSync(path.join(ROOT, 'episodes', 'index.json'), JSON.stringify(indexPayload, null, 2) + '\n');
fs.writeFileSync(path.join(ROOT, 'public', 'data', 'episodes_index.json'), JSON.stringify(indexPayload, null, 2) + '\n');
