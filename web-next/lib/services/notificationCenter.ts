import {
  collection,
  orderBy,
  query,
  where,
  addDoc,
  Timestamp,
  onSnapshot,
  limit,
  doc,
  runTransaction,
  updateDoc,
} from 'firebase/firestore';
import { db } from './firebase';
import { NotificationItem } from '../types/notification';

interface QueryResult<T> {
  data: T | null;
  error: string | null;
}

interface NotificationQueryOptions {
  freshOnly?: boolean;
  maxAgeMs?: number;
  onError?: (error: Error) => void;
}

export const PANEL_NOTIFICATION_MAX_AGE_MS = 2 * 60 * 1000;

const mapNotification = (id: string, data: any): NotificationItem => ({
  id,
  titulo: typeof data.titulo === 'string' && data.titulo.trim() ? data.titulo : 'Notificação',
  descricao: typeof data.descricao === 'string' ? data.descricao : '',
  data: data.data?.toDate ? data.data.toDate() : data.data ? new Date(data.data) : undefined,
  expiresAt: data.expiresAt?.toDate
    ? data.expiresAt.toDate()
    : data.expiresAt
      ? new Date(data.expiresAt)
      : undefined,
  para: data.para,
  paraTodos: data.paraTodos || false,
  tipo: typeof data.tipo === 'string' ? data.tipo : undefined,
  publico: typeof data.publico === 'string' ? data.publico : undefined,
  autoEvent: Boolean(data.autoEvent),
  eventType: data.eventType,
  meta: data.meta,
  treinoId: data.treinoId ?? data.workoutId ?? data.treino?.id ?? data.workout?.id ?? data.assignment?.workoutId,
  avOnlineId: data.avOnlineId ?? data.avOnline?.id,
  securityEvent: Boolean(data.securityEvent),
  securityStatus: data.securityStatus,
  securityResolvedAt: data.securityResolvedAt?.toDate
    ? data.securityResolvedAt.toDate()
    : data.securityResolvedAt
      ? new Date(data.securityResolvedAt)
      : undefined,
  securityResolvedBy: data.securityResolvedBy,
  loginMeta: data.loginMeta,
});

const isValidDate = (value?: Date | null) =>
  Boolean(value && value instanceof Date && !Number.isNaN(value.getTime()));

export const isNotificationFresh = (
  item: NotificationItem,
  maxAgeMs = PANEL_NOTIFICATION_MAX_AGE_MS,
  nowMs = Date.now()
) => {
  if (!item) return false;
  if (item.securityEvent && (!item.securityStatus || item.securityStatus === 'pending')) {
    return true;
  }
  if (isValidDate(item.expiresAt)) {
    return (item.expiresAt as Date).getTime() > nowMs;
  }
  if (!isValidDate(item.data)) {
    return true;
  }
  return nowMs - (item.data as Date).getTime() <= maxAgeMs;
};

const maybeFilterFresh = (
  items: NotificationItem[],
  options?: NotificationQueryOptions
) => {
  if (!options?.freshOnly) return items;
  const maxAgeMs = typeof options.maxAgeMs === 'number' ? options.maxAgeMs : PANEL_NOTIFICATION_MAX_AGE_MS;
  const nowMs = Date.now();
  return items.filter((item) => isNotificationFresh(item, maxAgeMs, nowMs));
};

const formatSecurityDate = (value: Date) =>
  new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(value);

const getWebDeviceLabel = () => {
  if (typeof window === 'undefined') return 'Web';
  const ua = (window.navigator?.userAgent || '').toLowerCase();
  if (ua.includes('android')) return 'Web Android';
  if (ua.includes('iphone') || ua.includes('ipad') || ua.includes('ipod')) return 'Web iOS';
  if (ua.includes('windows')) return 'Web Windows';
  if (ua.includes('mac os')) return 'Web macOS';
  if (ua.includes('linux')) return 'Web Linux';
  return 'Web';
};

const getPublicIpAddress = async (): Promise<string> => {
  try {
    const response = await fetch('https://api64.ipify.org?format=json');
    if (!response.ok) return 'IP indisponivel';
    const payload = (await response.json()) as { ip?: string };
    return payload.ip || 'IP indisponivel';
  } catch (_) {
    return 'IP indisponivel';
  }
};

export async function notifyUserLoginSecurityAlert(payload: {
  userId: string;
  userName?: string;
  loginMethod?: string;
}) {
  if (!payload.userId) return;
  try {
    const now = new Date();
    const ip = await getPublicIpAddress();
    const device = getWebDeviceLabel();
    const method = payload.loginMethod || 'Nao informado';
    const userName = payload.userName?.trim() || 'Usuario';
    const title = 'Novo login detectado';
    const description =
      `Ola ${userName}, identificamos um novo login no seu acesso Web.\n` +
      `IP: ${ip}\n` +
      `Dispositivo: ${device}\n` +
      `Metodo: ${method}\n` +
      `Horario: ${formatSecurityDate(now)}\n` +
      `Foi voce que efetuou este login? Se nao foi, altere sua senha agora.`;

    await addDoc(collection(db, 'notificacao'), {
      titulo: title,
      descricao: description,
      tipo: 'Seguranca',
      publico: 'seguranca',
      para: payload.userId,
      paraTodos: false,
      data: Timestamp.now(),
      securityEvent: true,
      securityStatus: 'pending',
      loginMeta: {
        ip,
        device,
        method,
        platform: 'web-next',
        userAgent: typeof window !== 'undefined' ? window.navigator?.userAgent || '' : '',
        occurredAt: now.toISOString(),
      },
    });
  } catch (error) {
    console.error('Error notifying user login security event (web):', error);
  }
}

export async function respondToSecurityLoginAlert(payload: {
  notificationId: string;
  userId: string;
  decision: 'confirmed' | 'denied';
}) {
  if (!payload.notificationId || !payload.userId) return;
  await updateDoc(doc(db, 'notificacao', payload.notificationId), {
    securityStatus: payload.decision,
    securityResolvedAt: Timestamp.now(),
    securityResolvedBy: payload.userId,
  });
}

export async function createNotification(
  payload: Omit<NotificationItem, 'id' | 'data'>,
  notificationId: string,
): Promise<QueryResult<NotificationItem>> {
  try {
    const docRef = doc(db, 'notificacao', notificationId);
    const fields = {
      titulo: payload.titulo,
      descricao: payload.descricao,
      tipo: payload.tipo || 'Sistema',
      publico: payload.publico || null,
      para: payload.para || null,
      paraTodos: payload.paraTodos || false,
    };
    const data = await runTransaction(db, async (transaction) => {
      const existing = await transaction.get(docRef);
      if (existing.exists()) {
        const original = existing.data();
        if (Object.entries(fields).some(([key, value]) => original[key] !== value)) {
          throw new Error('O identificador já pertence a outro comunicado.');
        }
        return mapNotification(docRef.id, original);
      }
      if (fields.para && !(await transaction.get(doc(db, 'users', fields.para))).exists()) {
        throw new Error('O destinatário não está mais disponível.');
      }
      const record = { ...fields, data: Timestamp.now() };
      transaction.set(docRef, record);
      return mapNotification(docRef.id, record);
    });
    return { data, error: null };
  } catch (error: any) {
    return { data: null, error: error.message };
  }
}

export function listenToNotificationsForUser(
  userId: string,
  callback: (items: NotificationItem[]) => void,
  options?: NotificationQueryOptions
) {
  if (!userId) {
    callback([]);
    return () => {};
  }
  const resolvedOptions: NotificationQueryOptions = {
    freshOnly: options?.freshOnly ?? true,
    maxAgeMs: options?.maxAgeMs ?? PANEL_NOTIFICATION_MAX_AGE_MS,
  };

  const ref = collection(db, 'notificacao');
  const filters = [where('para', '==', userId), where('paraTodos', '==', true)];
  const queries = filters.map((filter) => resolvedOptions.freshOnly
    ? query(ref, filter, orderBy('data', 'desc'), limit(20))
    : query(ref, filter));
  const results = new Map<number, NotificationItem[]>();
  const errors = new Map<number, Error>();
  const update = () => {
    if (results.size + errors.size < queries.length) return;
    if (errors.size && options?.onError) {
      options.onError(errors.values().next().value!);
      return;
    }
    const merged = new Map<string, NotificationItem>();
    for (const rows of results.values()) rows.forEach((item) => merged.set(item.id, item));
    const items = Array.from(merged.values()).sort((a, b) => {
      const aTime = isValidDate(a.data) ? a.data!.getTime() : 0;
      const bTime = isValidDate(b.data) ? b.data!.getTime() : 0;
      return bTime - aTime;
    });
    callback(maybeFilterFresh(items, resolvedOptions));
  };

  const unsubscribes = queries.map((source, index) => onSnapshot(
    source,
    { includeMetadataChanges: true },
    (snapshot) => {
      if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
      results.set(index, snapshot.docs.map((item) => mapNotification(item.id, item.data())));
      update();
    },
    (error) => {
      results.delete(index);
      errors.set(index, error);
      update();
    }
  ));
  const pruneInterval = resolvedOptions.freshOnly ? globalThis.setInterval(update, 20_000) : undefined;

  return () => {
    unsubscribes.forEach((unsubscribe) => unsubscribe());
    if (pruneInterval !== undefined) globalThis.clearInterval(pruneInterval);
  };
}
