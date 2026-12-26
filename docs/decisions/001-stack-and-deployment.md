# ADR-001: Стек, слоистая архитектура и деплой

- **Статус:** Принято
- **Дата:** 2026-12-26

## Контекст

Тестовое задание (срок — 24 часа) выполняется на позицию Fullstack-разработчик / Вайбкодер (Vue 3 + Node.js + PostgreSQL + Docker + CI/CD). По тексту ТЗ реализация production-бэкенда является добровольным дополнением, но требуется работающее HTTPS-демо без авторизации, чистый код на GitHub и воспроизводимые шаги публикации.

## Решение

1. **Имя проекта и адрес:** репозиторий `b2b-order-portal-demo`, публикация на поддомен `https://demo-portal.7cout.ru` (VPS Ubuntu 24.04 с Docker и Caddy для автоматического HTTPS; порты 80/443 выделены под Caddy).
2. **Опорный стек (на базе `vue-node-pg-starter`):**
   - Frontend: Vue 3 (`<script setup>`), TypeScript (strict), Vue Router, Vite, Tailwind CSS v4.
   - Backend: Node.js 22, Express 4, Zod (валидация контрактов), Helmet (HTTP-заголовки безопасности), чистый `pg` без ORM (параметризованный SQL, явные транзакции и `CHECK`-инварианты в БД).
   - Сборка и поставка: **Single Deployment Unit** — multi-stage `Dockerfile`, в продакшене Express раздаёт одновременно `/api/v1/*` и собранную статику Vue `dist/` с одного домена и порта (без CORS-проблем).
   - Качество и CI: ESLint flat config, `vue-tsc`, Vitest (unit + HTTP integration тесты), GitHub Actions CI.
3. **Слоистая архитектура (по мотивам `minissp`):**
   - `shared/` — общий контракт DTO и Zod-схемы (единый источник правды фронта и бэка).
   - `server/db/` — пул соединений `pg`, `TransactionManager`, инициализация/проверка БД.
   - `server/domain/` — доменные сущности, машина состояний, расчёт сумм в копейках, доменные ошибки.
   - `server/repository/` — интерфейсы репозиториев и реализации (`postgres` + `memory` для быстрых unit-тестов).
   - `server/service/` — бизнес-сценарии (use cases), транзакции, optimistic locking, Copy-on-Write сессии.
   - `server/http/` — Express-роутеры `/api/v1/*`, middleware сессии/контекста, маппинг доменных ошибок в HTTP-статусы.
   - `server/index.ts` — composition root, запуск и graceful shutdown.

## Рассмотренные альтернативы

- **Чистый SPA со статическим JSON (Vercel / Pages):** быстрее на 3–4 часа, но не демонстрирует навыки проектирования PostgreSQL, транзакций, Docker и деплоя на VPS.
- **Nuxt 3 / Next.js:** SSR и SEO не нужны для закрытого B2B-кабинета, а магия фреймворка мешает показать чистое разделение слоёв.
- **NestJS + Prisma:** избыточный бойлерплейт для 24-часового срока; ORM скрывает прямое владение SQL и ограничениями БД.

## Последствия

- Инфраструктура и каркас переиспользуются из проверенного шаблона, поэтому бэкенд занимает 4–5 часов, оставляя основной ресурс на UX, статусы и качество проверки.
- В `README.md` дополнительно описывается целевая production-архитектура BFF-витрины перед учётной системой (1С/ERP, Transactional Outbox, S3 для PDF, magic-link + RBAC).
