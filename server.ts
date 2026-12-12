import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import { audioAssetStore } from './server/audioAssetStore';
import { lyriaService } from './server/lyriaService';
import { sunoMcpService } from './server/sunoMcpService';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws/telemetry' });

  const broadcast = (event: Record<string, unknown>) => {
    const payload = JSON.stringify(event);
    wss.clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    });
  };

  wss.on('connection', (socket) => {
    socket.send(
      JSON.stringify({
        type: 'status',
        suno: sunoMcpService.getStatus(),
        lyria: lyriaService.getStatus(),
      })
    );
    socket.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw));
        if (msg?.type === 'ping') {
          socket.send(JSON.stringify({ type: 'pong', ts: msg.ts, serverTs: Date.now() }));
        }
      } catch {
        // ignore malformed ping
      }
    });
  });

  // Health & status
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      engine: 'JD Studio 285 Bridge',
      lyria: lyriaService.getStatus(),
      suno: sunoMcpService.getStatus(),
    });
  });

  // Suno MCP Discovery & Tool Execution
  app.get('/api/suno/tools', async (_req, res) => {
    const status = sunoMcpService.getStatus();
    res.json(status);
  });

  app.post('/api/suno/reconnect', async (_req, res) => {
    const status = await sunoMcpService.connectAndDiscover();
    broadcast({ type: 'suno_status', suno: status });
    res.json(status);
  });

  app.post('/api/suno/invoke', async (req, res) => {
    const { toolName, args, bpm, musicalKey } = req.body ?? {};
    if (typeof toolName !== 'string' || !toolName.trim()) {
      res.status(400).json({ error: 'toolName is required' });
      return;
    }
    try {
      const safeArgs = args && typeof args === 'object' ? args : {};
      const output = await sunoMcpService.invokeVerifiedTool(toolName.trim(), safeArgs, {
        bpm: Number(bpm) || 138,
        musicalKey: typeof musicalKey === 'string' ? musicalKey : 'C Minor',
      });
      broadcast({ type: 'suno_status', suno: sunoMcpService.getStatus() });
      res.json(output);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Suno MCP invocation failed';
      broadcast({ type: 'suno_status', suno: sunoMcpService.getStatus() });
      res.status(502).json({ error: message, suno: sunoMcpService.getStatus() });
    }
  });

  // Google Lyria Generation
  app.get('/api/lyria/status', (_req, res) => {
    res.json(lyriaService.getStatus());
  });

  app.post('/api/lyria/generate', async (req, res) => {
    const { prompt, model, bpm, musicalKey, weights, stemLabel } = req.body ?? {};
    if (typeof prompt !== 'string' && (!Array.isArray(weights) || weights.length === 0)) {
      res.status(400).json({ error: 'A text prompt or weighted morph blend is required.' });
      return;
    }
    try {
      const result = await lyriaService.generateMusic(
        {
          prompt: typeof prompt === 'string' ? prompt : '',
          model,
          bpm: Number(bpm) || 138,
          musicalKey: typeof musicalKey === 'string' ? musicalKey : 'C Minor',
          weights: Array.isArray(weights) ? weights : undefined,
          stemLabel: typeof stemLabel === 'string' ? stemLabel : undefined,
        },
        (progress, message) => {
          broadcast({ type: 'ai_progress', engine: 'lyria', progress, message });
        }
      );
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Lyria generation failed';
      res.status(502).json({ error: message });
    }
  });

  // Cached Audio Asset Store
  app.get('/api/assets', (_req, res) => {
    res.json({ assets: audioAssetStore.listAssets() });
  });

  app.get('/api/assets/:id/audio', (req, res) => {
    const found = audioAssetStore.getAssetFile(req.params.id);
    if (!found) {
      res.status(404).json({ error: 'Audio asset not found' });
      return;
    }
    res.setHeader('Content-Type', found.asset.mimeType);
    res.sendFile(found.filePath);
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`JD Studio 285 bridge listening on http://0.0.0.0:${PORT}`);
    // Non-blocking MCP discovery on startup
    void sunoMcpService.connectAndDiscover();
  });
}

void startServer();
