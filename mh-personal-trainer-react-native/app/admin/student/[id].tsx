import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { doc, getDocFromServer } from 'firebase/firestore';
import { db } from '../../../src/services/firebase';
import { Card, Avatar, Loading, Button } from '../../../src/components/common';
import { isEnabledProfileFlag, isStudentDirectoryProfile } from '../../../src/utils/profileRole';
import { useTheme } from '../../../src/hooks/useTheme';
import { spacing, borderRadius } from '../../../src/theme';

interface StudentDetail {
  uid: string;
  displayName: string;
  email: string;
  phoneNumber?: string;
  photoUrl?: string;
  assinatura?: boolean;
  acessoSuspenso: boolean;
  tipoDeAssinatura?: string;
  objetivoNoApp?: string;
  experiencia?: string;
  limitacao?: string;
  peso?: string;
  altura?: string;
  birthday?: string;
}

export default function StudentDetailScreen() {
  const params = useLocalSearchParams<{ id: string }>();
  const id = typeof params.id === 'string' && !params.id.includes('/') ? params.id : '';
  const { colors } = useTheme();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ id: string; attempt: number; student: StudentDetail | null; error: boolean } | null>(null);
  const current = result?.id === id && result.attempt === attempt ? result : null;
  const student = current?.student;
  const loading = Boolean(id && !current);
  const goBack = () => router.canGoBack() ? router.back() : router.replace('/admin/manage-students');

  useEffect(() => {
    if (!id) return;
    let active = true;
    getDocFromServer(doc(db, 'users', id)).then((snapshot) => {
      if (!active) return;
      const data = snapshot.data();
      const student = data && isStudentDirectoryProfile(data) ? {
        uid: snapshot.id,
        displayName: data.displayName || data.display_name || data.email || 'Aluno sem nome',
        email: data.email || '',
        phoneNumber: data.phoneNumber || data.phone_number,
        photoUrl: data.photoUrl || data.photo_url,
        assinatura: isEnabledProfileFlag(data.assinatura),
        acessoSuspenso: isEnabledProfileFlag(data.acessoSuspenso),
        tipoDeAssinatura: data.tipoDeAssinatura,
        objetivoNoApp: data.objetivoNoApp,
        experiencia: data.experiencia || data.expericencia,
        limitacao: data.limitacao,
        peso: data.peso,
        altura: data.altura,
        birthday: data.birthday,
      } : null;
      setResult({ id, attempt, student, error: false });
    }).catch(() => {
      if (active) setResult({ id, attempt, student: null, error: true });
    });
    return () => { active = false; };
  }, [attempt, id]);

  if (loading) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
        <Loading />
      </SafeAreaView>
    );
  }

  if (!student) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={styles.header}>
          <TouchableOpacity accessibilityLabel="Voltar" onPress={goBack}>
            <Ionicons name="arrow-back" size={24} color={colors.text} />
          </TouchableOpacity>
        </View>
        <View style={styles.errorContainer}>
          <Text style={[styles.errorText, { color: colors.textSecondary }]}>
            {current?.error ? 'Não foi possível abrir a ficha do aluno.' : 'Aluno não encontrado'}
          </Text>
          {current?.error && <Button title="Tentar novamente" onPress={() => setAttempt((value) => value + 1)} />}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityLabel="Voltar" onPress={goBack}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.title, { color: colors.text }]}>
          Detalhes do Aluno
        </Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.profileSection}>
          <Avatar source={student.photoUrl} name={student.displayName} size="xlarge" />
          <Text style={[styles.studentName, { color: colors.text }]}>
            {student.displayName}
          </Text>
          <Text style={[styles.studentEmail, { color: colors.textSecondary }]}>
            {student.email}
          </Text>
          <Text style={{ color: student.acessoSuspenso ? colors.error : colors.success }}>
            {student.acessoSuspenso ? 'Acesso suspenso' : 'Acesso ativo'}
          </Text>
          <View style={[
            styles.statusBadge,
            { backgroundColor: student.assinatura ? `${colors.success}20` : `${colors.error}20` }
          ]}>
            <Text style={[
              styles.statusText,
              { color: student.assinatura ? colors.success : colors.error }
            ]}>
              {student.assinatura ? 'Assinatura Ativa' : 'Sem Assinatura'}
            </Text>
          </View>
        </View>

        <View style={styles.actionsRow}>
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: colors.primary }]}
            onPress={() => router.push(`/workout/create?studentId=${id}`)}
          >
            <Ionicons name="barbell" size={22} color="#fff" />
            <Text style={styles.actionBtnText}>Criar Treino</Text>
          </TouchableOpacity>
          
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: colors.secondary }]}
            onPress={() => router.push(`/evaluations/create?studentId=${id}`)}
          >
            <Ionicons name="clipboard" size={22} color="#fff" />
            <Text style={styles.actionBtnText}>Nova Avaliação</Text>
          </TouchableOpacity>
          
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: colors.accent1 || colors.tertiary }]}
            onPress={() => router.push({ pathname: '/chat/[id]', params: { id: student.uid, target: 'contact', name: student.displayName || 'Aluno' } })}
          >
            <Ionicons name="chatbubbles" size={22} color="#fff" />
            <Text style={styles.actionBtnText}>Mensagem</Text>
          </TouchableOpacity>
        </View>

        <Card style={styles.infoCard}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Informações Pessoais
          </Text>

          {student.phoneNumber && (
            <View style={styles.infoRow}>
              <Ionicons name="call-outline" size={20} color={colors.textSecondary} />
              <Text style={[styles.infoText, { color: colors.text }]}>
                {student.phoneNumber}
              </Text>
            </View>
          )}

          {student.birthday && (
            <View style={styles.infoRow}>
              <Ionicons name="calendar-outline" size={20} color={colors.textSecondary} />
              <Text style={[styles.infoText, { color: colors.text }]}>
                {student.birthday}
              </Text>
            </View>
          )}

          <View style={styles.measurementsRow}>
            {student.peso && (
              <View style={[styles.measurementItem, { backgroundColor: colors.surface }]}>
                <Text style={[styles.measurementValue, { color: colors.primary }]}>
                  {student.peso}
                </Text>
                <Text style={[styles.measurementLabel, { color: colors.textSecondary }]}>
                  Peso (kg)
                </Text>
              </View>
            )}
            {student.altura && (
              <View style={[styles.measurementItem, { backgroundColor: colors.surface }]}>
                <Text style={[styles.measurementValue, { color: colors.primary }]}>
                  {student.altura}
                </Text>
                <Text style={[styles.measurementLabel, { color: colors.textSecondary }]}>
                  Altura (cm)
                </Text>
              </View>
            )}
          </View>
        </Card>

        {student.objetivoNoApp && (
          <Card style={styles.infoCard}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Objetivo
            </Text>
            <Text style={[styles.infoText, { color: colors.textSecondary }]}>
              {student.objetivoNoApp}
            </Text>
          </Card>
        )}

        {student.experiencia && (
          <Card style={styles.infoCard}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Experiência
            </Text>
            <Text style={[styles.infoText, { color: colors.textSecondary }]}>
              {student.experiencia}
            </Text>
          </Card>
        )}

        {student.limitacao && (
          <Card style={styles.infoCard}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              Limitações / Restrições
            </Text>
            <Text style={[styles.infoText, { color: colors.textSecondary }]}>
              {student.limitacao}
            </Text>
          </Card>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: spacing.base,
  },
  title: {
    fontSize: 18,
    fontWeight: '600',
  },
  content: {
    padding: spacing.base,
    paddingBottom: spacing['4xl'],
  },
  errorContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorText: {
    fontSize: 16,
  },
  profileSection: {
    alignItems: 'center',
    marginBottom: spacing.xl,
  },
  studentName: {
    fontSize: 24,
    fontWeight: 'bold',
    marginTop: spacing.md,
  },
  studentEmail: {
    fontSize: 14,
    marginTop: spacing.xs,
  },
  statusBadge: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: borderRadius.full,
    marginTop: spacing.sm,
  },
  statusText: {
    fontSize: 14,
    fontWeight: '500',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.xl,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'column',
    alignItems: 'center',
    padding: spacing.md,
    borderRadius: borderRadius.md,
    gap: spacing.xs,
  },
  actionBtnText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '500',
    textAlign: 'center',
  },
  infoCard: {
    marginBottom: spacing.md,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: spacing.md,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  infoText: {
    fontSize: 14,
    lineHeight: 22,
  },
  measurementsRow: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.md,
  },
  measurementItem: {
    flex: 1,
    alignItems: 'center',
    padding: spacing.md,
    borderRadius: borderRadius.md,
  },
  measurementValue: {
    fontSize: 24,
    fontWeight: 'bold',
  },
  measurementLabel: {
    fontSize: 12,
    marginTop: spacing.xs,
  },
});
