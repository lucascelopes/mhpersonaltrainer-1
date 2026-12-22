import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, TextInput, FlatList } from 'react-native';
import { showAlert } from '@utils/alert';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { collection, documentId, getDocsFromServer, orderBy, query, limit, startAfter, updateDoc, doc, type QueryConstraint } from 'firebase/firestore';
import { db, getFirebaseAuth } from '../../src/services/firebase';
import { Button, Card } from '../../src/components/common';
import { useAuthStore } from '../../src/store/authStore';
import { isEnabledProfileFlag, isStudentDirectoryProfile } from '../../src/utils/profileRole';
import { useTheme } from '../../src/hooks/useTheme';
import { spacing, borderRadius } from '../../src/theme';

interface StudentItem {
  id: string;
  name: string;
  email: string;
  codigoPersonal: string;
  assinatura: boolean;
  acessoSuspenso: boolean;
}

const PAGE_SIZE = 100;
const DIRECTORY_SYNC_TIMEOUT_MS = 8000;
const normalizeSearch = (value: string) =>
  value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export default function ManageStudentsScreen() {
  const { colors } = useTheme();
  const viewerId = useAuthStore((state) => state.user?.uid);
  const [loading, setLoading] = useState(true);
  const [firstPageLoaded, setFirstPageLoaded] = useState(false);
  const [students, setStudents] = useState<StudentItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [queryText, setQueryText] = useState('');
  const [error, setError] = useState<{ message: string; cursor?: string } | null>(null);
  const [updating, setUpdating] = useState(false);
  const queryPending = useRef(false);
  const statusPending = useRef(false);

  const loadStudents = useCallback(async (after?: string) => {
    if (queryPending.current || statusPending.current || !viewerId) return;
    queryPending.current = true;
    setLoading(true);
    setError(null);
    let cancelTimeout: (() => void) | undefined;
    try {
      const ref = collection(db, 'users');
      const constraints: QueryConstraint[] = [orderBy(documentId()), limit(PAGE_SIZE + 1)];
      if (after) constraints.push(startAfter(after));
      const snapshot = await Promise.race([
        getDocsFromServer(query(ref, ...constraints)),
        new Promise<never>((_, reject) => {
          const timer = setTimeout(() => reject(new Error('A consulta de alunos demorou.')), DIRECTORY_SYNC_TIMEOUT_MS);
          cancelTimeout = () => clearTimeout(timer);
        }),
      ]);
      const page = snapshot.docs.slice(0, PAGE_SIZE);
      const loaded = page.flatMap((entry): StudentItem[] => {
        const data = entry.data();
        if (!isStudentDirectoryProfile(data)) return [];

        const email = typeof data.email === 'string' ? data.email : '';
        return [{
          id: entry.id,
          name: data.displayName || data.display_name || email.split('@')[0] || 'Aluno sem nome',
          email,
          codigoPersonal: String(data.codigoPersonal ?? '').trim(),
          assinatura: isEnabledProfileFlag(data.assinatura),
          acessoSuspenso: isEnabledProfileFlag(data.acessoSuspenso),
        }];
      });
      setStudents((previous) => after ? [...previous, ...loaded] : loaded);
      setCursor(snapshot.docs.length > PAGE_SIZE ? page[PAGE_SIZE - 1].id : null);
      setFirstPageLoaded(true);
    } catch {
      setError({
        message: after ? 'Não foi possível carregar mais alunos.' : 'Não foi possível atualizar a lista de alunos.',
        cursor: after,
      });
    } finally {
      cancelTimeout?.();
      queryPending.current = false;
      setLoading(false);
    }
  }, [viewerId]);

  useEffect(() => {
    void loadStudents();
  }, [loadStudents]);

  const filteredStudents = useMemo(() => {
    const term = normalizeSearch(queryText);
    return students
      .filter((student) => normalizeSearch(`${student.name} ${student.email} ${student.codigoPersonal}`).includes(term))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [students, queryText]);

  const toggleSuspension = (student: StudentItem) => {
    const nextValue = !student.acessoSuspenso;
    showAlert(
      nextValue ? 'Suspender aluno' : 'Reativar aluno',
      `Deseja ${nextValue ? 'suspender' : 'reativar'} ${student.name}?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: nextValue ? 'Suspender' : 'Reativar',
          style: 'destructive',
          onPress: async () => {
            if (statusPending.current || queryPending.current || getFirebaseAuth().currentUser?.uid !== viewerId) return;
            statusPending.current = true;
            setUpdating(true);
            try {
              await updateDoc(doc(db, 'users', student.id), { acessoSuspenso: nextValue });
              setStudents((previous) => previous.map((item) =>
                item.id === student.id ? { ...item, acessoSuspenso: nextValue } : item
              ));
            } catch {
              showAlert('Erro', 'Não foi possível atualizar o acesso do aluno.');
            } finally {
              statusPending.current = false;
              setUpdating(false);
            }
          },
        },
      ]
    );
  };

  const renderStudent = ({ item }: { item: StudentItem }) => (
    <Card style={styles.studentCard}>
      <View style={styles.studentRow}>
        <View style={styles.studentInfo}>
          <Text style={[styles.studentName, { color: colors.text }]}>{item.name}</Text>
          <Text style={[styles.studentEmail, { color: colors.textSecondary }]}>{item.email}</Text>
          <Text style={[styles.studentCode, { color: colors.textSecondary }]}>
            Código: {item.codigoPersonal || '—'}
          </Text>
        </View>
        <View style={styles.badges}>
          <View style={[styles.badge, { backgroundColor: colors.surface }]}>
            <Text style={[styles.badgeText, { color: colors.textSecondary }]}>
              {item.assinatura ? 'Assinatura ativa' : 'Sem assinatura'}
            </Text>
          </View>
          <View style={[styles.badge, { backgroundColor: colors.surface }]}>
            <Text style={[styles.badgeText, { color: item.acessoSuspenso ? colors.error : colors.success }]}>
              {item.acessoSuspenso ? 'Acesso suspenso' : 'Acesso ativo'}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.actionsRow}>
        <TouchableOpacity
          style={[styles.actionBtn, { backgroundColor: colors.primary }]}
          onPress={() => router.push({ pathname: '/admin/student/[id]', params: { id: item.id } })}
        >
          <Ionicons name="person-outline" size={16} color="#fff" />
          <Text style={styles.actionText}>Ver perfil</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.actionBtn,
            { backgroundColor: item.acessoSuspenso ? colors.success : colors.error },
          ]}
          onPress={() => toggleSuspension(item)}
          disabled={loading || updating}
        >
          <Ionicons
            name={item.acessoSuspenso ? 'checkmark-circle' : 'pause-circle'}
            size={16}
            color="#fff"
          />
          <Text style={styles.actionText}>
            {item.acessoSuspenso ? 'Reativar' : 'Suspender'}
          </Text>
        </TouchableOpacity>
      </View>
    </Card>
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityLabel="Voltar" onPress={() => router.canGoBack() ? router.back() : router.replace('/admin')}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.title, { color: colors.text }]}>Gerenciamento de alunos</Text>
        <TouchableOpacity accessibilityLabel="Atualizar alunos" onPress={() => void loadStudents()} disabled={loading || updating}>
          <Ionicons name="refresh" size={22} color={colors.primary} />
        </TouchableOpacity>
      </View>

      <View style={styles.searchContainer}>
        <View style={[styles.searchBox, { backgroundColor: colors.surface }]}>
          <Ionicons name="search" size={18} color={colors.textSecondary} />
          <TextInput
            style={[styles.searchInput, { color: colors.text }]}
            accessibilityLabel="Buscar alunos"
            placeholder="Nome, e-mail ou código"
            placeholderTextColor={colors.textSecondary}
            value={queryText}
            onChangeText={setQueryText}
          />
          {queryText.length > 0 && (
            <TouchableOpacity accessibilityLabel="Limpar busca" onPress={() => setQueryText('')}>
              <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      <FlatList
        data={filteredStudents}
        renderItem={renderStudent}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={error ? (
          <View style={{ gap: spacing.sm, marginBottom: spacing.md }}>
            <Text accessibilityRole="alert" style={{ color: colors.error }}>{error.message}</Text>
            <Button title="Tentar novamente" variant="outline" onPress={() => void loadStudents(error.cursor)} disabled={loading || updating} />
          </View>
        ) : null}
        ListEmptyComponent={loading && !firstPageLoaded ? (
          <View style={styles.emptyContainer}>
            <Text accessibilityLiveRegion="polite" style={[styles.emptyText, { color: colors.textSecondary }]}>
              Buscando alunos…
            </Text>
          </View>
        ) : firstPageLoaded ? (
          <View style={styles.emptyContainer}>
            <Ionicons name="people-outline" size={56} color={colors.textSecondary} />
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
              {cursor ? 'Nenhum aluno encontrado nas páginas consultadas.' : 'Nenhum aluno encontrado.'}
            </Text>
          </View>
        ) : null}
        ListFooterComponent={cursor ? (
          <Button
            title={loading ? 'Buscando alunos…' : 'Carregar mais alunos'}
            onPress={() => void loadStudents(cursor)}
            disabled={loading || updating}
            variant="outline"
          />
        ) : null}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.base,
  },
  title: {
    fontSize: 18,
    fontWeight: '600',
  },
  searchContainer: {
    paddingHorizontal: spacing.base,
    marginBottom: spacing.sm,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.md,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
  },
  list: {
    padding: spacing.base,
    paddingBottom: spacing['4xl'],
  },
  studentCard: {
    marginBottom: spacing.md,
  },
  studentRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: spacing.md,
  },
  studentInfo: {
    flex: 1,
  },
  studentName: {
    fontSize: 15,
    fontWeight: '600',
  },
  studentEmail: {
    fontSize: 12,
    marginTop: spacing.xs,
  },
  studentCode: {
    fontSize: 12,
    marginTop: spacing.xs,
  },
  badges: {
    gap: spacing.xs,
    alignItems: 'flex-end',
  },
  badge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: borderRadius.full,
  },
  badgeText: {
    fontSize: 11,
    textTransform: 'capitalize',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: borderRadius.md,
  },
  actionText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  emptyText: {
    fontSize: 14,
    marginTop: spacing.md,
    textAlign: 'center',
  },
});
