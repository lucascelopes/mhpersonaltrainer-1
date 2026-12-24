export const SCHEDULE_SYNC_TIMEOUT_MS = 8000;

export function parseScheduleDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const result = new Date(year, month - 1, day);
  return result.getFullYear() === year && result.getMonth() === month - 1 && result.getDate() === day ? result : null;
}

export function getScheduleDateKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

type CalendarAppointment = { data: Date; horaInicio?: string; horaFim?: string; endAtMs?: number };

export function scheduleTimeMinutes(time?: string | null) {
  const match = /^(\d{1,2}):(\d{2})/.exec(time?.trim() || '');
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour < 24 && minute < 60 ? hour * 60 + minute : null;
}

export function scheduleMinuteLabel(minutes: number) {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

export function getScheduleDayTiming(appointment: CalendarAppointment, date: Date) {
  const { data: start, endAtMs } = appointment;
  const startMs = start.getTime();
  if (!Number.isFinite(startMs)) return null;

  // Use calendar midnights, which may be 23 or 25 hours apart across a clock change.
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const nextDay = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  if (typeof endAtMs === 'number' && Number.isFinite(endAtMs) && endAtMs > startMs) {
    if (startMs >= nextDay.getTime() || endAtMs <= day.getTime()) return null;
    const end = new Date(endAtMs);
    const startsEarlier = startMs < day.getTime();
    const endsLater = endAtMs > nextDay.getTime();
    const from = startsEarlier ? 0 : start.getHours() * 60 + start.getMinutes();
    const to = endAtMs >= nextDay.getTime() ? 1440 : end.getHours() * 60 + end.getMinutes();
    return { from, to, startsEarlier, endsLater };
  }

  if (getScheduleDateKey(start) !== getScheduleDateKey(day)) return null;
  const from = scheduleTimeMinutes(appointment.horaInicio);
  const to = scheduleTimeMinutes(appointment.horaFim);
  return { from, to, startsEarlier: false, endsLater: false };
}
