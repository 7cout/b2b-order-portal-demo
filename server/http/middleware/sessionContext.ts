import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { notifyNewSessionCreated } from '../../db/init.js';

export const DEMO_ORG_ID = '11111111-1111-4111-8111-111111111111';
export const DEMO_SESSION_COOKIE = 'demo_session';
const SESSION_MAX_AGE_SECONDS = 604_800; // 7 дней

const uuidSchema = z.string().uuid();

export interface RequestSessionContext {
  organizationId: string;
  sessionId: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      sessionContext: RequestSessionContext;
    }
  }
}

function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) {
    return {};
  }

  const result: Record<string, string> = {};
  const pairs = cookieHeader.split(';');

  for (const pair of pairs) {
    const eqIndex = pair.indexOf('=');
    if (eqIndex === -1) continue;
    const key = pair.slice(0, eqIndex).trim();
    const rawVal = pair.slice(eqIndex + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }

  return result;
}

/**
 * Извлекает и валидирует cookie demo_session через z.string().uuid().
 * Любое повреждённое значение безопасно сбрасывается в null (никогда не приводит к 500 / SQL 22P02).
 */
export function sessionContextMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const cookies = parseCookieHeader(req.headers.cookie);
  const rawSession = cookies[DEMO_SESSION_COOKIE];
  const parsed = rawSession ? uuidSchema.safeParse(rawSession) : null;

  req.sessionContext = {
    organizationId: DEMO_ORG_ID,
    sessionId: parsed && parsed.success ? parsed.data : null,
  };

  next();
}

export function buildSessionSetCookieHeader(sessionId: string): string {
  const parts = [
    `${DEMO_SESSION_COOKIE}=${encodeURIComponent(sessionId)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${SESSION_MAX_AGE_SECONDS}`,
  ];

  if (process.env.NODE_ENV === 'production') {
    parts.push('Secure');
  }

  return parts.join('; ');
}

/**
 * Возвращает существующий валидный sessionId или подготавливает новый UUID для первой мутации,
 * а функцию commitCookie() вызывает после успешного применения мутации.
 */
export function prepareMutationSession(
  req: Request,
  res: Response,
): { sessionId: string; commitCookieIfNew: () => void } {
  const existing = req.sessionContext?.sessionId ?? null;
  if (existing !== null) {
    return {
      sessionId: existing,
      commitCookieIfNew: () => {},
    };
  }

  const newSessionId = crypto.randomUUID();
  return {
    sessionId: newSessionId,
    commitCookieIfNew: () => {
      req.sessionContext.sessionId = newSessionId;
      res.setHeader('Set-Cookie', buildSessionSetCookieHeader(newSessionId));
      notifyNewSessionCreated();
    },
  };
}
