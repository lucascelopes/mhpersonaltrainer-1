import {
  collection,
  doc,
  getDocs,
  getDocsFromServer,
  getDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  Timestamp,
  runTransaction,
  type DocumentData,
} from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import { db, getFirebaseApp } from './firebase';
import { getScheduleDateKey } from '../scheduleDate';
import {
  Appointment,
  AppointmentType,
  AppointmentStatus,
  AvailableSlot,
  TimeSlot,
} from '../types/scheduling';

export const APPOINTMENTS_COLLECTION = 'agendamento_mh_agendamento';
const inactiveStatuses = new Set(['cancelado', 'reagendado', 'nao_compareceu']);

function timeInMinutes(value: unknown): number {
  if (typeof value !== 'string') return NaN;
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  return match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
}

export function hasAppointmentConflict(appointments: Appointment[], start: string, end: string): boolean {
  const startMinutes = timeInMinutes(start);
  const endMinutes = timeInMinutes(end);
  if (!(startMinutes < endMinutes)) return false;
  return appointments.some(({ status, horaInicio, horaFim }) => {
    if (inactiveStatuses.has(status)) return false;
    const bookedStart = timeInMinutes(horaInicio);
    const bookedEnd = timeInMinutes(horaFim);
    return bookedStart < bookedEnd && startMinutes < bookedEnd && bookedStart < endMinutes;
  });
}

interface FetchResult<T> {
  data?: T;
  error?: string;
}

export function convertFirebaseTimestamp(timestamp: any): Date {
  if (timestamp?.toDate) {
    return timestamp.toDate();
  }
  if (timestamp instanceof Date) {
    return timestamp;
  }
  if (typeof timestamp === 'string' || typeof timestamp === 'number') {
    return new Date(timestamp);
  }
  return new Date();
}

export async function fetchAppointments(
  userId: string,
  isPersonal: boolean = false
): Promise<FetchResult<Appointment[]>> {
  try {
    const appointmentsRef = collection(db, APPOINTMENTS_COLLECTION);
    const fieldToQuery = isPersonal ? 'personalId' : 'alunoId';
    const q = query(
      appointmentsRef,
      where(fieldToQuery, '==', userId),
      orderBy('data', 'desc')
    );

    const snapshot = await getDocs(q);
    const appointments: Appointment[] = snapshot.docs.map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        alunoId: data.alunoId,
        personalId: data.personalId,
        alunoNome: data.alunoNome,
        personalNome: data.personalNome,
        data: convertFirebaseTimestamp(data.data),
        horaInicio: data.horaInicio,
        horaFim: data.horaFim,
        tipo: data.tipo as AppointmentType,
        status: data.status as AppointmentStatus,
        requestedByStudent: data.requestedByStudent === true,
        servico: data.servico,
        valor: data.valor,
        observacoes: data.observacoes,
        local: data.local,
        createdAt: convertFirebaseTimestamp(data.createdAt),
        updatedAt: data.updatedAt ? convertFirebaseTimestamp(data.updatedAt) : undefined,
      };
    });

    return { data: appointments };
  } catch (error: any) {
    try {
      const appointmentsRef = collection(db, APPOINTMENTS_COLLECTION);
      const fieldToQuery = isPersonal ? 'personalId' : 'alunoId';
      const q = query(appointmentsRef, where(fieldToQuery, '==', userId));
      const snapshot = await getDocs(q);
      const appointments: Appointment[] = snapshot.docs.map((doc) => {
        const data = doc.data();
        return {
          id: doc.id,
          alunoId: data.alunoId,
          personalId: data.personalId,
          alunoNome: data.alunoNome,
          personalNome: data.personalNome,
          data: convertFirebaseTimestamp(data.data),
          horaInicio: data.horaInicio,
          horaFim: data.horaFim,
          tipo: data.tipo as AppointmentType,
          status: data.status as AppointmentStatus,
          requestedByStudent: data.requestedByStudent === true,
          servico: data.servico,
          valor: data.valor,
          observacoes: data.observacoes,
          local: data.local,
          createdAt: convertFirebaseTimestamp(data.createdAt),
          updatedAt: data.updatedAt ? convertFirebaseTimestamp(data.updatedAt) : undefined,
        };
      });
      appointments.sort((a, b) => b.data.getTime() - a.data.getTime());
      return { data: appointments };
    } catch (fallbackError: any) {
      console.error('Error fetching appointments:', fallbackError);
      return { error: fallbackError.message || error.message || 'Erro ao buscar agendamentos' };
    }
  }
}

export function mapAppointment(id: string, data: DocumentData): Appointment {
  return {
    id,
    alunoId: data.alunoId,
    personalId: data.personalId,
    alunoNome: data.alunoNome,
    personalNome: data.personalNome,
    data: convertFirebaseTimestamp(data.data),
    horaInicio: data.horaInicio,
    horaFim: data.horaFim,
    tipo: data.tipo as AppointmentType,
    status: data.status as AppointmentStatus,
    requestedByStudent: data.requestedByStudent === true,
    servico: data.servico,
    valor: data.valor,
    observacoes: data.observacoes,
    local: data.local,
    createdAt: convertFirebaseTimestamp(data.createdAt),
    updatedAt: data.updatedAt ? convertFirebaseTimestamp(data.updatedAt) : undefined,
  };
}

export async function fetchAppointmentById(
  appointmentId: string
): Promise<FetchResult<Appointment>> {
  try {
    const docRef = doc(db, APPOINTMENTS_COLLECTION, appointmentId);
    const docSnap = await getDoc(docRef);

    if (!docSnap.exists()) {
      return { error: 'Agendamento não encontrado' };
    }

    return { data: mapAppointment(docSnap.id, docSnap.data()) };
  } catch (error: any) {
    console.error('Error fetching appointment:', error);
    return { error: error.message || 'Erro ao buscar agendamento' };
  }
}

export async function createAppointment(
  appointmentData: Omit<Appointment, 'id' | 'createdAt' | 'updatedAt'>
): Promise<FetchResult<string>> {
  try {
    const appointmentsRef = collection(db, APPOINTMENTS_COLLECTION);
    const docRef = await addDoc(appointmentsRef, {
      ...appointmentData,
      data: Timestamp.fromDate(appointmentData.data),
      createdAt: Timestamp.now(),
      status: appointmentData.status || 'agendado',
    });

    return { data: docRef.id };
  } catch (error: any) {
    console.error('Error creating appointment:', error);
    return { error: error.message || 'Erro ao criar agendamento' };
  }
}

export async function bookWebAppointment(
  booking: Pick<Appointment, 'alunoId' | 'personalId' | 'data' | 'horaInicio' | 'horaFim' | 'tipo' | 'observacoes'>
): Promise<FetchResult<string>> {
  try {
    const { data: day, ...fields } = booking;
    const nextDay = new Date(day);
    nextDay.setDate(nextDay.getDate() + 1);
    const app = getFirebaseApp();
    const functions = getFunctions(app, 'southamerica-east1');
    if (process.env.NODE_ENV === 'development' && process.env.NEXT_PUBLIC_FIREBASE_EMULATORS === 'true' &&
        app.options.projectId === 'demo-mhportal-qa') {
      connectFunctionsEmulator(functions, '127.0.0.1', 5001);
    }
    const request = {
      ...fields,
      dayKey: getScheduleDateKey(day),
      startMs: day.getTime(),
      endMs: nextDay.getTime(),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
    const result = await httpsCallable<typeof request, { id: string }>(functions, 'bookWebAppointment')(request);
    if (result.data.id) return { data: result.data.id };
  } catch (error) {
    const { code, message } = error as { code?: string; message?: string };
    if (message && ['functions/already-exists', 'functions/invalid-argument',
      'functions/failed-precondition', 'functions/permission-denied', 'functions/unauthenticated'].includes(code || '')) {
      return { error: message };
    }
  }
  return { error: 'Não foi possível salvar o compromisso. Os dados foram mantidos para uma nova tentativa.' };
}

export async function updateAppointment(
  appointmentId: string,
  updates: Partial<Appointment>
): Promise<FetchResult<boolean>> {
  try {
    const docRef = doc(db, APPOINTMENTS_COLLECTION, appointmentId);
    const updateData: any = {
      ...updates,
      updatedAt: Timestamp.now(),
    };

    if (updates.data) {
      updateData.data = Timestamp.fromDate(updates.data);
    }

    await updateDoc(docRef, updateData);
    return { data: true };
  } catch (error: any) {
    console.error('Error updating appointment:', error);
    return { error: error.message || 'Erro ao atualizar agendamento' };
  }
}

export async function changeAppointmentStatus(
  appointmentId: string,
  expected: AppointmentStatus,
  next: 'confirmado' | 'cancelado',
): Promise<FetchResult<boolean>> {
  try {
    const ref = doc(db, APPOINTMENTS_COLLECTION, appointmentId);
    return await runTransaction(db, async (transaction) => {
      const current = await transaction.get(ref);
      if (!current.exists()) return { error: 'Este compromisso não está mais disponível.' };
      const status = current.data().status;
      if (status === next) return { data: true };
      const canChange = status === expected && (status === 'agendado' ||
        (status === 'confirmado' && next === 'cancelado'));
      if (!canChange) return { error: 'O compromisso mudou. Confira o status atual.' };
      transaction.update(ref, { status: next, updatedAt: Timestamp.now() });
      return { data: true };
    });
  } catch {
    return { error: 'Não foi possível atualizar o compromisso. Tente novamente.' };
  }
}

export async function completeAppointment(
  appointmentId: string
): Promise<FetchResult<boolean>> {
  return updateAppointment(appointmentId, { status: 'concluido' });
}

export async function deleteAppointment(
  appointmentId: string
): Promise<FetchResult<boolean>> {
  try {
    const docRef = doc(db, APPOINTMENTS_COLLECTION, appointmentId);
    await deleteDoc(docRef);
    return { data: true };
  } catch (error: any) {
    console.error('Error deleting appointment:', error);
    return { error: error.message || 'Erro ao excluir agendamento' };
  }
}

export async function fetchAppointmentsByDate(
  userId: string,
  date: Date,
  isPersonal: boolean = false
): Promise<FetchResult<Appointment[]>> {
  const startOfDay = new Date(date);
  startOfDay.setHours(0, 0, 0, 0);
  const nextDay = new Date(startOfDay);
  nextDay.setDate(nextDay.getDate() + 1);
  const appointmentsRef = collection(db, APPOINTMENTS_COLLECTION);
  const participant = where(isPersonal ? 'personalId' : 'alunoId', '==', userId);
  try {
    const snapshot = await getDocsFromServer(query(
      appointmentsRef,
      participant,
      where('data', '>=', Timestamp.fromDate(startOfDay)),
      where('data', '<', Timestamp.fromDate(nextDay)),
      orderBy('data', 'asc')
    ));
    return { data: snapshot.docs.map((item) => mapAppointment(item.id, item.data())) };
  } catch (error: any) {
    if (error.code !== 'failed-precondition') {
      return { error: 'Não foi possível consultar os horários agora.' };
    }
    try {
      const snapshot = await getDocsFromServer(query(appointmentsRef, participant));
      const appointments = snapshot.docs
        .filter((item) => item.data().data != null)
        .map((item) => mapAppointment(item.id, item.data()))
        .filter((item) => item.data >= startOfDay && item.data < nextDay)
        .sort((a, b) => a.data.getTime() - b.data.getTime());
      return { data: appointments };
    } catch {
      return { error: 'Não foi possível consultar os horários agora.' };
    }
  }
}

export async function fetchAppointmentsForStudents(
  studentIds: string[]
): Promise<FetchResult<Appointment[]>> {
  try {
    if (!studentIds.length) return { data: [] };
    const appointmentsRef = collection(db, APPOINTMENTS_COLLECTION);
    const chunks: string[][] = [];
    for (let i = 0; i < studentIds.length; i += 10) {
      chunks.push(studentIds.slice(i, i + 10));
    }
    const snapshots = await Promise.all(
      chunks.map((ids) => getDocs(query(appointmentsRef, where('alunoId', 'in', ids))))
    );

    const appointments: Appointment[] = [];
    snapshots.forEach((snapshot) => {
      snapshot.docs.forEach((docSnap) => {
        const data = docSnap.data();
        appointments.push({
          id: docSnap.id,
          alunoId: data.alunoId,
          personalId: data.personalId,
          alunoNome: data.alunoNome,
          personalNome: data.personalNome,
          data: convertFirebaseTimestamp(data.data),
          horaInicio: data.horaInicio,
          horaFim: data.horaFim,
          tipo: data.tipo as AppointmentType,
          status: data.status as AppointmentStatus,
          requestedByStudent: data.requestedByStudent === true,
          servico: data.servico,
          valor: data.valor,
          observacoes: data.observacoes,
          local: data.local,
          createdAt: convertFirebaseTimestamp(data.createdAt),
          updatedAt: data.updatedAt ? convertFirebaseTimestamp(data.updatedAt) : undefined,
        });
      });
    });

    appointments.sort((a, b) => b.data.getTime() - a.data.getTime());
    return { data: appointments };
  } catch (error: any) {
    console.error('Error fetching appointments for students:', error);
    return { error: error.message || 'Erro ao buscar agendamentos' };
  }
}

export function generateTimeSlots(
  startHour: number = 6,
  endHour: number = 22,
  intervalMinutes: number = 60
): TimeSlot[] {
  const slots: TimeSlot[] = [];
  
  for (let hour = startHour; hour < endHour; hour++) {
    for (let minute = 0; minute < 60; minute += intervalMinutes) {
      const startTime = `${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}`;
      const endMinute = minute + intervalMinutes;
      const endHourAdjusted = hour + Math.floor(endMinute / 60);
      const endMinuteAdjusted = endMinute % 60;
      const endTime = `${endHourAdjusted.toString().padStart(2, '0')}:${endMinuteAdjusted.toString().padStart(2, '0')}`;
      
      slots.push({
        inicio: startTime,
        fim: endTime,
        disponivel: true,
      });
    }
  }
  
  return slots;
}

export async function getAvailableSlots(
  personalId: string,
  date: Date
): Promise<FetchResult<AvailableSlot>> {
  try {
    const result = await fetchAppointmentsByDate(personalId, date, true);
    
    if (result.error) {
      return { error: result.error };
    }

    const bookedAppointments = result.data || [];
    const allSlots = generateTimeSlots();

    const slotsWithAvailability = allSlots.map((slot) => {
      const isBooked = bookedAppointments.some(
        (apt) => apt.horaInicio === slot.inicio && apt.status !== 'cancelado'
      );
      return {
        ...slot,
        disponivel: !isBooked,
        appointmentId: isBooked
          ? bookedAppointments.find((apt) => apt.horaInicio === slot.inicio)?.id
          : undefined,
      };
    });

    return {
      data: {
        date,
        slots: slotsWithAvailability,
      },
    };
  } catch (error: any) {
    console.error('Error getting available slots:', error);
    return { error: error.message || 'Erro ao buscar horários disponíveis' };
  }
}

export function getAppointmentTypeLabel(type: AppointmentType): string {
  const labels: Record<AppointmentType, string> = {
    treino: 'Treino',
    avaliacao: 'Avaliação',
    consulta: 'Consulta',
    acompanhamento: 'Acompanhamento',
    online: 'Online',
    presencial: 'Presencial',
  };
  return labels[type] || type;
}

export function getAppointmentStatusLabel(status: AppointmentStatus): string {
  const labels: Record<AppointmentStatus, string> = {
    agendado: 'Agendado',
    confirmado: 'Confirmado',
    em_andamento: 'Em Andamento',
    concluido: 'Concluído',
    cancelado: 'Cancelado',
    reagendado: 'Reagendado',
    nao_compareceu: 'Não Compareceu',
  };
  return labels[status] || status;
}

export function getAppointmentStatusColor(status: AppointmentStatus): string {
  const colors: Record<AppointmentStatus, string> = {
    agendado: '#4361ee',
    confirmado: '#06d6a0',
    em_andamento: '#ffd166',
    concluido: '#06d6a0',
    cancelado: '#ef476f',
    reagendado: '#118ab2',
    nao_compareceu: '#ef476f',
  };
  return colors[status] || '#4361ee';
}

export function getAppointmentTypeColor(type: AppointmentType): string {
  const colors: Record<AppointmentType, string> = {
    treino: '#4361ee',
    avaliacao: '#7209b7',
    consulta: '#f72585',
    acompanhamento: '#118ab2',
    online: '#06d6a0',
    presencial: '#ffd166',
  };
  return colors[type] || '#4361ee';
}
