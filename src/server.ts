import { disconnectDatabase, getPrisma } from './config/database.js';
import { getEnv } from './config/env.js';
import { createApp } from './app.js';
import { SessionProgressNotifier } from './engine/event-orderer.js';
import { EventProcessor } from './engine/event-processor.js';
import { logger } from './utils/logger.js';

const env = getEnv();
const prisma = getPrisma();
const notifier = new SessionProgressNotifier();
const eventProcessor = new EventProcessor(prisma, notifier);

void notifier.start(env.DATABASE_URL);

const app = createApp(eventProcessor);
const server = app.listen(env.PORT, '0.0.0.0', () => {
  logger.info({ event: 'server_started', port: env.PORT, nodeEnv: env.NODE_ENV });
});

async function shutdown(signal: string): Promise<void> {
  logger.info({ event: 'shutdown_initiated', signal });
  server.close(async () => {
    await notifier.stop();
    await disconnectDatabase();
    logger.info({ event: 'server_stopped' });
    process.exit(0);
  });
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
