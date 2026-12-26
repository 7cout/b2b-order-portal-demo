import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initDb } from './db/init.js';
import { closeDb } from './db/pool.js';
import { createApp } from './http/app.js';

async function bootstrap(): Promise<void> {
  await initDb();

  const port = Number(process.env.PORT ?? 3000);
  const app = createApp();

  const server = app.listen(port, () => {
    console.log(`[server] B2B Order Portal запущен на http://localhost:${port}`);
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[server] Получен сигнал ${signal}, корректное завершение работы...`);
    server.close(() => {
      void closeDb()
        .catch((err) => {
          console.error('[server] Ошибка при закрытии пула БД:', err);
        })
        .finally(() => {
          process.exit(0);
        });
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

const isDirectRun =
  process.env.VITEST === undefined &&
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]).toLowerCase() ===
    path.resolve(fileURLToPath(import.meta.url)).toLowerCase();

if (isDirectRun) {
  void bootstrap().catch((err) => {
    console.error('[server] Критическая ошибка инициализации сервера:', err);
    process.exit(1);
  });
}

export { createApp };
