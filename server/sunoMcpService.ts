import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { audioAssetStore, type StoredAudioAsset } from './audioAssetStore';

export interface DiscoveredMcpTool {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export interface McpLog {
  id: string;
  timestamp: string;
  direction: 'request' | 'response' | 'info' | 'error';
  summary: string;
  payload?: unknown;
}

export class SunoMcpService {
  private client: Client | null = null;
  private endpoint: string;
  private connected = false;
  private tools: DiscoveredMcpTool[] = [];
  private lastError: string | null = null;
  private lastLatencyMs: number | null = null;
  private logs: McpLog[] = [];

  constructor() {
    const configured = (process.env.SUNO_MCP_URL || 'https://suno.com/mcp').trim();
    this.endpoint = this.validateEndpoint(configured);
  }

  private validateEndpoint(rawUrl: string): string {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:') {
        throw new Error('SUNO_MCP_URL must use https');
      }
      return parsed.toString();
    } catch {
      return 'https://suno.com/mcp';
    }
  }

  private pushLog(direction: McpLog['direction'], summary: string, payload?: unknown): void {
    this.logs.unshift({
      id: `mcp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      direction,
      summary,
      payload,
    });
    if (this.logs.length > 40) {
      this.logs = this.logs.slice(0, 40);
    }
  }

  private getAuthHeaders(): Record<string, string> {
    const apiKey = (process.env.SUNO_MCP_API_KEY || '').trim();
    if (!apiKey) return {};
    return { Authorization: `Bearer ${apiKey}` };
  }

  public getStatus() {
    return {
      connected: this.connected,
      endpoint: this.endpoint,
      hasAuth: Boolean((process.env.SUNO_MCP_API_KEY || '').trim()),
      tools: this.tools,
      lastError: this.lastError,
      latencyMs: this.lastLatencyMs,
      logs: this.logs,
    };
  }

  public async connectAndDiscover(): Promise<ReturnType<SunoMcpService['getStatus']>> {
    const start = Date.now();
    this.lastError = null;
    this.tools = [];
    this.connected = false;

    const headers = this.getAuthHeaders();
    const url = new URL(this.endpoint);

    this.pushLog('info', `Connecting to Suno MCP (${this.endpoint}) via Streamable HTTP`, {
      hasAuthHeader: Boolean(headers.Authorization),
    });

    // Attempt Streamable HTTP first, then SSE fallback
    const attemptTransport = async (mode: 'streamable' | 'sse') => {
      const client = new Client(
        { name: 'jd-studio-285-daw', version: '285.1.0' },
        { capabilities: {} }
      );
      const transport =
        mode === 'streamable'
          ? new StreamableHTTPClientTransport(url, { requestInit: { headers } })
          : new SSEClientTransport(url, { requestInit: { headers } });

      await client.connect(transport);
      const listed = await client.listTools();
      this.client = client;
      this.connected = true;
      this.tools = (listed.tools || []).map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema as Record<string, unknown> | undefined,
      }));
      this.lastLatencyMs = Date.now() - start;
      this.pushLog('response', `Discovered ${this.tools.length} verified Suno MCP tools (${mode})`, {
        tools: this.tools.map((t) => t.name),
        latencyMs: this.lastLatencyMs,
      });
    };

    try {
      await attemptTransport('streamable');
    } catch (streamErr) {
      const streamMsg = streamErr instanceof Error ? streamErr.message : String(streamErr);
      this.pushLog('error', `Streamable HTTP handshake failed: ${streamMsg}`);
      try {
        await attemptTransport('sse');
      } catch (sseErr) {
        const sseMsg = sseErr instanceof Error ? sseErr.message : String(sseErr);
        this.lastLatencyMs = Date.now() - start;
        this.lastError = `Unable to authenticate or connect to ${this.endpoint}. Streamable HTTP: ${streamMsg} | SSE: ${sseMsg}`;
        this.pushLog('error', `SSE fallback failed: ${sseMsg}`);
      }
    }

    return this.getStatus();
  }

  public async invokeVerifiedTool(
    toolName: string,
    args: Record<string, unknown>,
    meta?: { bpm?: number; musicalKey?: string }
  ): Promise<{ result: unknown; asset?: StoredAudioAsset; latencyMs: number }> {
    if (!this.connected || !this.client) {
      throw new Error(
        this.lastError || 'Suno MCP is not connected. Configure SUNO_MCP_API_KEY and reconnect.'
      );
    }

    const verified = this.tools.find((t) => t.name === toolName);
    if (!verified) {
      throw new Error(`Tool "${toolName}" was not returned by Suno MCP listTools().`);
    }

    const start = Date.now();
    this.pushLog('request', `tools/call ${toolName}`, args);

    try {
      const response = await this.client.callTool({ name: toolName, arguments: args });
      const latencyMs = Date.now() - start;
      this.lastLatencyMs = latencyMs;
      this.pushLog('response', `tools/call ${toolName} completed (${latencyMs}ms)`, response);

      let asset: StoredAudioAsset | undefined;
      const content = Array.isArray(response.content) ? response.content : [];
      for (const item of content) {
        if (
          item &&
          typeof item === 'object' &&
          'type' in item &&
          item.type === 'audio' &&
          'data' in item &&
          typeof item.data === 'string'
        ) {
          const mimeType =
            'mimeType' in item && typeof item.mimeType === 'string' ? item.mimeType : 'audio/mpeg';
          const buffer = Buffer.from(item.data, 'base64');
          asset = audioAssetStore.saveAsset({
            name: `Suno_${toolName}_${Date.now().toString().slice(-4)}`,
            engine: 'suno',
            prompt: JSON.stringify(args).slice(0, 240),
            bpm: meta?.bpm ?? 138,
            musicalKey: meta?.musicalKey ?? 'C Minor',
            durationSec: 20,
            mimeType,
            buffer,
          });
          break;
        }
      }

      return { result: response, asset, latencyMs };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.pushLog('error', `tools/call ${toolName} failed: ${msg}`);
      throw new Error(msg);
    }
  }
}

export const sunoMcpService = new SunoMcpService();
