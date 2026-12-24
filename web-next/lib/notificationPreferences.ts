const defaults = {
  notificationsEnabled: true,
  notificationsWorkout: true,
  notificationsAgenda: true,
  notificationsProduct: false,
  notificationsSystem: true,
  notificationsPushWeb: true,
  notificationsQuietHours: false,
  notificationsQuietStart: '22:00',
  notificationsQuietEnd: '07:00',
};

export type NotificationPreferences = typeof defaults;

function readBoolean(value: unknown, fallback: boolean) {
  if (value === true || value === 'true' || value === '1' || value === 1) return true;
  if (value === false || value === 'false' || value === '0' || value === 0) return false;
  return fallback;
}

export function isNotificationTime(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function readNotificationPreferences(data: Record<string, unknown> | null): NotificationPreferences {
  return {
    notificationsEnabled: readBoolean(data?.notificationsEnabled, defaults.notificationsEnabled),
    notificationsWorkout: readBoolean(data?.notificationsWorkout, defaults.notificationsWorkout),
    notificationsAgenda: readBoolean(data?.notificationsAgenda, defaults.notificationsAgenda),
    notificationsProduct: readBoolean(data?.notificationsProduct, defaults.notificationsProduct),
    notificationsSystem: readBoolean(data?.notificationsSystem, defaults.notificationsSystem),
    notificationsPushWeb: readBoolean(data?.notificationsPushWeb, defaults.notificationsPushWeb),
    notificationsQuietHours: readBoolean(data?.notificationsQuietHours, defaults.notificationsQuietHours),
    notificationsQuietStart: isNotificationTime(data?.notificationsQuietStart) ? data.notificationsQuietStart : defaults.notificationsQuietStart,
    notificationsQuietEnd: isNotificationTime(data?.notificationsQuietEnd) ? data.notificationsQuietEnd : defaults.notificationsQuietEnd,
  };
}

export function isNotificationQuietTime(preferences: NotificationPreferences, now = new Date()) {
  const { notificationsQuietHours, notificationsQuietStart: start, notificationsQuietEnd: end } = preferences;
  if (!notificationsQuietHours || start === end) return false;
  const hour = String(now.getHours()).padStart(2, '0');
  const minute = String(now.getMinutes()).padStart(2, '0');
  const time = `${hour}:${minute}`;
  return start < end ? time >= start && time < end : time >= start || time < end;
}

function preferenceForType(type?: string) {
  const normalized = type?.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (normalized === 'treino' || normalized === 'treinos') return 'notificationsWorkout';
  if (normalized === 'agenda') return 'notificationsAgenda';
  if (normalized === 'promocao' || normalized === 'promocoes' || normalized === 'chamada pro app') return 'notificationsProduct';
  if (normalized === 'sistema') return 'notificationsSystem';
}

export function allowsNotificationType(preferences: NotificationPreferences, type?: string, audience?: string) {
  const field = preferenceForType(type) ?? preferenceForType(audience);
  return field ? preferences[field] : true;
}
