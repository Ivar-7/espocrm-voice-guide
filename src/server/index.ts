import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { config } from './config.js';
import { startKeepAlive } from './keepAlive.js';
import { SessionManager } from './session/SessionManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.resolve(__dirname, '../public');

const app = express();
const server = http.createServer(app);
const sessionManager = new SessionManager();

app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    activeSessions: sessionManager.activeCount,
    maxSessions: config.MAX_CONCURRENT_SESSIONS,
    model: config.GEMINI_LIVE_MODEL
  });
});

app.use(express.static(publicDir));
app.get('/{*splat}', (_req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', (ws) => {
  sessionManager.attach(ws);
});

let stopKeepAlive: () => void = () => undefined;

server.listen(config.PORT, () => {
  console.log(`[Cedar] Server listening on http://localhost:${config.PORT}`);
  console.log(`[Cedar] Gemini Live model: ${config.GEMINI_LIVE_MODEL}`);
  stopKeepAlive = startKeepAlive(config.KEEPALIVE_URL, config.KEEPALIVE_INTERVAL_MS);
});

const handleShutdown = async (signal: string) => {
  console.log(`[Cedar] Received ${signal}, closing active browser sessions...`);
  stopKeepAlive();
  await sessionManager.shutdownAll();
  wss.close();
  server.close(() => process.exit(0));
};

process.on('SIGTERM', () => void handleShutdown('SIGTERM'));
process.on('SIGINT', () => void handleShutdown('SIGINT'));
