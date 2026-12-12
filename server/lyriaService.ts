import { GoogleGenAI } from '@google/genai';
import { audioAssetStore, type StoredAudioAsset } from './audioAssetStore';

export interface LyriaGenerateParams {
  prompt: string;
  model?: 'lyria-3-clip-preview' | 'lyria-3-pro-preview';
  bpm?: number;
  musicalKey?: string;
  weights?: Array<{ prompt: string; weight: number }>;
  stemLabel?: string;
}

export class LyriaService {
  private getApiKey(): string {
    return (process.env.LYRIA_API_KEY || process.env.GEMINI_API_KEY || '').trim();
  }

  public getStatus() {
    const key = this.getApiKey();
    const isPlaceholder = !key || key === 'MY_GEMINI_API_KEY';
    return {
      configured: !isPlaceholder,
      models: ['lyria-3-clip-preview', 'lyria-3-pro-preview'],
      defaultModel: 'lyria-3-clip-preview',
    };
  }

  public async generateMusic(
    params: LyriaGenerateParams,
    onProgress?: (progress: number, message: string) => void
  ): Promise<{ asset: StoredAudioAsset; latencyMs: number }> {
    const apiKey = this.getApiKey();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      throw new Error(
        'GEMINI_API_KEY (or LYRIA_API_KEY) is not configured yet in Settings > Secrets. Local Web Audio playback remains active.'
      );
    }

    const model =
      params.model === 'lyria-3-pro-preview' ? 'lyria-3-pro-preview' : 'lyria-3-clip-preview';
    const bpm = Math.max(60, Math.min(220, Number(params.bpm) || 138));
    const musicalKey = (params.musicalKey || 'C Minor').slice(0, 40);

    let fullPrompt = params.prompt.trim();
    if (params.weights && params.weights.length > 0) {
      const blendDesc = params.weights
        .filter((w) => w.weight > 0.05 && w.prompt.trim())
        .map((w) => `${w.prompt.trim()} (${Math.round(w.weight * 100)}% blend)`)
        .join(', ');
      if (blendDesc) {
        fullPrompt = `${fullPrompt ? `${fullPrompt}. ` : ''}Blend: ${blendDesc}.`;
      }
    }
    const musicalPrompt = `${fullPrompt} Tempo: ${bpm} BPM. Key: ${musicalKey}. Clean studio mix, seamless DAW loop stem.`;

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const start = Date.now();
    onProgress?.(12, `Streaming request to Google Lyria (${model})...`);

    const response = await ai.models.generateContentStream({
      model,
      contents: musicalPrompt,
    });

    const audioChunks: Buffer[] = [];
    let lyrics = '';
    let mimeType = 'audio/mpeg';
    let chunkCount = 0;

    for await (const chunk of response) {
      chunkCount++;
      onProgress?.(Math.min(90, 20 + chunkCount * 6), `Receiving Lyria audio stream (chunk ${chunkCount})...`);
      const parts = chunk.candidates?.[0]?.content?.parts;
      if (!parts) continue;
      for (const part of parts) {
        if (part.inlineData?.data) {
          if (audioChunks.length === 0 && part.inlineData.mimeType) {
            mimeType = part.inlineData.mimeType;
          }
          audioChunks.push(Buffer.from(part.inlineData.data, 'base64'));
        }
        if (part.text) {
          lyrics += part.text;
        }
      }
    }

    if (audioChunks.length === 0) {
      throw new Error('Lyria returned no audio payload for this prompt.');
    }

    const buffer = Buffer.concat(audioChunks);
    const latencyMs = Date.now() - start;
    onProgress?.(96, 'Caching stem and decoding waveform peaks...');

    const asset = audioAssetStore.saveAsset({
      name: params.stemLabel?.trim() || `Lyria_${bpm}BPM_${Date.now().toString().slice(-4)}`,
      engine: 'lyria',
      prompt: musicalPrompt,
      bpm,
      musicalKey,
      durationSec: model === 'lyria-3-pro-preview' ? 60 : 30,
      mimeType,
      buffer,
      lyrics: lyrics.trim() || undefined,
    });

    onProgress?.(100, 'Lyria stem ready.');
    return { asset, latencyMs };
  }
}

export const lyriaService = new LyriaService();
