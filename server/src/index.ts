import http from 'http';
import app from './app.js';
import { config } from './config/index.js';
import { initSocketServer } from './lib/socket.js';
import { startThumbnailWorker } from './workers/thumbnail.worker.js';

const httpServer = http.createServer(app);

// Initialize Socket.io real-time gateway with HTTP server
initSocketServer(httpServer);

// Optional embedded BullMQ worker for single-dyno / Render free-tier deployments
const embeddedWorker =
  process.env.ENABLE_EMBEDDED_WORKER === 'true' && process.env.REDIS_URL
    ? startThumbnailWorker()
    : null;

const server = httpServer.listen(config.port, () => {
  console.log(`[DeskOps Server] Running in ${config.env} mode on port ${config.port}`);
  console.log(`[DeskOps Server] Health check available at: http://localhost:${config.port}/health`);
  console.log(`[DeskOps Server] Real-Time Socket.io gateway online.`);
});

process.on('SIGTERM', async () => {
  console.log('[DeskOps Server] SIGTERM received. Gracefully shutting down...');
  if (embeddedWorker) {
    await embeddedWorker.close().catch(() => {});
  }
  server.close(() => {
    console.log('[DeskOps Server] Process terminated.');
  });
});
