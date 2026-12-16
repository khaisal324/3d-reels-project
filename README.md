# Nihongo Reels Studio — 3D Three.js + Maskot 2.5D Lip-Sync Pipeline

Pipeline produksi video Reels pembelajaran bahasa Jepang (**1080×1920, 30fps**) yang **hemat token (0 token AI saat produksi)**, dilengkapi **Per-Scene Cache**, **2 Gerbang Persetujuan (Human-in-the-Loop)**, dan **Web Studio lengkap di GitHub Pages**.

## Fitur Utama
- **Hybrid 3D Three.js + Maskot 2.5D Asli**: Panggung 3D (pencahayaan dinamis pagi/siang/malam, partikel sakura/bintang 3D, kartu flashcard 3D yang berputar *flip*) dipadukan dengan maskot low-poly asli + 9 bentuk mulut Rhubarb Lip Sync + kedip & ekspresi mata otomatis + teks dinamis di kartu tangan kiri.
- **Suara Dwi-Bahasa Gratis (`edge-tts`)**: Penjelasan Bahasa Indonesia (`id-ID-GadisNeural`) + pelafalan native Jepang (`ja-JP-NanamiNeural`) + BGM kalimba pentatonik Jepang bebas hak cipta.
- **Per-Scene Cache**: Revisi 1 scene tidak mengulang TTS, lip-sync, maupun render video untuk scene lain.
- **Web Studio Lengkap di GitHub Pages**:
  1. **Naskah & Storyboard** — Buat/edit episode & scene, simpan draft tanpa render, lalu klik **Gate 1 (Approve → Audio & Preview)** dan **Gate 2 (Render Final MP4)**.
  2. **Preview & Hasil MP4** — Putar **Live 3D Preview** langsung di browser & download MP4 1080×1920.
  3. **Logs & Status** — Pantau status live GitHub Actions & log Per-Scene Cache.
  4. **Settings & Keys** — Token GitHub disimpan lokal di browser (`localStorage`), update GitHub Actions Secrets terenkripsi *end-to-end* (*NaCl SealedBox*).

## Perintah Lokal (Opsional)
```bash
npm run prepare-rig                                  # Buat aset rig maskot sekali saja
npm run produce-assets episodes/ep01-aisatsu.json    # Gate 1: Audio + Lip-Sync (Per-Scene Cache)
npm run render-reel episodes/ep01-aisatsu.json       # Gate 2: Render MP4 1080x1920 (Per-Scene Cache)
npm run make-reel episodes/ep01-aisatsu.json         # Jalankan Gate 1 + Gate 2 dalam 1 perintah
```
