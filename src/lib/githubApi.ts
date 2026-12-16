import sealedbox from 'tweetnacl-sealedbox-js';

export interface RepoConfig {
  owner: string;
  repo: string;
  branch: string;
  token: string;
}

export const DEFAULT_REPO: Omit<RepoConfig, 'token'> = {
  owner: 'khaisal324',
  repo: '3d-reels-project',
  branch: 'main',
};

const STORAGE_KEY = 'nihongo_reels_studio_gh_cfg_v1';

export function loadRepoConfig(): RepoConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        owner: parsed.owner || DEFAULT_REPO.owner,
        repo: parsed.repo || DEFAULT_REPO.repo,
        branch: parsed.branch || DEFAULT_REPO.branch,
        token: parsed.token || '',
      };
    }
  } catch {
    // ignore storage parse error
  }
  return { ...DEFAULT_REPO, token: '' };
}

export function saveRepoConfig(cfg: RepoConfig) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
}

function apiHeaders(token?: string): Record<string, string> {
  const h: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) {
    h.Authorization = `Bearer ${token}`;
  }
  return h;
}

function toBase64Utf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function fromBase64Bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function toBase64Bytes(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

export async function testGitHubConnection(cfg: RepoConfig): Promise<{ ok: boolean; message: string }> {
  if (!cfg.token) {
    return { ok: false, message: 'Token belum diisi.' };
  }
  const res = await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}`, {
    headers: apiHeaders(cfg.token),
  });
  if (!res.ok) {
    const body = await res.text();
    return { ok: false, message: `HTTP ${res.status}: ${body.slice(0, 140)}` };
  }
  const data = await res.json();
  const canPush = Boolean(data.permissions?.push);
  return {
    ok: canPush,
    message: canPush
      ? `Terhubung ke ${data.full_name} (akses tulis aktif).`
      : `Terhubung ke ${data.full_name}, tetapi token belum punya izin tulis (Contents Write).`,
  };
}

export async function commitRepoFile(
  cfg: RepoConfig,
  filePath: string,
  content: string,
  commitMessage: string
): Promise<void> {
  if (!cfg.token) {
    throw new Error('GitHub Token belum diatur. Buka tab Settings untuk menambahkan token.');
  }
  const url = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${filePath}`;

  // Fetch existing SHA if file already exists
  let sha: string | undefined;
  const getRes = await fetch(`${url}?ref=${encodeURIComponent(cfg.branch)}`, {
    headers: apiHeaders(cfg.token),
  });
  if (getRes.ok) {
    const existing = await getRes.json();
    sha = existing.sha;
  }

  const putRes = await fetch(url, {
    method: 'PUT',
    headers: {
      ...apiHeaders(cfg.token),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: commitMessage,
      content: toBase64Utf8(content),
      branch: cfg.branch,
      ...(sha ? { sha } : {}),
    }),
  });

  if (!putRes.ok) {
    const errText = await putRes.text();
    throw new Error(`Gagal menyimpan ${filePath} (HTTP ${putRes.status}): ${errText.slice(0, 180)}`);
  }
}

export async function triggerWorkflow(
  cfg: RepoConfig,
  workflowFile: 'produce-assets.yml' | 'render-reel.yml',
  inputs: Record<string, string>
): Promise<void> {
  if (!cfg.token) {
    throw new Error('GitHub Token belum diatur. Buka tab Settings untuk menambahkan token.');
  }
  const url = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/actions/workflows/${workflowFile}/dispatches`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      ...apiHeaders(cfg.token),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ref: cfg.branch,
      inputs,
    }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gagal memicu workflow ${workflowFile} (HTTP ${res.status}): ${errText.slice(0, 200)}`);
  }
}

export interface GitHubWorkflowRun {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  html_url: string;
  created_at: string;
  updated_at: string;
  event: string;
}

export async function fetchWorkflowRuns(cfg: RepoConfig): Promise<GitHubWorkflowRun[]> {
  const url = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/actions/runs?per_page=15`;
  const res = await fetch(url, { headers: apiHeaders(cfg.token || undefined) });
  if (!res.ok) return [];
  const data = await res.json();
  return (data.workflow_runs || []) as GitHubWorkflowRun[];
}

export interface GitHubSecretInfo {
  name: string;
  created_at: string;
  updated_at: string;
}

export async function listRepoSecrets(cfg: RepoConfig): Promise<GitHubSecretInfo[]> {
  if (!cfg.token) return [];
  const url = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/actions/secrets`;
  const res = await fetch(url, { headers: apiHeaders(cfg.token) });
  if (!res.ok) {
    throw new Error(`Gagal membaca daftar secrets (HTTP ${res.status}). Pastikan token punya izin Secrets: Read & Write.`);
  }
  const data = await res.json();
  return (data.secrets || []) as GitHubSecretInfo[];
}

export async function upsertRepoSecret(cfg: RepoConfig, secretName: string, secretValue: string): Promise<void> {
  if (!cfg.token) {
    throw new Error('GitHub Token belum diatur.');
  }
  const cleanName = secretName.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
  if (!cleanName) throw new Error('Nama secret tidak valid.');

  // 1. Fetch repo's Actions public key
  const keyRes = await fetch(
    `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/actions/secrets/public-key`,
    { headers: apiHeaders(cfg.token) }
  );
  if (!keyRes.ok) {
    const txt = await keyRes.text();
    throw new Error(`Gagal mengambil public key Secrets (HTTP ${keyRes.status}): ${txt.slice(0, 160)}`);
  }
  const { key, key_id } = (await keyRes.json()) as { key: string; key_id: string };

  // 2. Encrypt client-side with NaCl SealedBox (same crypto_box_seal spec as libsodium)
  const pubKeyBytes = fromBase64Bytes(key);
  const msgBytes = new TextEncoder().encode(secretValue);
  const encryptedBytes = sealedbox.seal(msgBytes, pubKeyBytes);
  const encryptedValue = toBase64Bytes(encryptedBytes);

  // 3. PUT encrypted secret to GitHub Actions Secrets API
  const putRes = await fetch(
    `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/actions/secrets/${encodeURIComponent(cleanName)}`,
    {
      method: 'PUT',
      headers: {
        ...apiHeaders(cfg.token),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        encrypted_value: encryptedValue,
        key_id,
      }),
    }
  );
  if (!putRes.ok) {
    const txt = await putRes.text();
    throw new Error(`Gagal menyimpan secret ${cleanName} (HTTP ${putRes.status}): ${txt.slice(0, 180)}`);
  }
}
