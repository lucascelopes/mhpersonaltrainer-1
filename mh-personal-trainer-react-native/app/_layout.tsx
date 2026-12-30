import React, { useEffect, useMemo, useRef } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PaperProvider, MD3DarkTheme, MD3LightTheme } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StripeProvider } from '@stripe/stripe-react-native';
import { onAuthStateChanged } from 'firebase/auth';
import { initializeFirebase } from '../src/services/firebase';
import { firestoreService } from '../src/services/firestoreService';
import { registerForPushNotificationsAsync, savePushToken } from '../src/services/notifications';
import { notifyAdminsUserOnline } from '../src/services/notificationCenter';
import { useAppStore } from '../src/store/appStore';
import { changeLanguage } from '../src/i18n';
import { useAuthStore } from '../src/store/authStore';
import '../src/i18n';
import { AppAlertHost } from '../src/components/common/AppAlertHost';
import { getThemeColors } from '../src/theme';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5,
      retry: 2,
    },
  },
});

const getWebAccessAllowed = (width: number) => {
  if (Platform.OS !== 'web') return true;
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;

  const ua = navigator.userAgent || '';
  const uaMatch =
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Windows Phone|Tablet/i.test(ua);
  const widthMatch = window.matchMedia
    ? window.matchMedia('(max-width: 1024px)').matches
    : width <= 1024;
  const touchMatch = window.matchMedia
    ? window.matchMedia('(pointer: coarse)').matches
    : 'ontouchstart' in window;

  return uaMatch || (widthMatch && touchMatch);
};

export default function RootLayout() {
  const { colorScheme, language } = useAppStore();
  const { setUser, setLoading } = useAuthStore();
  const stripePublishableKey = process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY?.trim() || '';
  const webLandingUrl = (process.env.EXPO_PUBLIC_WEB_LANDING_URL || '').trim();
  const { width } = useWindowDimensions();
  const colors = getThemeColors(colorScheme);
  const notifiedUserRef = useRef<string | null>(null);

  const allowWeb = useMemo(() => getWebAccessAllowed(width), [width]);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (!allowWeb && webLandingUrl) {
      window.location.replace(webLandingUrl);
    }
  }, [allowWeb, webLandingUrl]);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    let auth: ReturnType<typeof initializeFirebase>['auth'] | null = null;

    try {
      ({ auth } = initializeFirebase());
    } catch (error) {
      console.error('Firebase initialization failed:', error);
      setUser(null);
      setLoading(false);
      return;
    }

    if (!auth) {
      setUser(null);
      setLoading(false);
      return;
    }

    const notifyAppOpen = (
      firebaseUser: { uid: string; displayName?: string | null; email?: string | null },
      userData?: { admin?: boolean; displayName?: string; professorAccount?: boolean } | null
    ) => {
      if (notifiedUserRef.current === firebaseUser.uid) return;
      notifiedUserRef.current = firebaseUser.uid;
      if (userData?.admin) return;
      void notifyAdminsUserOnline({
        userId: firebaseUser.uid,
        userName: userData?.displayName || firebaseUser.displayName || firebaseUser.email || 'Usuario',
        userEmail: firebaseUser.email || '',
        isPersonal: userData?.professorAccount,
      });
    };
    
    unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!active) return;
      if (firebaseUser) {
        const current = () => active && auth?.currentUser?.uid === firebaseUser.uid;
        const selected = useAuthStore.getState().user;
        if (selected && selected.uid !== firebaseUser.uid) setUser(null);
        setLoading(true);
        try {
          const userData = await firestoreService.getUserDocument(firebaseUser.uid);
          if (!current()) return;
          
          if (userData) {
            setUser(userData);
            await firestoreService.updateLastActiveTime(firebaseUser.uid);
          } else {
            setUser({
              uid: firebaseUser.uid,
              email: firebaseUser.email || '',
              displayName: firebaseUser.displayName || '',
              photoUrl: firebaseUser.photoURL || undefined,
              createdTime: new Date(),
              professorAccount: false,
              admin: false,
              assinatura: false,
              planoChatGPT: false,
              acessoSuspenso: false,
            });
          }
          if (!current()) return;
          notifyAppOpen(firebaseUser, userData);
          registerForPushNotificationsAsync()
            .then((token) => {
              if (token && current()) {
                savePushToken(firebaseUser.uid, token);
              }
            })
            .catch(() => {});
        } catch (error) {
          if (!current()) return;
          console.error('Error fetching user data:', error);
          setUser({
            uid: firebaseUser.uid,
            email: firebaseUser.email || '',
            displayName: firebaseUser.displayName || '',
            photoUrl: firebaseUser.photoURL || undefined,
            createdTime: new Date(),
            professorAccount: false,
              admin: false,
              assinatura: false,
              planoChatGPT: false,
              acessoSuspenso: false,
            });
          notifyAppOpen(firebaseUser);
        }
        setLoading(false);
      } else {
        setUser(null);
        setLoading(false);
        notifiedUserRef.current = null;
      }
    });
    
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    if (language) {
      changeLanguage(language);
    }
  }, [language]);

  if (Platform.OS === 'web' && !allowWeb) {
    return (
      <View style={styles.webGate}>
        <View style={styles.webGateCard}>
          <Text style={styles.webGateTitle}>Acesso do aluno no web</Text>
          <Text style={styles.webGateText}>
            Esta versao funciona apenas em celular e tablet.
          </Text>
          {webLandingUrl ? (
            <Pressable
              style={styles.webGateButton}
              onPress={() => {
                Linking.openURL(webLandingUrl).catch(() => {
                  window.location.href = webLandingUrl;
                });
              }}
            >
              <Text style={styles.webGateButtonText}>Ir para o site</Text>
            </Pressable>
          ) : (
            <Text style={styles.webGateHint}>
              Defina EXPO_PUBLIC_WEB_LANDING_URL para redirecionar.
            </Text>
          )}
        </View>
      </View>
    );
  }

  const paperTheme = colorScheme === 'dark' ? MD3DarkTheme : MD3LightTheme;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <StripeProvider
          publishableKey={stripePublishableKey}
          urlScheme="mhpersonaltrainer"
          merchantIdentifier="merchant.com.mh.personaltrainer"
        >
          <QueryClientProvider client={queryClient}>
            <PaperProvider theme={paperTheme}>
              <StatusBar
                style={colorScheme === 'dark' ? 'light' : 'dark'}
                backgroundColor={colors.background}
              />
              <AppAlertHost />
              <View style={{ flex: 1, backgroundColor: colors.background }}>
                <Stack
                  screenOptions={{
                    headerShown: false,
                    animation: 'slide_from_right',
                    contentStyle: { backgroundColor: colors.background },
                  }}
                >
                  <Stack.Screen name="index" />
                  <Stack.Screen name="(auth)" options={{ headerShown: false }} />
                  <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                </Stack>
              </View>
            </PaperProvider>
          </QueryClientProvider>
        </StripeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  webGate: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: '#0f172a',
  },
  webGateCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#111827',
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
  },
  webGateTitle: {
    fontSize: 20,
    fontWeight: '600',
    color: '#f8fafc',
    textAlign: 'center',
    marginBottom: 8,
  },
  webGateText: {
    fontSize: 14,
    color: '#cbd5f5',
    textAlign: 'center',
    marginBottom: 16,
  },
  webGateButton: {
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 999,
    backgroundColor: '#f8fafc',
  },
  webGateButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#0f172a',
  },
  webGateHint: {
    fontSize: 12,
    color: '#94a3b8',
    textAlign: 'center',
  },
});
