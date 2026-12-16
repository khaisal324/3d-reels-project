import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Clapperboard,
  Download,
  ExternalLink,
  FileEdit,
  KeyRound,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { LivePreviewPlayer } from './components/LivePreviewPlayer';
import {
  commitRepoFile,
  fetchWorkflowRuns,
  listRepoSecrets,
  loadRepoConfig,
  saveRepoConfig,
  testGitHubConnection,
  triggerWorkflow,
  upsertRepoSecret,
  type GitHubSecretInfo,
  type GitHubWorkflowRun,
  type RepoConfig,
} from './lib/githubApi';
import type {
  EpisodeScene,
  EpisodeScript,
  EyeExpression,
  PipelineRunLog,
  ProductionManifest,
  SceneMood,
} from './types';

type TabId = 'storyboard' | 'preview' | 'logs' | 'settings';

interface EpisodeIndexEntry {
  id: string;
  file: string;
  title: string;
  topic?: string;
  status: string;
}

function makeEmptyEpisode(nextNum: number): EpisodeScript {
  const slug = `ep${String(nextNum).padStart(2, '0')}-baru`;
  return {
    id: slug,
    title: `Episode ${nextNum} — Belajar Kosakata Jepang`,
    topic: 'Kosakata Harian',
    status: 'draft',
    approval: {
      scriptApproved: false,
      previewApproved: false,
      approvedAt: null,
    },
    settings: {
      fps: 30,
      width: 1080,
      height: 1920,
      voices: {
        id: 'id-ID-GadisNeural',
        ja: 'ja-JP-NanamiNeural',
      },
      bgm: {
        enabled: true,
        volume: 0.12,
      },
    },
    scenes: [
      {
        id: 'scene_01_hook',
        title: 'Hook Pembuka',
        mood: 'studio',
        expression: 'happy',
        flashcard: {
          front: 'にほんご',
          romaji: 'Nihongo',
          back: 'Bahasa Jepang',
          badge: 'BELAJAR JEPANG 🇯🇵',
        },
        segments: [
          {
            lang: 'id',
            text: 'Yuk belajar kosakata Jepang singkat hari ini!',
            rate: '+5%',
          },
        ],
        visualNote: 'Maskot menyapa ceria, kartu 3D masuk di atas tangan kanan.',
      },
      {
        id: 'scene_02_vocab',
        title: 'Kosakata Utama',
        mood: 'morning',
        expression: 'open',
        flashcard: {
          front: 'ありがとう',
          romaji: 'Arigatou',
          back: 'Terima Kasih',
          badge: 'KOSAKATA ☀️',
        },
        segments: [
          { lang: 'id', text: 'Untuk bilang terima kasih, ucapkan', rate: '+5%' },
          { lang: 'ja', text: 'ありがとう！', rate: '-5%' },
          { lang: 'id', text: 'Gampang banget kan?', rate: '+5%' },
        ],
        visualNote: 'Kartu 3D flip dari Hiragana ke arti Bahasa Indonesia.',
      },
    ],
  };
}

export function App() {
  const [tab, setTab] = useState<TabId>('storyboard');
  const [repoCfg, setRepoCfg] = useState<RepoConfig>(() => loadRepoConfig());
  const [episodes, setEpisodes] = useState<EpisodeIndexEntry[]>([]);
  const [selectedId, setSelectedId] = useState<string>('ep01-aisatsu');
  const [episode, setEpisode] = useState<EpisodeScript | null>(null);
  const [manifest, setManifest] = useState<ProductionManifest | null>(null);
  const [hasMp4, setHasMp4] = useState(false);
  const [highlightSceneId, setHighlightSceneId] = useState<string | null>(null);

  // Logs & Actions state
  const [pipelineLogs, setPipelineLogs] = useState<PipelineRunLog[]>([]);
  const [ghRuns, setGhRuns] = useState<GitHubWorkflowRun[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  // Secrets state
  const [secrets, setSecrets] = useState<GitHubSecretInfo[]>([]);
  const [secretName, setSecretName] = useState('GEMINI_API_KEY');
  const [secretValue, setSecretValue] = useState('');

  // UI feedback state
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err' | 'warn'; text: string } | null>(null);

  const showToast = (kind: 'ok' | 'err' | 'warn', text: string) => {
    setToast({ kind, text });
  };

  // Load episode index on startup
  const loadIndex = useCallback(async () => {
    try {
      const res = await fetch(`./data/episodes_index.json?t=${Date.now()}`);
      if (res.ok) {
        const data = await res.json();
        const list = (data.episodes || []) as EpisodeIndexEntry[];
        setEpisodes(list);
        if (list.length > 0 && !list.some((e) => e.id === selectedId)) {
          setSelectedId(list[0].id);
        }
      }
    } catch {
      // ignore initial fetch error
    }
  }, [selectedId]);

  // Load selected episode JSON, production manifest, and check final MP4
  const loadEpisodeData = useCallback(async (epId: string) => {
    try {
      const srcRes = await fetch(`./data/episodes_src/${epId}.json?t=${Date.now()}`);
      if (srcRes.ok) {
        const data = (await srcRes.json()) as EpisodeScript;
        setEpisode(data);
      }
    } catch {
      // ignore
    }

    try {
      const prodRes = await fetch(`./data/episodes/${epId}/production.json?t=${Date.now()}`);
      if (prodRes.ok) {
        const prod = (await prodRes.json()) as ProductionManifest;
        setManifest(prod);
      } else {
        setManifest(null);
      }
    } catch {
      setManifest(null);
    }

    try {
      const mp4Res = await fetch(`./data/episodes/${epId}/final.mp4`, { method: 'HEAD' });
      setHasMp4(mp4Res.ok);
    } catch {
      setHasMp4(false);
    }
  }, []);

  const loadAllLogs = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const localRes = await fetch(`./data/logs/index.json?t=${Date.now()}`);
      if (localRes.ok) {
        const d = await localRes.json();
        setPipelineLogs(d.runs || []);
      }
    } catch {
      // ignore
    }
    try {
      const runs = await fetchWorkflowRuns(repoCfg);
      setGhRuns(runs);
    } catch {
      // ignore
    }
    setLoadingLogs(false);
  }, [repoCfg]);

  useEffect(() => {
    loadIndex();
  }, [loadIndex]);

  useEffect(() => {
    if (selectedId) {
      loadEpisodeData(selectedId);
    }
  }, [selectedId, loadEpisodeData]);

  useEffect(() => {
    if (tab === 'logs') {
      loadAllLogs();
    }
    if (tab === 'settings' && repoCfg.token) {
      listRepoSecrets(repoCfg)
        .then(setSecrets)
        .catch(() => {});
    }
  }, [tab, loadAllLogs, repoCfg]);

  // Episode mutation helpers
  const updateScene = (idx: number, patch: Partial<EpisodeScene>) => {
    if (!episode) return;
    const nextScenes = episode.scenes.map((sc, i) => (i === idx ? { ...sc, ...patch } : sc));
    setEpisode({
      ...episode,
      status: 'draft',
      approval: { ...episode.approval, scriptApproved: false, previewApproved: false },
      scenes: nextScenes,
    });
  };

  const addScene = () => {
    if (!episode) return;
    const n = episode.scenes.length + 1;
    const newScene: EpisodeScene = {
      id: `scene_${String(n).padStart(2, '0')}_custom`,
      title: `Scene ${n}`,
      mood: 'studio',
      expression: 'open',
      flashcard: {
        front: 'ことば',
        romaji: 'Kotoba',
        back: 'Kosakata Baru',
        badge: 'KOSAKATA 🇯🇵',
      },
      segments: [{ lang: 'id', text: 'Tulis penjelasan di sini.', rate: '+5%' }],
      visualNote: 'Catatan visual untuk scene ini.',
    };
    setEpisode({
      ...episode,
      status: 'draft',
      approval: { ...episode.approval, scriptApproved: false, previewApproved: false },
      scenes: [...episode.scenes, newScene],
    });
  };

  const removeScene = (idx: number) => {
    if (!episode || episode.scenes.length <= 1) return;
    setEpisode({
      ...episode,
      status: 'draft',
      approval: { ...episode.approval, scriptApproved: false, previewApproved: false },
      scenes: episode.scenes.filter((_, i) => i !== idx),
    });
  };

  const handleCreateNewEpisode = () => {
    const fresh = makeEmptyEpisode(episodes.length + 1);
    setEpisode(fresh);
    setSelectedId(fresh.id);
    setManifest(null);
    setHasMp4(false);
    setTab('storyboard');
    showToast('warn', `Draft episode baru "${fresh.id}" dibuat di editor. Edit naskahnya lalu klik Simpan Draft.`);
  };

  // GitHub Save & Approval Gate Operations
  const saveEpisodeToGitHub = async (target: EpisodeScript, commitMsg: string) => {
    const filePath = `episodes/${target.id}.json`;
    const jsonText = JSON.stringify(target, null, 2) + '\n';
    await commitRepoFile(repoCfg, filePath, jsonText, commitMsg);
    // Keep public copy synced so Pages updates immediately too
    await commitRepoFile(repoCfg, `public/data/episodes_src/${target.id}.json`, jsonText, `${commitMsg} (studio sync)`);

    // Update episodes index
    const updatedList: EpisodeIndexEntry[] = [
      ...episodes.filter((e) => e.id !== target.id),
      {
        id: target.id,
        file: filePath,
        title: target.title,
        topic: target.topic,
        status: target.status,
      },
    ].sort((a, b) => a.id.localeCompare(b.id));
    const idxPayload = JSON.stringify({ episodes: updatedList, updatedAt: new Date().toISOString() }, null, 2) + '\n';
    await commitRepoFile(repoCfg, 'episodes/index.json', idxPayload, `Update episodes index for ${target.id}`);
    await commitRepoFile(repoCfg, 'public/data/episodes_index.json', idxPayload, `Sync studio index for ${target.id}`);
    setEpisodes(updatedList);
  };

  const handleSaveDraft = async () => {
    if (!episode) return;
    if (!repoCfg.token) {
      setTab('settings');
      showToast('warn', 'Masukkan GitHub Fine-Grained Token dulu di tab Settings agar bisa menyimpan ke repo.');
      return;
    }
    setBusyMsg('Menyimpan draft naskah ke GitHub (tanpa render)...');
    try {
      const draftEp: EpisodeScript = {
        ...episode,
        status: 'draft',
        approval: { scriptApproved: false, previewApproved: false, approvedAt: null },
      };
      await saveEpisodeToGitHub(draftEp, `Draft storyboard: ${draftEp.id}`);
      setEpisode(draftEp);
      showToast('ok', `Draft "${draftEp.id}" tersimpan di GitHub! Render TIDAK dijalankan sebelum kamu klik Approve.`);
    } catch (e) {
      showToast('err', String(e));
    } finally {
      setBusyMsg(null);
    }
  };

  const handleApproveGate1 = async () => {
    if (!episode) return;
    if (!repoCfg.token) {
      setTab('settings');
      showToast('warn', 'Masukkan GitHub Token dulu di tab Settings untuk memicu produksi aset.');
      return;
    }
    setBusyMsg('Menyetujui naskah (Gate 1) & memicu pembuatan Audio + Lip-Sync...');
    try {
      const approvedEp: EpisodeScript = {
        ...episode,
        status: 'approved_for_assets',
        approval: {
          scriptApproved: true,
          previewApproved: false,
          approvedAt: new Date().toISOString(),
        },
      };
      await saveEpisodeToGitHub(approvedEp, `Gate 1 Approve script: ${approvedEp.id}`);
      await triggerWorkflow(repoCfg, 'produce-assets.yml', { episode_id: approvedEp.id });
      setEpisode(approvedEp);
      showToast(
        'ok',
        `Gate 1 disetujui! GitHub Actions sedang membuat Audio + Lip-Sync untuk "${approvedEp.id}". Pantau di tab Logs.`
      );
      setTab('logs');
    } catch (e) {
      showToast('err', String(e));
    } finally {
      setBusyMsg(null);
    }
  };

  const handleApproveGate2 = async () => {
    if (!episode) return;
    if (!repoCfg.token) {
      setTab('settings');
      showToast('warn', 'Masukkan GitHub Token dulu di tab Settings untuk memicu render MP4.');
      return;
    }
    setBusyMsg('Menyetujui preview (Gate 2) & memicu Render Final MP4 1080×1920...');
    try {
      const approvedEp: EpisodeScript = {
        ...episode,
        status: 'approved_for_render',
        approval: {
          scriptApproved: true,
          previewApproved: true,
          approvedAt: new Date().toISOString(),
        },
      };
      await saveEpisodeToGitHub(approvedEp, `Gate 2 Approve render: ${approvedEp.id}`);
      await triggerWorkflow(repoCfg, 'render-reel.yml', { episode_id: approvedEp.id });
      setEpisode(approvedEp);
      showToast(
        'ok',
        `Gate 2 disetujui! GitHub Actions sedang merender MP4 final untuk "${approvedEp.id}" (Per-Scene Cache aktif).`
      );
      setTab('logs');
    } catch (e) {
      showToast('err', String(e));
    } finally {
      setBusyMsg(null);
    }
  };

  const handleSaveToken = async () => {
    saveRepoConfig(repoCfg);
    setBusyMsg('Menguji koneksi GitHub Token...');
    try {
      const res = await testGitHubConnection(repoCfg);
      showToast(res.ok ? 'ok' : 'err', res.message);
      if (res.ok) {
        listRepoSecrets(repoCfg)
          .then(setSecrets)
          .catch(() => {});
      }
    } catch (e) {
      showToast('err', String(e));
    } finally {
      setBusyMsg(null);
    }
  };

  const handleUpsertSecret = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!secretName.trim() || !secretValue.trim()) {
      showToast('warn', 'Isi nama secret dan nilai API key terlebih dahulu.');
      return;
    }
    setBusyMsg(`Mengenkripsi & menyimpan secret ${secretName.toUpperCase()} ke GitHub Actions...`);
    try {
      await upsertRepoSecret(repoCfg, secretName, secretValue);
      setSecretValue('');
      const updated = await listRepoSecrets(repoCfg);
      setSecrets(updated);
      showToast('ok', `Secret ${secretName.toUpperCase()} berhasil dienkripsi & disimpan ke GitHub Actions Secrets!`);
    } catch (err) {
      showToast('err', String(err));
    } finally {
      setBusyMsg(null);
    }
  };

  const statusStep = !episode
    ? 0
    : episode.status === 'rendered'
    ? 4
    : episode.status === 'assets_ready' || episode.status === 'approved_for_render'
    ? 3
    : episode.approval?.scriptApproved
    ? 2
    : 1;

  return (
    <div className="studio-shell">
      <header className="studio-header">
        <div className="header-inner">
          <div className="brand">
            <img src="./rig/mascot_cutout.png" alt="Maskot Belajar Jepang" className="brand-avatar" />
            <div>
              <h1>Nihongo Reels Studio</h1>
              <p>3D Three.js + Maskot Lip-Sync · Per-Scene Cache</p>
            </div>
          </div>

          <nav className="tab-nav" aria-label="Menu Studio">
            <button
              type="button"
              id="tab-storyboard"
              className={`tab-btn ${tab === 'storyboard' ? 'active' : ''}`}
              onClick={() => setTab('storyboard')}
            >
              <FileEdit size={16} />
              <span>Naskah &amp; Storyboard</span>
            </button>
            <button
              type="button"
              id="tab-preview"
              className={`tab-btn ${tab === 'preview' ? 'active' : ''}`}
              onClick={() => setTab('preview')}
            >
              <Clapperboard size={16} />
              <span>Preview &amp; Hasil MP4</span>
            </button>
            <button
              type="button"
              id="tab-logs"
              className={`tab-btn ${tab === 'logs' ? 'active' : ''}`}
              onClick={() => setTab('logs')}
            >
              <Activity size={16} />
              <span>Logs &amp; Status</span>
            </button>
            <button
              type="button"
              id="tab-settings"
              className={`tab-btn ${tab === 'settings' ? 'active' : ''}`}
              onClick={() => setTab('settings')}
            >
              <KeyRound size={16} />
              <span>Settings &amp; Keys</span>
            </button>
          </nav>

          <button
            type="button"
            className={`conn-pill ${repoCfg.token ? 'connected' : ''}`}
            onClick={() => setTab('settings')}
          >
            <ShieldCheck size={14} />
            <span>{repoCfg.token ? 'Token Aktif' : 'Mode Baca'}</span>
          </button>
        </div>
      </header>

      <main className="studio-main">
        {busyMsg && (
          <div className="toast-banner warn">
            <span>⏳ {busyMsg}</span>
          </div>
        )}
        {toast && !busyMsg && (
          <div className={`toast-banner ${toast.kind}`}>
            <span>{toast.text}</span>
            <button type="button" className="btn-link" onClick={() => setToast(null)}>
              Tutup
            </button>
          </div>
        )}

        {/* Episode Selector Bar (shown on Storyboard & Preview tabs) */}
        {(tab === 'storyboard' || tab === 'preview') && (
          <div className="episode-bar">
            <div className="episode-selector">
              <select
                aria-label="Pilih Episode"
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
              >
                {episodes.map((ep) => (
                  <option key={ep.id} value={ep.id}>
                    {ep.id} — {ep.title} ({ep.status})
                  </option>
                ))}
                {episode && !episodes.some((e) => e.id === episode.id) && (
                  <option value={episode.id}>{episode.id} — {episode.title} (draft baru)</option>
                )}
              </select>
              {episode && (
                <span
                  className={`status-chip ${
                    episode.status === 'rendered' || episode.status === 'assets_ready'
                      ? 'ready'
                      : 'draft'
                  }`}
                >
                  {episode.status.replace(/_/g, ' ')}
                </span>
              )}
            </div>

            <div className="btn-group">
              <button type="button" className="btn btn-secondary" onClick={handleCreateNewEpisode}>
                <Plus size={15} />
                <span>Episode Baru</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => loadEpisodeData(selectedId)}
              >
                <RefreshCw size={15} />
                <span>Muat Ulang</span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 1: STORYBOARD & HUMAN-IN-THE-LOOP APPROVAL */}
        {tab === 'storyboard' && episode && (
          <>
            <div className="gate-stepper">
              <div className={`gate-step ${statusStep >= 1 ? (statusStep > 1 ? 'done' : 'current') : ''}`}>
                <span className="gate-idx">1</span>
                <div>
                  <strong>Draft Storyboard</strong>
                  <small>Tulis &amp; cek alur per scene</small>
                </div>
              </div>
              <div className={`gate-step ${statusStep >= 2 ? (statusStep > 2 ? 'done' : 'current') : ''}`}>
                <span className="gate-idx">2</span>
                <div>
                  <strong>Gate 1: Approve Naskah</strong>
                  <small>Buat Audio Indo+JP &amp; Lip-Sync</small>
                </div>
              </div>
              <div className={`gate-step ${statusStep >= 3 ? (statusStep > 3 ? 'done' : 'current') : ''}`}>
                <span className="gate-idx">3</span>
                <div>
                  <strong>Cek Live 3D Preview</strong>
                  <small>Pastikan gerak &amp; suara pas</small>
                </div>
              </div>
              <div className={`gate-step ${statusStep >= 4 ? 'done' : ''}`}>
                <span className="gate-idx">4</span>
                <div>
                  <strong>Gate 2: Render Final MP4</strong>
                  <small>1080×1920 siap upload Reels</small>
                </div>
              </div>
            </div>

            <div className="approval-bar">
              <div className="approval-info">
                <h2>Gerbang Persetujuan Produksi</h2>
                <p>
                  Simpan Draft tidak menjalankan render. Produksi aset dan render hanya berjalan setelah kamu klik Approve.
                </p>
              </div>
              <div className="btn-group">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleSaveDraft}
                  disabled={Boolean(busyMsg)}
                >
                  <Save size={15} />
                  <span>Simpan Draft</span>
                </button>
                <button
                  type="button"
                  className="btn btn-approve"
                  onClick={handleApproveGate1}
                  disabled={Boolean(busyMsg)}
                >
                  <CheckCircle2 size={15} />
                  <span>Gate 1: Approve → Audio &amp; Preview</span>
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleApproveGate2}
                  disabled={Boolean(busyMsg)}
                >
                  <Sparkles size={15} />
                  <span>Gate 2: Render Final MP4</span>
                </button>
              </div>
            </div>

            {/* Episode Metadata */}
            <section className="panel">
              <div className="panel-head">
                <h3>Informasi Episode</h3>
                <span className="mono-chip">episodes/{episode.id}.json</span>
              </div>
              <div className="form-grid-3">
                <div className="field">
                  <label>ID Episode (Slug File)</label>
                  <input
                    value={episode.id}
                    onChange={(e) =>
                      setEpisode({
                        ...episode,
                        id: e.target.value.toLowerCase().replace(/[^a-z0-9-_]/g, '-'),
                      })
                    }
                  />
                </div>
                <div className="field">
                  <label>Judul Reels</label>
                  <input
                    value={episode.title}
                    onChange={(e) => setEpisode({ ...episode, title: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Topik Pembelajaran</label>
                  <input
                    value={episode.topic}
                    onChange={(e) => setEpisode({ ...episode, topic: e.target.value })}
                  />
                </div>
              </div>
            </section>

            {/* Scene Storyboard Cards */}
            <div className="scene-list">
              {episode.scenes.map((sc, sIdx) => (
                <article
                  key={sc.id}
                  className={`scene-card ${highlightSceneId === sc.id ? 'highlighted' : ''}`}
                >
                  <div className="scene-card-header">
                    <div className="scene-badge-group">
                      <span className="scene-index">{sIdx + 1}</span>
                      <strong>{sc.title}</strong>
                      <span className="mono-chip">{sc.id}</span>
                    </div>
                    {episode.scenes.length > 1 && (
                      <button
                        type="button"
                        className="btn btn-danger-ghost"
                        onClick={() => removeScene(sIdx)}
                      >
                        <Trash2 size={14} />
                        <span>Hapus Scene</span>
                      </button>
                    )}
                  </div>

                  <div className="form-grid-3">
                    <div className="field">
                      <label>Judul Scene</label>
                      <input
                        value={sc.title}
                        onChange={(e) => updateScene(sIdx, { title: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label>Suasana Panggung 3D</label>
                      <select
                        value={sc.mood}
                        onChange={(e) => updateScene(sIdx, { mood: e.target.value as SceneMood })}
                      >
                        <option value="studio">Studio Krem + Sakura</option>
                        <option value="morning">Pagi Keemasan (Ohayou)</option>
                        <option value="day">Siang Biru Cerah (Konnichiwa)</option>
                        <option value="evening">Malam Bintang (Konbanwa)</option>
                      </select>
                    </div>
                    <div className="field">
                      <label>Ekspresi Mata Maskot</label>
                      <select
                        value={sc.expression}
                        onChange={(e) =>
                          updateScene(sIdx, { expression: e.target.value as EyeExpression })
                        }
                      >
                        <option value="open">Normal + Kedip Alami</option>
                        <option value="happy">Ceria Senyum (^_^)</option>
                      </select>
                    </div>
                  </div>

                  <div className="section-label">Kartu Flashcard 3D &amp; Kartu Tangan Kiri</div>
                  <div className="form-grid-4">
                    <div className="field">
                      <label>Depan (Hiragana/Kanji)</label>
                      <input
                        className="jp-input"
                        value={sc.flashcard.front}
                        onChange={(e) =>
                          updateScene(sIdx, {
                            flashcard: { ...sc.flashcard, front: e.target.value },
                          })
                        }
                      />
                    </div>
                    <div className="field">
                      <label>Romaji</label>
                      <input
                        value={sc.flashcard.romaji}
                        onChange={(e) =>
                          updateScene(sIdx, {
                            flashcard: { ...sc.flashcard, romaji: e.target.value },
                          })
                        }
                      />
                    </div>
                    <div className="field">
                      <label>Belakang (Arti Indo)</label>
                      <input
                        value={sc.flashcard.back}
                        onChange={(e) =>
                          updateScene(sIdx, {
                            flashcard: { ...sc.flashcard, back: e.target.value },
                          })
                        }
                      />
                    </div>
                    <div className="field">
                      <label>Label Badge</label>
                      <input
                        value={sc.flashcard.badge}
                        onChange={(e) =>
                          updateScene(sIdx, {
                            flashcard: { ...sc.flashcard, badge: e.target.value },
                          })
                        }
                      />
                    </div>
                  </div>

                  <div className="section-label">Naskah Suara (Otomatis Indo + Native Jepang)</div>
                  <div className="segment-list">
                    {sc.segments.map((seg, segIdx) => (
                      <div key={segIdx} className="segment-row">
                        <select
                          value={seg.lang}
                          onChange={(e) => {
                            const nextSegs = sc.segments.map((item, j) =>
                              j === segIdx ? { ...item, lang: e.target.value as 'id' | 'ja' } : item
                            );
                            updateScene(sIdx, { segments: nextSegs });
                          }}
                        >
                          <option value="id">🇮🇩 Indo</option>
                          <option value="ja">🇯🇵 Jepang</option>
                        </select>
                        <input
                          className={seg.lang === 'ja' ? 'jp-input' : ''}
                          value={seg.text}
                          onChange={(e) => {
                            const nextSegs = sc.segments.map((item, j) =>
                              j === segIdx ? { ...item, text: e.target.value } : item
                            );
                            updateScene(sIdx, { segments: nextSegs });
                          }}
                        />
                        <input
                          value={seg.rate || '+0%'}
                          title="Kecepatan suara (misal +5%, -5%)"
                          onChange={(e) => {
                            const nextSegs = sc.segments.map((item, j) =>
                              j === segIdx ? { ...item, rate: e.target.value } : item
                            );
                            updateScene(sIdx, { segments: nextSegs });
                          }}
                        />
                        <button
                          type="button"
                          className="btn-danger-ghost"
                          disabled={sc.segments.length <= 1}
                          onClick={() => {
                            updateScene(sIdx, {
                              segments: sc.segments.filter((_, j) => j !== segIdx),
                            });
                          }}
                          aria-label="Hapus baris dialog"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                    <div>
                      <button
                        type="button"
                        className="btn-link"
                        onClick={() =>
                          updateScene(sIdx, {
                            segments: [...sc.segments, { lang: 'ja', text: '', rate: '-5%' }],
                          })
                        }
                      >
                        + Tambah Baris Suara (Indo/Jepang)
                      </button>
                    </div>
                  </div>

                  <div className="field" style={{ marginTop: 12 }}>
                    <label>Catatan Alur / Visual Storyboard</label>
                    <input
                      value={sc.visualNote || ''}
                      onChange={(e) => updateScene(sIdx, { visualNote: e.target.value })}
                    />
                  </div>
                </article>
              ))}

              <div>
                <button type="button" className="btn btn-secondary" onClick={addScene}>
                  <Plus size={15} />
                  <span>Tambah Scene Baru</span>
                </button>
              </div>
            </div>
          </>
        )}

        {/* TAB 2: LIVE PREVIEW & FINAL MP4 */}
        {tab === 'preview' && (
          <div className="preview-grid">
            <section className="panel">
              <LivePreviewPlayer
                manifest={manifest}
                onJumpToSceneEdit={(sceneId) => {
                  setHighlightSceneId(sceneId);
                  setTab('storyboard');
                }}
              />
            </section>

            <section className="panel">
              <div className="panel-head">
                <h3>Video Final Reels (MP4)</h3>
                <span className={`status-chip ${hasMp4 ? 'ready' : 'draft'}`}>
                  {hasMp4 ? 'Siap Download' : 'Belum Dirender'}
                </span>
              </div>

              {hasMp4 ? (
                <div className="phone-stage">
                  <div className="phone-viewport" style={{ marginBottom: 14 }}>
                    <video
                      key={selectedId}
                      src={`./data/episodes/${selectedId}/final.mp4`}
                      poster={`./data/episodes/${selectedId}/thumbnail.jpg`}
                      controls
                      playsInline
                      className="final-video"
                    />
                  </div>
                  <div className="btn-group">
                    <a
                      className="btn btn-primary"
                      href={`./data/episodes/${selectedId}/final.mp4`}
                      download={`${selectedId}-reels.mp4`}
                    >
                      <Download size={16} />
                      <span>Download MP4 (1080×1920)</span>
                    </a>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setTab('storyboard')}
                    >
                      <FileEdit size={15} />
                      <span>Revisi Naskah</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="empty-box">
                  <p>Video MP4 final belum tersedia untuk episode ini.</p>
                  <p className="muted">
                    Setelah cek Live Preview di sebelah kiri, klik tombol di bawah untuk merender MP4 1080×1920.
                  </p>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleApproveGate2}
                    disabled={Boolean(busyMsg)}
                    style={{ marginTop: 10 }}
                  >
                    <Sparkles size={15} />
                    <span>Approve Preview → Render Final MP4</span>
                  </button>
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 3: LOGS & LIVE GITHUB ACTIONS STATUS */}
        {tab === 'logs' && (
          <>
            <section className="panel">
              <div className="panel-head">
                <h3>Status Live GitHub Actions ({repoCfg.owner}/{repoCfg.repo})</h3>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={loadAllLogs}
                  disabled={loadingLogs}
                >
                  <RefreshCw size={15} />
                  <span>{loadingLogs ? 'Memuat...' : 'Refresh Status'}</span>
                </button>
              </div>

              {ghRuns.length === 0 ? (
                <div className="empty-box">
                  <p className="muted">
                    Belum ada riwayat workflow GitHub Actions yang tercatat, atau API rate-limit tercapai.
                  </p>
                </div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table className="logs-table">
                    <thead>
                      <tr>
                        <th>Workflow</th>
                        <th>Status</th>
                        <th>Trigger</th>
                        <th>Waktu</th>
                        <th>Detail</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ghRuns.map((r) => {
                        const badge =
                          r.status !== 'completed'
                            ? 'running'
                            : r.conclusion === 'success'
                            ? 'success'
                            : 'failed';
                        return (
                          <tr key={r.id}>
                            <td><strong>{r.name}</strong></td>
                            <td>
                              <span className={`status-chip ${badge}`}>
                                {r.status === 'completed' ? r.conclusion || 'done' : r.status}
                              </span>
                            </td>
                            <td><span className="mono-chip">{r.event}</span></td>
                            <td>{new Date(r.created_at).toLocaleString('id-ID')}</td>
                            <td>
                              <a
                                href={r.html_url}
                                target="_blank"
                                rel="noreferrer"
                                className="btn-link"
                                style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                              >
                                <span>Buka Log</span>
                                <ExternalLink size={13} />
                              </a>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="panel">
              <div className="panel-head">
                <h3>Log Pipeline &amp; Per-Scene Cache</h3>
                <span className="mono-chip">public/data/logs/index.json</span>
              </div>

              {pipelineLogs.length === 0 ? (
                <div className="empty-box">
                  <p className="muted">Belum ada log pipeline tercatat.</p>
                </div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table className="logs-table">
                    <thead>
                      <tr>
                        <th>Episode &amp; Tahap</th>
                        <th>Durasi Proses</th>
                        <th>Info Output</th>
                        <th>Status Per-Scene Cache</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pipelineLogs.map((log) => (
                        <tr key={log.runId}>
                          <td>
                            <strong>{log.episodeId}</strong>
                            <div className="muted">
                              {log.stage} · {new Date(log.timestamp).toLocaleString('id-ID')}
                            </div>
                          </td>
                          <td><span className="mono-chip">{log.elapsedSec}s</span></td>
                          <td>
                            {log.totalDurationSec ? `${log.totalDurationSec}s` : ''}
                            {log.videoSizeMB ? ` · ${log.videoSizeMB} MB` : ''}
                          </td>
                          <td>
                            {log.scenes.map((sc) => (
                              <span key={sc.id} className={`cache-pill ${sc.cacheStatus}`}>
                                {sc.id.replace('scene_', 'S')}: {sc.cacheStatus}
                              </span>
                            ))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}

        {/* TAB 4: SETTINGS & ENCRYPTED KEY MANAGEMENT */}
        {tab === 'settings' && (
          <div className="form-grid-2">
            <section className="panel">
              <div className="panel-head">
                <h3>Koneksi GitHub (Disimpan Lokal di Browser)</h3>
                <span className="mono-chip">localStorage</span>
              </div>
              <p className="muted" style={{ marginTop: 0 }}>
                Karena repo ini <strong>Public</strong>, token kamu hanya disimpan di browser ini (tidak pernah
                masuk ke kode repo) agar hanya kamu yang bisa mengedit naskah, menyetujui produksi, dan
                mengubah secrets.
              </p>

              <div className="form-grid-2" style={{ marginBottom: 12 }}>
                <div className="field">
                  <label>Owner</label>
                  <input
                    value={repoCfg.owner}
                    onChange={(e) => setRepoCfg({ ...repoCfg, owner: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label>Repository</label>
                  <input
                    value={repoCfg.repo}
                    onChange={(e) => setRepoCfg({ ...repoCfg, repo: e.target.value })}
                  />
                </div>
              </div>

              <div className="field" style={{ marginBottom: 14 }}>
                <label>GitHub Fine-Grained Personal Access Token</label>
                <input
                  type="password"
                  placeholder="github_pat_..."
                  value={repoCfg.token}
                  onChange={(e) => setRepoCfg({ ...repoCfg, token: e.target.value })}
                />
              </div>

              <div className="btn-group">
                <button type="button" className="btn btn-navy" onClick={handleSaveToken}>
                  <Save size={15} />
                  <span>Simpan &amp; Tes Koneksi</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    const cleared = { ...repoCfg, token: '' };
                    setRepoCfg(cleared);
                    saveRepoConfig(cleared);
                    setSecrets([]);
                    showToast('warn', 'Token dihapus dari browser ini.');
                  }}
                >
                  <span>Hapus Token</span>
                </button>
              </div>

              <div className="section-label" style={{ marginTop: 18 }}>
                Cara Membuat Token Khusus Repo Ini (1 Menit)
              </div>
              <ol className="help-list">
                <li>
                  Buka GitHub → <strong>Settings → Developer settings → Personal access tokens → Fine-grained tokens</strong>.
                </li>
                <li>
                  Pilih <strong>Only select repositories</strong> → <code>{repoCfg.owner}/{repoCfg.repo}</code>.
                </li>
                <li>
                  Aktifkan izin Repository: <strong>Contents (Read &amp; Write)</strong>,{' '}
                  <strong>Actions (Read &amp; Write)</strong>, dan <strong>Secrets (Read &amp; Write)</strong>.
                </li>
                <li>Generate token lalu tempel di kolom atas.</li>
              </ol>
            </section>

            <section className="panel">
              <div className="panel-head">
                <h3>Update API Keys (GitHub Actions Secrets)</h3>
                <span className="mono-chip">NaCl SealedBox E2E</span>
              </div>
              <p className="muted" style={{ marginTop: 0 }}>
                Pipeline default sudah <strong>100% gratis tanpa API key</strong> (pakai <code>edge-tts</code> +{' '}
                <code>Rhubarb</code>). Gunakan panel ini jika suatu saat kamu ingin menambah/mengganti API key
                opsional (seperti <code>GEMINI_API_KEY</code> atau <code>ELEVENLABS_API_KEY</code>) secara
                terenkripsi langsung dari halaman ini.
              </p>

              <form onSubmit={handleUpsertSecret}>
                <div className="field" style={{ marginBottom: 10 }}>
                  <label>Nama Secret</label>
                  <input
                    value={secretName}
                    onChange={(e) => setSecretName(e.target.value)}
                    placeholder="GEMINI_API_KEY"
                  />
                </div>
                <div className="field" style={{ marginBottom: 12 }}>
                  <label>Nilai Key Baru (Dienkripsi di Browser)</label>
                  <input
                    type="password"
                    value={secretValue}
                    onChange={(e) => setSecretValue(e.target.value)}
                    placeholder="Tempel API key baru..."
                  />
                </div>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={!repoCfg.token || Boolean(busyMsg)}
                >
                  <KeyRound size={15} />
                  <span>Enkripsi &amp; Simpan Secret</span>
                </button>
              </form>

              <div className="section-label" style={{ marginTop: 18 }}>
                Daftar Secrets Tersimpan di Repo
              </div>
              {!repoCfg.token ? (
                <p className="muted">Hubungkan GitHub Token di panel kiri untuk melihat &amp; mengupdate secrets.</p>
              ) : secrets.length === 0 ? (
                <p className="muted">Belum ada Actions Secret tambahan di repo ini.</p>
              ) : (
                secrets.map((s) => (
                  <div key={s.name} className="secret-row">
                    <strong>{s.name}</strong>
                    <span className="muted">
                      Diperbarui {new Date(s.updated_at).toLocaleDateString('id-ID')}
                    </span>
                  </div>
                ))
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
