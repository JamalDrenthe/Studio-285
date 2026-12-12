import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface StoredAudioAsset {
  id: string;
  name: string;
  engine: 'lyria' | 'suno';
  prompt: string;
  bpm: number;
  musicalKey: string;
  durationSec: number;
  mimeType: string;
  filename: string;
  audioUrl: string;
  peaks: number[];
  createdAt: string;
  lyrics?: string;
}

const CACHE_DIR = path.resolve(process.cwd(), '.audio-cache');
const INDEX_FILE = path.join(CACHE_DIR, 'index.json');
const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{4,64}$/;

export class AudioAssetStore {
  private assets = new Map<string, StoredAudioAsset>();

  constructor() {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    this.loadIndex();
  }

  private loadIndex(): void {
    try {
      if (!fs.existsSync(INDEX_FILE)) return;
      const raw = fs.readFileSync(INDEX_FILE, 'utf-8');
      const list = JSON.parse(raw) as StoredAudioAsset[];
      if (Array.isArray(list)) {
        list.forEach((item) => {
          if (item && typeof item.id === 'string' && SAFE_ID_REGEX.test(item.id)) {
            this.assets.set(item.id, item);
          }
        });
      }
    } catch {
      // Fresh index if unreadable
    }
  }

  private saveIndex(): void {
    const list = Array.from(this.assets.values());
    fs.writeFileSync(INDEX_FILE, JSON.stringify(list, null, 2), 'utf-8');
  }

  public computePeaksFromBuffer(buf: Buffer, count = 64): number[] {
    if (buf.length === 0) return Array(count).fill(0.15);
    const peaks: number[] = [];
    const step = Math.max(1, Math.floor(buf.length / count));
    for (let i = 0; i < count; i++) {
      let sum = 0;
      const start = i * step;
      const end = Math.min(buf.length, start + step);
      for (let j = start; j < end; j++) {
        sum += Math.abs(buf[j] - 128) / 128;
      }
      const avg = sum / Math.max(1, end - start);
      peaks.push(Number(Math.max(0.1, Math.min(1, avg * 1.45)).toFixed(3)));
    }
    return peaks;
  }

  public saveAsset(params: {
    name: string;
    engine: 'lyria' | 'suno';
    prompt: string;
    bpm: number;
    musicalKey: string;
    durationSec: number;
    mimeType: string;
    buffer: Buffer;
    lyrics?: string;
  }): StoredAudioAsset {
    const id = `${params.engine}_${crypto.randomBytes(6).toString('hex')}`;
    const ext = params.mimeType.includes('wav') ? 'wav' : params.mimeType.includes('ogg') ? 'ogg' : 'mp3';
    const filename = `${id}.${ext}`;
    const resolved = path.resolve(CACHE_DIR, filename);
    if (!resolved.startsWith(CACHE_DIR + path.sep)) {
      throw new Error('Invalid asset path');
    }

    fs.writeFileSync(resolved, params.buffer);

    const asset: StoredAudioAsset = {
      id,
      name: params.name.slice(0, 80),
      engine: params.engine,
      prompt: params.prompt.slice(0, 400),
      bpm: params.bpm,
      musicalKey: params.musicalKey,
      durationSec: params.durationSec,
      mimeType: params.mimeType,
      filename,
      audioUrl: `/api/assets/${id}/audio`,
      peaks: this.computePeaksFromBuffer(params.buffer, 64),
      createdAt: new Date().toISOString(),
      lyrics: params.lyrics,
    };

    this.assets.set(id, asset);
    this.saveIndex();
    return asset;
  }

  public listAssets(): StoredAudioAsset[] {
    return Array.from(this.assets.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public getAssetFile(id: string): { asset: StoredAudioAsset; filePath: string } | null {
    if (!SAFE_ID_REGEX.test(id)) return null;
    const asset = this.assets.get(id);
    if (!asset) return null;
    const resolved = path.resolve(CACHE_DIR, asset.filename);
    if (!resolved.startsWith(CACHE_DIR + path.sep) || !fs.existsSync(resolved)) {
      return null;
    }
    return { asset, filePath: resolved };
  }
}

export const audioAssetStore = new AudioAssetStore();
