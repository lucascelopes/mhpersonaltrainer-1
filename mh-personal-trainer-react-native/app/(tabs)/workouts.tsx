import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../../src/hooks/useTheme';
import { useAuthStore } from '../../src/store/authStore';
import { useResponsive } from '../../src/hooks/useResponsive';
import { useAerobicWorkoutList } from '../../src/hooks/useAerobicWorkoutList';
import { fetchUserWorkouts } from '../../src/services/workouts';
import { firestoreService, Aluno } from '../../src/services/firestoreService';
import { AerobicWorkout, UserWorkout } from '../../src/types/workout';
import { Button, SearchableSelect } from '../../src/components/common';

export default function WorkoutsScreen() {
  const { colors, spacing, borderRadius, typography } = useTheme();
  const { role, user } = useAuthStore();
  const { isDesktop, padding, columns } = useResponsive();
  const { studentId } = useLocalSearchParams<{ studentId?: string }>();
  const [workouts, setWorkouts] = useState<UserWorkout[]>([]);
  const [students, setStudents] = useState<Aluno[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const isPersonal = role === 'personal' || role === 'professor';
  const isAdmin = role === 'admin';
  const targetUserId = isPersonal ? selectedStudentId : user?.uid;
  const aerobic = useAerobicWorkoutList(user?.uid, targetUserId);
  const studentOptions = students.map((student) => ({
    id: student.id,
    label: student.nome,
    description: student.email,
  }));

  useEffect(() => {
    if (!isPersonal || !user?.uid) return;
    const loadStudents = async () => {
      const alunos = await firestoreService.getAlunosDoPersonal(user.uid);
      setStudents(alunos);
      if (!selectedStudentId && !studentId && alunos.length > 0) {
        setSelectedStudentId(alunos[0].id);
      }
    };
    loadStudents();
  }, [isPersonal, user?.uid, selectedStudentId, studentId]);

  useEffect(() => {
    if (studentId) {
      setSelectedStudentId(studentId);
    }
  }, [studentId]);

  const loadWorkouts = useCallback(
    async (mode: 'initial' | 'refresh' | 'silent' = 'silent') => {
      if (!targetUserId) {
        setWorkouts([]);
        setLoading(false);
        setRefreshing(false);
        return;
      }
      if (mode === 'initial') {
        setLoading(true);
      } else if (mode === 'refresh') {
        setRefreshing(true);
      }
      try {
        const result = await fetchUserWorkouts(targetUserId, false);
        setWorkouts(result.data || []);
      } finally {
        if (mode === 'initial') {
          setLoading(false);
        } else if (mode === 'refresh') {
          setRefreshing(false);
        }
      }
    },
    [targetUserId]
  );

  useEffect(() => {
    loadWorkouts('initial');
  }, [loadWorkouts]);

  useFocusEffect(
    useCallback(() => {
      loadWorkouts('silent');
    }, [loadWorkouts])
  );

  const listTitle = isPersonal
    ? 'Treinos do aluno'
    : isAdmin
    ? 'Treinos (admin)'
    : 'Meus treinos';

  const isCompletedToday = (workout: UserWorkout) => {
    if (!workout.lastCompletedAt) return false;
    const completed = new Date(workout.lastCompletedAt);
    const today = new Date();
    return (
      completed.getFullYear() === today.getFullYear() &&
      completed.getMonth() === today.getMonth() &&
      completed.getDate() === today.getDate()
    );
  };

  type WorkoutListItem =
    | { kind: 'strength'; data: UserWorkout }
    | { kind: 'aerobic'; data: AerobicWorkout };

  const listItems: WorkoutListItem[] = [
    ...workouts.map((item) => ({ kind: 'strength', data: item } as WorkoutListItem)),
    ...aerobic.workouts.map((item) => ({ kind: 'aerobic', data: item } as WorkoutListItem)),
  ].sort((a, b) => {
    const aName =
      a.kind === 'strength'
        ? a.data.nomeDoTreino
        : (a.data.treinos?.[0] || a.data.treino || 'Treino aeróbico');
    const bName =
      b.kind === 'strength'
        ? b.data.nomeDoTreino
        : (b.data.treinos?.[0] || b.data.treino || 'Treino aeróbico');
    return aName.localeCompare(bName, 'pt-BR');
  });

  const renderWorkoutCard = ({ item }: { item: UserWorkout }) => {
    const completedToday = isCompletedToday(item);
    return (
      <TouchableOpacity
        style={[
          styles.workoutCard,
          {
            backgroundColor: colors.secondaryBackground,
            borderRadius: borderRadius.lg,
            padding: spacing.md,
            marginBottom: spacing.sm,
            width: isDesktop ? `${100 / columns - 2}%` : '100%',
          },
        ]}
        onPress={() => router.push(`/workout/${item.id}?studentId=${targetUserId ?? ''}`)}
      >
        <View style={[styles.workoutHeader, { marginBottom: spacing.md }]}>
          <View
            style={[
              styles.categoryBadge,
              {
                backgroundColor: colors.primary + '20',
                borderRadius: borderRadius.md,
              },
            ]}
          >
            <Ionicons name="barbell" size={20} color={colors.primary} />
          </View>
          {completedToday && (
            <View style={[styles.statusBadge, { backgroundColor: colors.success + '20', borderRadius: borderRadius.full }]}>
              <Ionicons name="checkmark" size={16} color={colors.success} />
              <Text style={[styles.statusText, { color: colors.success }]}>Concluido hoje</Text>
            </View>
          )}
        </View>
        <Text style={[{ color: colors.primaryText, marginBottom: spacing.xs }, typography.titleMedium]}>
          {item.nomeDoTreino}
        </Text>
        <Text style={[{ color: colors.secondaryText, marginBottom: spacing.md }, typography.bodyMedium]}>
          {item.obsInstrucao || 'Treino personalizado'}
        </Text>
        <View style={[styles.workoutMeta, { gap: spacing.lg }]}>
          <View style={[styles.metaItem, { gap: spacing.xs }]}>
            <Ionicons name="list-outline" size={16} color={colors.secondaryText} />
            <Text style={[{ color: colors.secondaryText }, typography.labelSmall]}>
              {item.treino?.length || 0} exercícios
            </Text>
          </View>
          <View style={[styles.metaItem, { gap: spacing.xs }]}>
            <Ionicons name="time-outline" size={16} color={colors.secondaryText} />
            <Text style={[{ color: colors.secondaryText }, typography.labelSmall]}>
              {item.intervalo?.length ? `${item.intervalo.length * 2} min` : 'Tempo livre'}
            </Text>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  const renderAerobicCard = ({ item }: { item: AerobicWorkout }) => {
    const treinos = item.treinos?.length
      ? item.treinos
      : item.treino
      ? [item.treino]
      : [];
    return (
      <TouchableOpacity
        style={[
          styles.workoutCard,
          {
            backgroundColor: colors.secondaryBackground,
            borderRadius: borderRadius.lg,
            padding: spacing.md,
            marginBottom: spacing.sm,
            width: isDesktop ? `${100 / columns - 2}%` : '100%',
          },
        ]}
        onPress={() =>
          router.push(
            `/workout/aerobico-detail?id=${item.id}&studentId=${targetUserId ?? ''}`
          )
        }
      >
        <View style={[styles.workoutHeader, { marginBottom: spacing.md }]}>
          <View
            style={[
              styles.categoryBadge,
              {
                backgroundColor: colors.success + '20',
                borderRadius: borderRadius.md,
              },
            ]}
          >
            <Ionicons name="bicycle-outline" size={20} color={colors.success} />
          </View>
        </View>
        <Text style={[{ color: colors.primaryText, marginBottom: spacing.xs }, typography.titleMedium]}>
          {treinos[0] || 'Treino aeróbico'}
        </Text>
        <Text style={[{ color: colors.secondaryText, marginBottom: spacing.md }, typography.bodyMedium]}>
          {item.observacoes || item.aquecimento || 'Treino aeróbico'}
        </Text>
        <View style={[styles.workoutMeta, { gap: spacing.lg }]}>
          <View style={[styles.metaItem, { gap: spacing.xs }]}>
            <Ionicons name="list-outline" size={16} color={colors.secondaryText} />
            <Text style={[{ color: colors.secondaryText }, typography.labelSmall]}>
              {treinos.length} atividade(s)
            </Text>
          </View>
          {item.aquecimento ? (
            <View style={[styles.metaItem, { gap: spacing.xs }]}>
              <Ionicons name="flame-outline" size={16} color={colors.secondaryText} />
              <Text style={[{ color: colors.secondaryText }, typography.labelSmall]}>
                Aquecimento
              </Text>
            </View>
          ) : null}
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <LinearGradient
      colors={[colors.primaryBackground, colors.alternate]}
      start={{ x: 0.87, y: 0 }}
      end={{ x: 0.13, y: 1 }}
      style={styles.container}
    >
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <View style={[styles.header, { paddingHorizontal: padding, paddingVertical: spacing.md }]}>
          <Text style={[{ color: colors.primaryText }, typography.headlineLarge]}>
            {listTitle}
          </Text>
          {isPersonal && (
            <TouchableOpacity
              style={[styles.addButton, { backgroundColor: colors.primary, borderRadius: borderRadius.full }]}
              onPress={() => router.push(`/workout/create?studentId=${selectedStudentId ?? ''}`)}
            >
              <Ionicons name="add" size={24} color={colors.info} />
            </TouchableOpacity>
          )}
        </View>

        {isPersonal && students.length > 0 && (
          <View style={[styles.selectorContainer, { paddingHorizontal: padding }]}>
            <SearchableSelect
              label="Aluno"
              placeholder="Selecione um aluno"
              options={studentOptions}
              value={selectedStudentId}
              onChange={setSelectedStudentId}
            />
          </View>
        )}

        {isPersonal && (
          <View style={[styles.quickActions, { paddingHorizontal: padding, gap: spacing.sm }]}>
            <TouchableOpacity
              style={[styles.quickActionChip, { backgroundColor: colors.secondaryBackground }]}
              onPress={() => router.push('/workout/categories')}
            >
              <Ionicons name="grid-outline" size={18} color={colors.primary} />
              <Text style={[styles.quickActionText, { color: colors.primaryText }]}>Categorias</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.quickActionChip, { backgroundColor: colors.secondaryBackground }]}
              onPress={() => router.push('/workout/aerobico')}
            >
              <Ionicons name="bicycle-outline" size={18} color={colors.success} />
              <Text style={[styles.quickActionText, { color: colors.primaryText }]}>Aeróbico</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.quickActionChip, { backgroundColor: colors.secondaryBackground }]}
              onPress={() => router.push('/workout/archived')}
            >
              <Ionicons name="archive-outline" size={18} color={colors.warning} />
              <Text style={[styles.quickActionText, { color: colors.primaryText }]}>Arquivados</Text>
            </TouchableOpacity>
          </View>
        )}

        <FlatList
          data={listItems}
          renderItem={({ item }) =>
            item.kind === 'strength'
              ? renderWorkoutCard({ item: item.data })
              : renderAerobicCard({ item: item.data })
          }
          keyExtractor={(item) => `${item.kind}-${item.data.id}`}
          contentInsetAdjustmentBehavior="never"
          contentContainerStyle={[
            styles.listContent,
            {
              paddingHorizontal: padding,
              paddingTop: spacing.sm,
              paddingBottom: spacing['3xl'],
            },
          ]}
          numColumns={isDesktop ? columns : 1}
          key={isDesktop ? 'desktop' : 'mobile'}
          refreshing={refreshing || aerobic.refreshing}
          onRefresh={() => {
            if (targetUserId) aerobic.retry();
            void loadWorkouts('refresh');
          }}
          ListHeaderComponent={aerobic.error ? (
            <View style={{ gap: spacing.sm, marginBottom: spacing.md }}>
              <Text accessibilityRole="alert" style={[{ color: colors.secondaryText }, typography.bodySmall]}>
                {aerobic.error === 'access' ? 'Você não tem acesso às rotinas de cárdio.'
                  : aerobic.workouts.length ? 'Exibindo as últimas rotinas de cárdio disponíveis.'
                  : 'Não foi possível consultar as rotinas de cárdio.'}
              </Text>
              {aerobic.error === 'unavailable' && <Button title="Tentar novamente" onPress={aerobic.retry} variant="outline" />}
            </View>
          ) : null}
          ListEmptyComponent={
            <View style={[styles.emptyContainer, { paddingVertical: spacing['4xl'] }]}>
              <Ionicons name="barbell-outline" size={64} color={colors.secondaryText} />
              <Text style={[{ color: colors.secondaryText, marginTop: spacing.md, marginBottom: spacing.xl }, typography.bodyLarge]}>
                {loading || aerobic.loading || aerobic.refreshing ? 'Buscando treinos…'
                  : aerobic.error ? 'Nenhum treino de força encontrado' : 'Nenhum treino encontrado'}
              </Text>
              {isPersonal && (
                <TouchableOpacity
                  style={[
                    styles.createButton,
                    {
                      backgroundColor: colors.primary,
                      borderRadius: borderRadius.lg,
                      paddingHorizontal: spacing.xl,
                      paddingVertical: spacing.md,
                    },
                  ]}
                  onPress={() => router.push(`/workout/create?studentId=${selectedStudentId ?? ''}`)}
                >
                  <Text style={[{ color: colors.info }, typography.titleSmall]}>Criar treino</Text>
                </TouchableOpacity>
              )}
            </View>
          }
        />
      </SafeAreaView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  addButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectorContainer: {
    paddingVertical: 8,
  },
  quickActions: {
    flexDirection: 'row',
    marginBottom: 16,
  },
  quickActionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    gap: 6,
  },
  quickActionText: {
    fontSize: 13,
    fontWeight: '500',
  },
  listContent: {
    flexGrow: 1,
  },
  workoutCard: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 2,
  },
  workoutHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  categoryBadge: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '600',
  },
  workoutMeta: {
    flexDirection: 'row',
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  createButton: {},
});
