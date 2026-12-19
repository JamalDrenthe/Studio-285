import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import { audioAssetStore } from './server/audioAssetStore';
import { lyriaService } from './server/lyriaService';
import { sunoMcpService } from './server/sunoMcpService';
import { onRequest as studioMix } from './functions/api/studio/mix';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(request.url || '/', 'http://localhost').pathname;
    if (pathname !== '/ws/telemetry') return;
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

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

  app.post('/api/studio/mix', async (req, res) => {
    const headers = new Headers({'Content-Type': req.get('Content-Type') || 'application/json'});
    const authorization = req.get('Authorization');
    if (authorization) headers.set('Authorization',authorization);
    const response=await studioMix({request:new Request('http://localhost/api/studio/mix',{
      method:'POST',headers,body:JSON.stringify(req.body ?? {}),
    }),env:process.env});
    response.headers.forEach((value,key)=>res.setHeader(key,value));
    res.status(response.status).send(await response.text());
  });

  app.all('/api/studio/copilot', async (req, res) => {
    const { createCopilotHandler } = await import('./functions/api/studio/copilot.ts');
    const handler = createCopilotHandler();
    const headers = new Headers({'Content-Type': req.get('Content-Type') || 'application/json'});
    const authorization = req.get('Authorization');
    if (authorization) headers.set('Authorization', authorization);
    const origin = req.get('Origin');
    if (origin) headers.set('Origin', origin);
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'DELETE';
    const response = await handler(
      new Request(`${req.protocol}://${req.get('host') || 'localhost'}/api/studio/copilot`, {
        method: req.method,
        headers,
        ...(hasBody ? { body: JSON.stringify(req.body ?? {}) } : {}),
      }),
      process.env,
    );
    response.headers.forEach((value, key) => res.setHeader(key, value));
    res.status(response.status).send(await response.text());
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
    if (typeof toolName !== 'string' || !/^sounds[-_]create$/.test(toolName)) {
      res.status(400).json({ error: 'Only the verified Suno Sounds sample tool can be used.' });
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

  app.post('/api/lyria/generate', (_req, res) => {
    res.status(410).json({error:'Studio 285 does not offer music generation.'});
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
    const hmrEnabled = process.env.DISABLE_HMR !== 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: hmrEnabled,
        ws: { server },
      },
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
