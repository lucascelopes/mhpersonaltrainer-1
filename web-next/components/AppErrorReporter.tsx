'use client';

import { useEffect, useRef } from 'react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '@/lib/firebaseClient';
import { useAuth } from '@/lib/auth';

type ErrorPayload = {
  type: 'error' | 'unhandledrejection';
  message: string;
  name?: string;
  code?: string;
  stack?: string;
  source?: string;
  line?: number;
  column?: number;
};

const MAX_MESSAGE_LENGTH = 420;
const MAX_STACK_LENGTH = 1400;
const DEDUPE_WINDOW_MS = 30000;

const trimValue = (value: string, max: number) => {
  if (value.length <= max) return value;
  return `${value.slice(0, max - 3)}...`;
};

const safeString = (value: unknown, fallback = '') => {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value) ?? fallback;
  } catch (error) {
    return fallback;
  }
};

const normalizeError = (value: unknown) => {
  if (value instanceof Error) {
    return {
      message: safeString(value.message, 'Erro desconhecido'),
      name: value.name,
      stack: value.stack,
      code: (value as { code?: string }).code,
    };
  }

  if (typeof value === 'string') {
    return { message: value };
  }

  if (value && typeof value === 'object') {
    const record = value as { message?: unknown; name?: unknown; code?: unknown };
    return {
      message: safeString(record.message || value, 'Erro desconhecido'),
      name: safeString(record.name || ''),
      code: safeString(record.code || ''),
    };
  }

  return { message: safeString(value, 'Erro desconhecido') };
};

export default function AppErrorReporter() {
  const { user, role } = useAuth();
  const lastErrorRef = useRef<{ key: string; at: number } | null>(null);
  const uid = user?.uid;

  useEffect(() => {
    if (!uid) return;
    const logError = async (payload: ErrorPayload) => {
      if (auth.currentUser?.uid !== uid) return;
      const sanitized = {
        ...payload,
        message: trimValue(payload.message.trim() || 'Erro desconhecido', MAX_MESSAGE_LENGTH),
        url: window.location.pathname,
      };
      const key = JSON.stringify([uid, sanitized.type, sanitized.message, sanitized.code, sanitized.source, sanitized.url]);
      const now = Date.now();
      const last = lastErrorRef.current;
      if (last && last.key === key && now - last.at < DEDUPE_WINDOW_MS) {
        return;
      }
      const attempt = { key, at: now };
      lastErrorRef.current = attempt;
      try {
        const fields = Object.fromEntries(Object.entries(sanitized).filter(([, value]) => value !== undefined));
        await addDoc(collection(db, 'appErrors'), {
          ...fields,
          role: role ?? null,
          userId: uid,
          createdAt: serverTimestamp(),
        });
      } catch (error) {
        if (lastErrorRef.current === attempt) lastErrorRef.current = null;
        console.warn('Falha ao registrar erro do app.', error);
      }
    };

    const originalConsoleError = console.error;
    const handleConsoleError = (...args: unknown[]) => {
      originalConsoleError.apply(console, args);
      const errorCandidate =
        args.find((arg) => arg instanceof Error) ||
        args.find(
          (arg) =>
            arg &&
            typeof arg === 'object' &&
            'message' in (arg as { message?: unknown })
        );
      const fallbackMessage = args.map((arg) => safeString(arg)).join(' ');
      const normalized = normalizeError(errorCandidate || fallbackMessage);
      void logError({
        type: 'error',
        message: normalized.message,
        name: normalized.name,
        code: normalized.code,
        stack: normalized.stack ? trimValue(normalized.stack, MAX_STACK_LENGTH) : undefined,
        source: 'console',
      });
    };

    const handleError = (event: ErrorEvent) => {
      const normalized = normalizeError(event.error || event.message);
      void logError({
        type: 'error',
        message: normalized.message,
        name: normalized.name,
        code: normalized.code,
        stack: normalized.stack ? trimValue(normalized.stack, MAX_STACK_LENGTH) : undefined,
        source: event.filename.split(/[?#]/, 1)[0] || undefined,
        line: event.lineno,
        column: event.colno,
      });
    };

    const handleRejection = (event: PromiseRejectionEvent) => {
      const normalized = normalizeError(event.reason);
      void logError({
        type: 'unhandledrejection',
        message: normalized.message,
        name: normalized.name,
        code: normalized.code,
        stack: normalized.stack ? trimValue(normalized.stack, MAX_STACK_LENGTH) : undefined,
        source: 'promise',
      });
    };

    console.error = handleConsoleError as typeof console.error;
    window.addEventListener('error', handleError);
    window.addEventListener('unhandledrejection', handleRejection);
    return () => {
      console.error = originalConsoleError;
      window.removeEventListener('error', handleError);
      window.removeEventListener('unhandledrejection', handleRejection);
    };
  }, [role, uid]);

  return null;
}
