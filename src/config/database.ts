import { PrismaClient } from '@prisma/client';
import { getEnv } from './env.js';
import { logger } from '../utils/logger.js';

let prismaInstance: PrismaClient | null = null;

export function getPrisma(): PrismaClient {
  if (!prismaInstance) {
    const env = getEnv();
    prismaInstance = new PrismaClient({
      datasources: {
        db: {
          url: env.DATABASE_URL,
        },
      },
      log:
        env.NODE_ENV === 'development'
          ? [{ emit: 'event', level: 'error' }, { emit: 'event', level: 'warn' }]
          : [{ emit: 'event', level: 'error' }],
    });
  }
  return prismaInstance;
}

export async function checkDatabaseReadiness(): Promise<boolean> {
  try {
    await getPrisma().$queryRaw`SELECT 1`;
    return true;
  } catch (err) {
    logger.error({ event: 'db_readiness_failed', error: err instanceof Error ? err.message : String(err) });
    return false;
  }
}

export async function disconnectDatabase(): Promise<void> {
  if (prismaInstance) {
    await prismaInstance.$disconnect();
    prismaInstance = null;
  }
}
