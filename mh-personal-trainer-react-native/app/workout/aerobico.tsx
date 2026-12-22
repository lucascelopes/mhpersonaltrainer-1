import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useTheme } from '../../src/hooks/useTheme';
import { useResponsive } from '../../src/hooks/useResponsive';
import { useAuthStore } from '../../src/store/authStore';
import { firestoreService, Aluno } from '../../src/services/firestoreService';
import { useAerobicWorkoutList } from '../../src/hooks/useAerobicWorkoutList';
import { AerobicWorkout } from '../../src/types/workout';
import { Button, SearchableSelect } from '../../src/components/common';

export default function AerobicoScreen() {
  const { colors, spacing, borderRadius, typography } = useTheme();
  const { padding } = useResponsive();
  const { role, user } = useAuthStore();
  const [students, setStudents] = useState<Aluno[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const isPersonal = role === 'personal' || role === 'professor';
  const targetUserId = isPersonal ? selectedStudentId : user?.uid;
  const { workouts, loading, refreshing, error, retry } = useAerobicWorkoutList(user?.uid, targetUserId);
  const emptyMessage = !targetUserId ? 'Selecione um aluno para ver as rotinas.'
    : error === 'access' ? 'Você não tem acesso às rotinas de cárdio.'
    : error ? 'Não foi possível consultar as rotinas de cárdio.'
    : loading || refreshing ? 'Buscando rotinas…' : 'Nenhum treino aeróbico encontrado';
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
      if (!selectedStudentId && alunos.length > 0) {
        setSelectedStudentId(alunos[0].id);
      }
    };
    loadStudents();
  }, [isPersonal, user?.uid, selectedStudentId]);

  const renderCard = ({ item }: { item: AerobicWorkout }) => {
    const treinos = item.treinos?.length
      ? item.treinos
      : item.treino
      ? [item.treino]
      : [];
    const title = treinos[0] || 'Treino aeróbico';
    return (
      <TouchableOpacity
        style={[
          styles.card,
          {
            backgroundColor: colors.secondaryBackground,
            borderRadius: borderRadius.lg,
            padding: spacing.md,
            marginBottom: spacing.sm,
          },
        ]}
        onPress={() =>
          isPersonal
            ? router.push(
                `/workout/aerobico-create?studentId=${selectedStudentId ?? ''}&workoutId=${item.id}`
              )
            : router.push({ pathname: '/workout/aerobico-detail', params: { id: item.id } })
        }
        activeOpacity={0.8}
      >
        <View style={styles.cardHeader}>
          <Ionicons name="bicycle-outline" size={22} color={colors.success} />
          <Text style={[{ color: colors.primaryText }, typography.titleSmall]} numberOfLines={1}>
            {title}
          </Text>
        </View>
        {treinos.length > 1 && (
          <Text style={[styles.cardLine, { color: colors.secondaryText }, typography.bodySmall]}>
            {treinos.length} atividades
          </Text>
        )}
        {item.aquecimento ? (
          <Text style={[styles.cardLine, { color: colors.secondaryText }, typography.bodySmall]}>
            Aquecimento: {item.aquecimento}
          </Text>
        ) : null}
        {item.voltaacalma ? (
          <Text style={[styles.cardLine, { color: colors.secondaryText }, typography.bodySmall]}>
            Volta a calma: {item.voltaacalma}
          </Text>
        ) : null}
        {item.observacoes ? (
          <Text style={[styles.cardLine, { color: colors.secondaryText }, typography.bodySmall]}>
            Observações: {item.observacoes}
          </Text>
        ) : null}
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
      <SafeAreaView style={styles.safeArea}>
        <View style={[styles.header, { paddingHorizontal: padding, paddingVertical: spacing.md }]}>
          <Text style={[{ color: colors.primaryText }, typography.headlineLarge]}>
            Treinos aeróbicos
          </Text>
          {isPersonal && (
            <TouchableOpacity
              accessibilityLabel="Criar rotina de cárdio"
              style={[styles.addButton, { backgroundColor: colors.primary, borderRadius: borderRadius.full }]}
              onPress={() => router.push(`/workout/aerobico-create?studentId=${selectedStudentId ?? ''}`)}
            >
              <Ionicons name="add" size={22} color={colors.info} />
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

        <FlatList
          data={workouts}
          renderItem={renderCard}
          keyExtractor={(item) => item.id}
          contentContainerStyle={[styles.listContent, { padding }]}
          refreshing={refreshing}
          onRefresh={targetUserId ? retry : undefined}
          ListHeaderComponent={error === 'unavailable' && workouts.length > 0 ? (
            <View style={{ gap: spacing.sm, marginBottom: spacing.md }}>
              <Text accessibilityRole="alert" style={[{ color: colors.secondaryText }, typography.bodySmall]}>
                Não foi possível atualizar o cárdio. Exibindo as últimas rotinas disponíveis.
              </Text>
              <Button title="Tentar novamente" onPress={retry} variant="outline" />
            </View>
          ) : null}
          ListEmptyComponent={
            <View style={[styles.emptyContainer, { paddingVertical: spacing['4xl'] }]}>
              <Ionicons name="bicycle-outline" size={64} color={colors.secondaryText} />
              <Text
                style={[
                  { color: colors.secondaryText, marginTop: spacing.md },
                  typography.bodyLarge,
                ]}
              >
                {emptyMessage}
              </Text>
              {error === 'unavailable' && <Button title="Tentar novamente" onPress={retry} variant="outline" />}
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
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  addButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectorContainer: {
    paddingVertical: 8,
  },
  listContent: {
    flexGrow: 1,
  },
  card: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
  },
  cardLine: {
    marginTop: 4,
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
