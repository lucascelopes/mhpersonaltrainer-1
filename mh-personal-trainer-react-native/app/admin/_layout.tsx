import React from 'react';
import { Redirect, Stack } from 'expo-router';
import { Loading } from '../../src/components/common';
import { useAuthStore } from '../../src/store/authStore';

export default function AdminLayout() {
  const { user, role, isLoading } = useAuthStore();
  if (isLoading) return <Loading />;
  if (!user) return <Redirect href="/(auth)/login" />;
  if (role !== 'admin') return <Redirect href="/(tabs)" />;

  return (
    <Stack key={user.uid} screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="dashboard" />
      <Stack.Screen name="users" />
      <Stack.Screen name="manage-students" />
      <Stack.Screen name="students" />
      <Stack.Screen name="student/[id]" />
    </Stack>
  );
}
