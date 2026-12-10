export type LogLevel = 'info' | 'warn' | 'error' | 'debug';

export interface LogEntry {
  level: LogLevel;
  ts: string;
  requestId?: string;
  sessionId?: string;
  seq?: number;
  eventType?: string;
  durationMs?: number;
  rulesetVersion?: string;
  event?: string;
  error?: string;
  [key: string]: unknown;
}

function writeLog(level: LogLevel, payload: Omit<LogEntry, 'level' | 'ts'>): void {
  if (process.env.NODE_ENV === 'test' && level === 'debug') {
    return;
  }
  const entry: LogEntry = {
    level,
    ts: new Date().toISOString(),
    ...payload,
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    process.stderr.write(`${line}\n`);
  } else if (process.env.NODE_ENV !== 'test') {
    process.stdout.write(`${line}\n`);
  }
}

export const logger = {
  info(payload: Omit<LogEntry, 'level' | 'ts'>): void {
    writeLog('info', payload);
  },
  warn(payload: Omit<LogEntry, 'level' | 'ts'>): void {
    writeLog('warn', payload);
  },
  error(payload: Omit<LogEntry, 'level' | 'ts'>): void {
    writeLog('error', payload);
  },
  debug(payload: Omit<LogEntry, 'level' | 'ts'>): void {
    writeLog('debug', payload);
  },
};
