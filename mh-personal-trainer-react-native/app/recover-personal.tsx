import { useState } from 'react';
import { View, Text, TextInput, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { showAlert } from '@utils/alert';
import { Button, Card } from '../src/components/common';
import { useTheme } from '../src/hooks/useTheme';
import { useAuthStore } from '../src/store/authStore';
import { claimPersonalInvite } from '../src/services/personalInvite';

export default function RecoverPersonalScreen() {
  const { colors } = useTheme();
  const { user, role, setUser } = useAuthStore();
  const [code, setCode] = useState('');
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    if (role !== 'aluno' || !user || !/^\d{1,10}$/.test(code.trim())) {
      showAlert('Código inválido', 'Digite o código numérico enviado pelo seu personal.'); return;
    }
    setSaving(true);
    try {
      await claimPersonalInvite(code);
      setUser({ ...user, codigoPersonal: Number(code), acessoSuspenso: false });
      showAlert('Vínculo atualizado', 'Seu personal foi vinculado novamente.');
      router.replace('/(tabs)');
    } catch (error: any) {
      showAlert('Não foi possível vincular', error?.message || 'Confira o código e tente novamente.');
    } finally { setSaving(false); }
  };
  return <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
    <Card style={styles.card}>
      <Text style={[styles.title, { color: colors.primaryText }]}>Vincular ou recuperar personal</Text>
      <Text style={{ color: colors.secondaryText }}>Informe o código enviado pelo personal. O vínculo atual será substituído após a confirmação.</Text>
      <TextInput value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={10} placeholder="Código do personal" placeholderTextColor={colors.secondaryText} style={[styles.input, { color: colors.primaryText, borderColor: colors.border }]} />
      <Button title={saving ? 'Vinculando...' : 'Confirmar vínculo'} onPress={() => void submit()} disabled={saving || !code.trim()} />
      <Button title="Voltar" variant="outline" onPress={() => router.back()} style={{ marginTop: 10 }} />
    </Card>
  </SafeAreaView>;
}

const styles = StyleSheet.create({ safe: { flex: 1, justifyContent: 'center', padding: 20 }, card: { gap: 16, padding: 20 }, title: { fontSize: 22, fontWeight: '700' }, input: { minHeight: 48, borderWidth: 1, borderRadius: 10, paddingHorizontal: 14 }, });
