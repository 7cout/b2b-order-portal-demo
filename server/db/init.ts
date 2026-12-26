import fs from 'node:fs/promises';
import path from 'node:path';
import { pool } from './pool.js';

const LAZY_CLEANUP_SESSION_INTERVAL = 50;
let createdSessionsSinceCleanup = 0;

/**
 * Удаляет устаревшие Copy-on-Write сессии старше 7 дней без фоновых таймеров setInterval (ADR-011).
 */
export async function cleanupExpiredSessions(): Promise<number> {
  const res = await pool.query(
    `DELETE FROM orders
     WHERE session_id IS NOT NULL
       AND updated_at < now() - interval '7 days'`,
  );
  return res.rowCount ?? 0;
}

/**
 * Вызывается при выделении новой CoW-сессии: раз в 50 новых сессий запускает ленивую очистку.
 */
export function notifyNewSessionCreated(): void {
  createdSessionsSinceCleanup += 1;
  if (createdSessionsSinceCleanup >= LAZY_CLEANUP_SESSION_INTERVAL) {
    createdSessionsSinceCleanup = 0;
    void cleanupExpiredSessions().catch((err) => {
      console.error('[db] Ошибка ленивой очистки старых демо-сессий:', err);
    });
  }
}

/**
 * Идемпотентная инициализация схемы и эталонных данных при старте сервера (ADR-011).
 */
export async function initDb(): Promise<void> {
  const schemaPath = path.resolve(process.cwd(), 'db/schema.sql');
  const seedPath = path.resolve(process.cwd(), 'db/seed.sql');

  const [schemaSql, seedSql] = await Promise.all([
    fs.readFile(schemaPath, 'utf8'),
    fs.readFile(seedPath, 'utf8'),
  ]);

  const client = await pool.connect();
  try {
    await client.query(schemaSql);
    await client.query(seedSql);
  } finally {
    client.release();
  }

  await cleanupExpiredSessions();
}
