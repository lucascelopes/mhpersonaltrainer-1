import React from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { showAlert } from '@utils/alert';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useTheme } from '../../src/hooks/useTheme';
import { useAdminDashboardData } from '../../src/hooks/useAdminDashboardData';
import { directoryProfileLabels } from '../../src/utils/profileRole';
import type { AdminUserSummary } from '../../src/services/firestoreService';
import { Card, Button } from '../../src/components/common';
import { spacing, borderRadius } from '../../src/theme';

export default function AdminDashboardScreen() {
  const { colors } = useTheme();
  const { overview, loading, error, refresh } = useAdminDashboardData(true);

  const handleRecentUserPress = (user: AdminUserSummary) => {
    if (user.role === 'aluno') {
      router.push({ pathname: '/admin/student/[id]', params: { id: user.id } });
      return;
    }

    if (user.role === 'personal') {
      const codigoPersonal = String(user.codigoPersonal || '').trim();
      router.push(
        codigoPersonal
          ? ({
              pathname: '/personal/profile',
              params: { code: codigoPersonal },
            } as any)
          : ({
              pathname: '/personal/profile',
              params: { uid: user.id },
            } as any)
      );
      return;
    }

    showAlert(
      'Perfil indisponível',
      'Consulte este cadastro na lista de usuários.'
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityLabel="Voltar" onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)')}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.title, { color: colors.text }]}>Painel administrativo</Text>
        <TouchableOpacity accessibilityLabel="Atualizar painel" onPress={refresh} disabled={loading}>
          <Ionicons name="refresh" size={22} color={colors.primary} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {loading && !overview && (
          <Text accessibilityLiveRegion="polite" style={{ color: colors.textSecondary, marginBottom: spacing.md }}>Consultando resumo…</Text>
        )}
        {error ? (
          <Card style={[styles.errorCard, { backgroundColor: colors.error + '15' }]}>
            <Text accessibilityRole="alert" style={[styles.errorText, { color: colors.error }]}>
              {error}{overview ? ' Exibindo o último resumo confirmado.' : ''}
            </Text>
            <Button title="Tentar novamente" variant="outline" onPress={refresh} disabled={loading} />
          </Card>
        ) : null}

        {overview && (
          <View style={styles.summaryGrid}>
            <Card style={[styles.summaryCard, { borderLeftColor: colors.primary }]}>
              <Text style={[styles.summaryValue, { color: colors.primary }]}>
                {overview.totalUsers}
              </Text>
              <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Usuários</Text>
            </Card>
            <Card style={[styles.summaryCard, { borderLeftColor: colors.warning }]}>
              <Text style={[styles.summaryValue, { color: colors.warning }]}>
                {overview.totalAdmins}
              </Text>
              <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Admins</Text>
            </Card>
            <Card style={[styles.summaryCard, { borderLeftColor: colors.success }]}>
              <Text style={[styles.summaryValue, { color: colors.success }]}>
                {overview.totalPersonals}
              </Text>
              <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Personals</Text>
            </Card>
            <Card style={[styles.summaryCard, { borderLeftColor: colors.secondary }]}>
              <Text style={[styles.summaryValue, { color: colors.secondary }]}>
                {overview.totalAlunos}
              </Text>
              <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Alunos</Text>
            </Card>
            <Card style={[styles.summaryCard, { borderLeftColor: colors.accent1 }]}>
              <Text style={[styles.summaryValue, { color: colors.accent1 }]}>
                {overview.totalAcademies}
              </Text>
              <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Academias</Text>
            </Card>
          </View>
        )}

        <View style={styles.actionsRow}>
          <Button
            title="Todos os usuários"
            onPress={() => router.push('/admin/users')}
            variant="primary"
            fullWidth
          />
          <Button
            title="Gerenciar alunos"
            onPress={() => router.push('/admin/manage-students')}
            variant="outline"
            fullWidth
          />
        </View>

        <View style={styles.secondaryActions}>
          <Button title="Avaliações" onPress={() => router.push('/evaluations')} variant="outline" style={styles.quickAction} />
          <Button title="Agenda" onPress={() => router.push('/schedule')} variant="outline" style={styles.quickAction} />
          <Button title="Mensagens" onPress={() => router.push('/(tabs)/chat')} variant="outline" style={styles.quickAction} />
          <Button title="Notificações" onPress={() => router.push('/notifications')} variant="outline" style={styles.quickAction} />
        </View>

        {overview && <Text style={[styles.sectionTitle, { color: colors.text }]}>Usuários recentes</Text>}
        {overview?.recentUsers.length ? (
          overview.recentUsers.map((user) => (
            <Card
              key={user.id}
              style={styles.recentCard}
              onPress={() => handleRecentUserPress(user)}
            >
              <View style={styles.recentRow}>
                <View style={styles.recentInfo}>
                  <Text style={[styles.recentName, { color: colors.text }]}>
                    {user.name}
                  </Text>
                  <Text style={[styles.recentEmail, { color: colors.textSecondary }]}>
                    {user.email}
                  </Text>
                </View>
                <View style={styles.recentMeta}>
                  <View style={[styles.roleBadge, { backgroundColor: colors.surface }]}>
                    <Text style={[styles.roleText, { color: colors.textSecondary }]}>
                      {directoryProfileLabels[user.role]}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
                </View>
              </View>
            </Card>
          ))
        ) : overview ? (
          <Card style={styles.emptyCard}>
            <Ionicons name="people-outline" size={40} color={colors.textSecondary} />
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
              Nenhum usuario encontrado.
            </Text>
          </Card>
        ) : null}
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
    alignItems: 'center',
    justifyContent: 'space-between',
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
  errorCard: {
    marginBottom: spacing.md,
  },
  errorText: {
    fontSize: 14,
  },
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  summaryCard: {
    width: '48%',
    borderLeftWidth: 4,
  },
  summaryValue: {
    fontSize: 28,
    fontWeight: '700',
  },
  summaryLabel: {
    fontSize: 12,
    marginTop: spacing.xs,
  },
  actionsRow: {
    gap: spacing.sm,
    marginBottom: spacing.xl,
  },
  secondaryActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.xl,
  },
  quickAction: {
    flexBasis: '44%',
    flexGrow: 1,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: spacing.md,
  },
  recentCard: {
    marginBottom: spacing.sm,
  },
  recentRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  recentInfo: {
    flex: 1,
    paddingRight: spacing.sm,
  },
  recentName: {
    fontSize: 15,
    fontWeight: '600',
  },
  recentEmail: {
    fontSize: 12,
    marginTop: spacing.xs,
  },
  roleBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: borderRadius.full,
  },
  recentMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  roleText: {
    fontSize: 12,
    textTransform: 'capitalize',
  },
  emptyCard: {
    alignItems: 'center',
    gap: spacing.sm,
  },
  emptyText: {
    fontSize: 14,
  },
});
