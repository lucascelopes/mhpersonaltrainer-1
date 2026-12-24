import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  FlatList,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useAdminDashboardData } from '../../src/hooks/useAdminDashboardData';
import type { AdminUserSummary } from '../../src/services/firestoreService';
import { directoryProfileLabels, type DirectoryProfileRole } from '../../src/utils/profileRole';
import { Button, Card } from '../../src/components/common';
import { useTheme } from '../../src/hooks/useTheme';
import { spacing, borderRadius } from '../../src/theme';

type RoleFilter = 'all' | DirectoryProfileRole;

const filters: RoleFilter[] = ['all', 'admin', 'personal', 'aluno', 'academy'];
const normalizeSearch = (value: string) =>
  value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export default function AdminUsersScreen() {
  const { colors } = useTheme();
  const { overview, loading, error, refresh } = useAdminDashboardData();
  const [queryText, setQueryText] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');

  const filteredUsers = useMemo(() => {
    const term = normalizeSearch(queryText);
    return (overview?.users ?? []).filter((user) =>
      (roleFilter === 'all' || user.role === roleFilter) &&
      normalizeSearch(`${user.name} ${user.email} ${user.codigoPersonal ?? ''}`).includes(term),
    );
  }, [overview, queryText, roleFilter]);

  const handleViewProfile = (item: AdminUserSummary) => {
    if (item.role === 'aluno') {
      router.push({ pathname: '/admin/student/[id]', params: { id: item.id } });
      return;
    }

    if (item.role === 'personal') {
      const codigoPersonal = String(item.codigoPersonal || '').trim();
      router.push(
        codigoPersonal
          ? ({
              pathname: '/personal/profile',
              params: { code: codigoPersonal },
            } as any)
          : ({
              pathname: '/personal/profile',
              params: { uid: item.id },
            } as any)
      );
      return;
    }

  };

  const renderUser = ({ item }: { item: AdminUserSummary }) => {
    const canOpenProfile = item.role === 'aluno' || item.role === 'personal';
    return (
      <Card style={styles.userCard} onPress={canOpenProfile ? () => handleViewProfile(item) : undefined}>
        <View style={styles.userRow}>
          <View style={styles.userInfo}>
            <Text style={[styles.userName, { color: colors.text }]}>{item.name}</Text>
            <Text style={[styles.userEmail, { color: colors.textSecondary }]}>{item.email}</Text>
          </View>
          <View style={styles.badges}>
            <View style={[styles.badge, { backgroundColor: colors.surface }]}>
              <Text style={[styles.badgeText, { color: colors.textSecondary }]}>{directoryProfileLabels[item.role]}</Text>
            </View>
            {item.acessoSuspenso && (
              <View style={[styles.badge, { backgroundColor: colors.error + '20' }]}>
                <Text style={[styles.badgeText, { color: colors.error }]}>Acesso suspenso</Text>
              </View>
            )}
          </View>
        </View>
        {canOpenProfile && (
          <View style={styles.profileActionRow}>
            <Ionicons name="open-outline" size={14} color={colors.primary} />
            <Text style={[styles.profileActionText, { color: colors.primary }]}>Ver perfil</Text>
          </View>
        )}
      </Card>
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityLabel="Voltar" onPress={() => router.canGoBack() ? router.back() : router.replace('/admin')}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.title, { color: colors.text }]}>Todos os usuários</Text>
        <TouchableOpacity accessibilityLabel="Atualizar usuários" onPress={refresh} disabled={loading}>
          <Ionicons name="refresh" size={22} color={colors.primary} />
        </TouchableOpacity>
      </View>

      <View style={styles.searchContainer}>
        <View style={[styles.searchBox, { backgroundColor: colors.surface }]}>
          <Ionicons name="search" size={18} color={colors.textSecondary} />
          <TextInput
            style={[styles.searchInput, { color: colors.text }]}
            accessibilityLabel="Buscar usuários"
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

      <View style={styles.filtersRow}>
        {filters.map((filter) => (
          <TouchableOpacity
            key={filter}
            style={[
              styles.filterChip,
              {
                backgroundColor: roleFilter === filter ? colors.primary : colors.surface,
              },
            ]}
            onPress={() => setRoleFilter(filter)}
          >
            <Text
              style={[
                styles.filterText,
                { color: roleFilter === filter ? '#fff' : colors.textSecondary },
              ]}
            >
              {filter === 'all' ? 'Todos' : directoryProfileLabels[filter]}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <FlatList
        data={filteredUsers}
        renderItem={renderUser}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={error ? (
          <View style={{ gap: spacing.sm, marginBottom: spacing.md }}>
            <Text accessibilityRole="alert" style={{ color: colors.error }}>
              {error}{overview ? ' Exibindo a última lista confirmada.' : ''}
            </Text>
            <Button title="Tentar novamente" onPress={refresh} variant="outline" disabled={loading} />
          </View>
        ) : null}
        ListEmptyComponent={loading && !overview ? (
          <View style={styles.emptyContainer}>
            <Text accessibilityLiveRegion="polite" style={[styles.emptyText, { color: colors.textSecondary }]}>Buscando usuários…</Text>
          </View>
        ) : overview ? (
          <View style={styles.emptyContainer}>
            <Ionicons name="people-outline" size={56} color={colors.textSecondary} />
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>Nenhum usuário encontrado.</Text>
          </View>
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
  filtersRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingHorizontal: spacing.base,
    marginBottom: spacing.base,
  },
  filterChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: borderRadius.full,
  },
  filterText: {
    fontSize: 12,
    textTransform: 'capitalize',
  },
  list: {
    padding: spacing.base,
    paddingBottom: spacing['4xl'],
    gap: spacing.sm,
  },
  userCard: {
    marginBottom: spacing.sm,
  },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  userInfo: {
    flex: 1,
  },
  userName: {
    fontSize: 15,
    fontWeight: '600',
  },
  userEmail: {
    fontSize: 12,
    marginTop: spacing.xs,
  },
  badges: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  profileActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: spacing.xs,
    marginTop: spacing.md,
  },
  profileActionText: {
    fontSize: 12,
    fontWeight: '600',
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
