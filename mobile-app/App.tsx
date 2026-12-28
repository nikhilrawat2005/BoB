import 'react-native-gesture-handler';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  createNavigationContainerRef,
  DefaultTheme,
  NavigationContainer,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import * as Linking from 'expo-linking';
import { ShareIntentProvider, useShareIntentContext } from 'expo-share-intent';
import { onAuthStateChanged, User } from 'firebase/auth';
import Svg, { Circle, Line } from 'react-native-svg';
import { initFirebase } from './src/lib/firebase';
import {
  buildShareFingerprint,
  clearPendingShareUrls,
  consumePendingShareUrls,
  describeRawShareText,
  extractInstagramReelUrls,
  getPendingShareUrls,
  persistPendingShareUrls,
  ShareConsumeBanner,
} from './src/lib/shareHandler';

import LoginScreen from './src/screens/LoginScreen';
import SessionsScreen from './src/screens/SessionsScreen';
import ChatScreen from './src/screens/ChatScreen';
import HQScreen from './src/screens/HQScreen';
import MemoryScreen from './src/screens/MemoryScreen';
import LivePulseScreen from './src/screens/LivePulseScreen';
import StalkerScreen from './src/screens/StalkerScreen';
import FileVaultScreen from './src/screens/FileVaultScreen';
import KeysScreen from './src/screens/KeysScreen';
import ResearchScreen from './src/screens/ResearchScreen';
import ResumeScreen from './src/screens/ResumeScreen';
import ReelWebScreen from './src/screens/ReelWebScreen';

const Stack = createNativeStackNavigator();
export const navigationRef = createNavigationContainerRef<Record<string, object | undefined>>();

const linking = {
  prefixes: [Linking.createURL('/'), 'bobmobile://', 'https://bob-jade-tau.vercel.app'],
  config: {
    screens: {
      Sessions: '',
      ReelWeb: 'reel-web',
    },
  },
};

const DarkTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: '#0b0d10',
    card: '#0f1217',
    text: '#f3f4f6',
    border: '#222733',
  },
};

function ShareToastOverlay({
  banner,
  onOpenReelWeb,
  onDismiss,
  onRetry,
}: {
  banner: ShareConsumeBanner | null;
  onOpenReelWeb: () => void;
  onDismiss: () => void;
  onRetry: () => void;
}) {
  const insets = useSafeAreaInsets();
  if (!banner) return null;

  const accent =
    banner.tone === 'error'
      ? '#ef4444'
      : banner.tone === 'info'
      ? '#f59e0b'
      : '#4f7df3';

  return (
    <View
      pointerEvents="box-none"
      style={[styles.toastOuter, { top: insets.top + 8 }]}
    >
      <View style={[styles.toastCard, { borderColor: accent }]}>
        <View style={styles.toastHeader}>
          <View style={[styles.toastIcon, { backgroundColor: accent + '20' }]}>
            <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
              <Circle cx="12" cy="12" r="3" />
              <Circle cx="4" cy="6" r="2" />
              <Circle cx="20" cy="6" r="2" />
              <Circle cx="4" cy="18" r="2" />
              <Circle cx="20" cy="18" r="2" />
              <Line x1="6" y1="7" x2="9.5" y2="10" />
              <Line x1="18" y1="7" x2="14.5" y2="10" />
              <Line x1="6" y1="17" x2="9.5" y2="14" />
              <Line x1="18" y1="17" x2="14.5" y2="14" />
            </Svg>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.toastTitle}>{banner.title}</Text>
            {!!banner.subtitle && (
              <Text style={styles.toastSub} numberOfLines={2}>
                {banner.subtitle}
              </Text>
            )}
          </View>
        </View>

        <View style={styles.toastActions}>
          {banner.tone === 'error' && banner.urls.length > 0 ? (
            <TouchableOpacity
              style={[styles.toastPrimaryBtn, { backgroundColor: accent }]}
              onPress={onRetry}
              activeOpacity={0.85}
            >
              <Text style={styles.toastPrimaryText}>Retry</Text>
            </TouchableOpacity>
          ) : banner.urls.length > 0 ? (
            <TouchableOpacity
              style={[styles.toastPrimaryBtn, { backgroundColor: accent }]}
              onPress={onOpenReelWeb}
              activeOpacity={0.85}
            >
              <Text style={styles.toastPrimaryText}>Open Reel Web</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            style={styles.toastDismissBtn}
            onPress={onDismiss}
            activeOpacity={0.8}
          >
            <Text style={styles.toastDismissText}>Dismiss</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

function AppShell() {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [initError, setInitError] = useState('');
  const [navReady, setNavReady] = useState(false);
  const [shareBanner, setShareBanner] = useState<ShareConsumeBanner | null>(null);
  const [pendingSignal, setPendingSignal] = useState(0);

  const unsubscribeRef = useRef<(() => void) | null>(null);
  const lastFingerprintRef = useRef('');
  const consumingRef = useRef(false);

  const { hasShareIntent, shareIntent, resetShareIntent, error: shareIntentError } = useShareIntentContext();

  const initialize = useCallback(() => {
    setReady(false);
    setInitError('');
    if (unsubscribeRef.current) {
      unsubscribeRef.current();
      unsubscribeRef.current = null;
    }
    initFirebase()
      .then((auth) => {
        const unsub = onAuthStateChanged(auth, (u) => {
          setUser(u);
          setReady(true);
        });
        unsubscribeRef.current = unsub;
      })
      .catch((e) => {
        setInitError(e.message || 'Failed to initialize Firebase');
        setReady(true);
      });
  }, []);

  useEffect(() => {
    initialize();
    return () => {
      if (unsubscribeRef.current) {
        unsubscribeRef.current();
        unsubscribeRef.current = null;
      }
    };
  }, [initialize]);

  // Capture incoming Instagram Reel shares immediately (even before auth resolves)
  useEffect(() => {
    if (!hasShareIntent) {
      lastFingerprintRef.current = '';
      return;
    }
    const fp = buildShareFingerprint(shareIntent);
    if (!fp || fp === lastFingerprintRef.current) return;
    lastFingerprintRef.current = fp;

    const urls = extractInstagramReelUrls(shareIntent);
    if (urls.length === 0) {
      const preview = describeRawShareText(shareIntent);
      resetShareIntent();
      setShareBanner({
        tone: 'info',
        title: 'Not an Instagram Reel URL',
        subtitle: preview
          ? `Received: ${preview}`
          : 'Share a public Instagram Reel or Post link to add it to Bob Stock Queue.',
        urls: [],
      });
      return;
    }

    persistPendingShareUrls(urls)
      .then(() => {
        resetShareIntent();
        setShareBanner({
          tone: 'success',
          title: 'Received Instagram Reel',
          subtitle: 'Sending straight to Bob Stock Queue...',
          urls,
        });
        setPendingSignal((n) => n + 1);
      })
      .catch((err) => {
        setShareBanner({
          tone: 'error',
          title: 'Could not save shared Reel',
          subtitle: err?.message || 'Storage error while saving Reel URL.',
          urls,
        });
      });
  }, [hasShareIntent, shareIntent, resetShareIntent]);

  useEffect(() => {
    if (!shareIntentError) return;
    setShareBanner({
      tone: 'error',
      title: 'Could not read shared Reel',
      subtitle: String(shareIntentError),
      urls: [],
    });
  }, [shareIntentError]);

  const navigateToReelWebSafely = useCallback(
    (params: Record<string, unknown>, retryCount = 0) => {
      if (!user || !navigationRef.isReady()) return;
      const rootState = navigationRef.getRootState();
      if (!rootState?.routeNames?.includes('ReelWeb')) {
        if (retryCount < 5) {
          setTimeout(() => navigateToReelWebSafely(params, retryCount + 1), 150);
        }
        return;
      }
      navigationRef.navigate('ReelWeb', params);
    },
    [user]
  );

  // Drain pending shared URLs once user is signed in and NavigationContainer is ready
  const drainPendingShares = useCallback(async () => {
    if (!ready || !user || !navReady || consumingRef.current) return;
    const pending = await getPendingShareUrls();
    if (pending.length === 0) return;

    consumingRef.current = true;
    try {
      // Navigate straight to ReelWeb with optimistic pendingUrls so user sees instant queue state
      navigateToReelWebSafely({
        fromShare: true,
        pendingUrls: pending,
        refreshTs: Date.now(),
      });

      const result = await consumePendingShareUrls();
      if (result) {
        setShareBanner(result);
        navigateToReelWebSafely({
          fromShare: true,
          pendingUrls: [],
          refreshTs: Date.now(),
        });
      }
    } finally {
      consumingRef.current = false;
      const morePending = await getPendingShareUrls().catch(() => []);
      if (morePending.length > 0) {
        setPendingSignal((n) => n + 1);
      }
    }
  }, [ready, user, navReady, navigateToReelWebSafely]);

  useEffect(() => {
    drainPendingShares();
  }, [drainPendingShares, pendingSignal]);

  // Auto-hide non-error confirmation toasts once consumed (keep visible while awaiting sign-in)
  useEffect(() => {
    if (!shareBanner || shareBanner.tone === 'error' || !user) return;
    const t = setTimeout(() => {
      setShareBanner((curr) => (curr === shareBanner ? null : curr));
    }, 5000);
    return () => clearTimeout(t);
  }, [shareBanner, user]);

  if (!ready) {
    return (
      <View style={styles.center}>
        <StatusBar style="light" />
        <ActivityIndicator size="large" color="#4f7df3" />
        <Text style={styles.bootText}>Igniting Bob Core...</Text>
      </View>
    );
  }

  if (initError) {
    return (
      <View style={[styles.center, { padding: 24 }]}>
        <StatusBar style="light" />
        <Text style={styles.errTitle}>Connection Error</Text>
        <Text style={styles.errBody}>{initError}</Text>
        <TouchableOpacity style={styles.retryButton} onPress={initialize} activeOpacity={0.8}>
          <Text style={styles.retryText}>Retry Connection</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <NavigationContainer
        ref={navigationRef}
        theme={DarkTheme}
        linking={linking}
        onReady={() => setNavReady(true)}
      >
        <StatusBar style="light" />
        <Stack.Navigator
          screenOptions={{
            headerStyle: { backgroundColor: '#0f1217' },
            headerTintColor: '#93b4fa',
            headerTitleStyle: { fontWeight: '800', fontSize: 16, color: '#f3f4f6' },
            headerBackTitle: 'Back',
            headerShadowVisible: false,
          }}
        >
          {user ? (
            <>
              <Stack.Screen
                name="Sessions"
                component={SessionsScreen}
                options={{ headerShown: false }}
              />
              <Stack.Screen name="Chat" component={ChatScreen} />
              <Stack.Screen
                name="HQ"
                component={HQScreen}
                options={{ title: '🏠 Bob HQ Dashboard' }}
              />
              <Stack.Screen
                name="Memory"
                component={MemoryScreen}
                options={{ title: '🧠 Bob Memory Hub' }}
              />
              <Stack.Screen
                name="LivePulse"
                component={LivePulseScreen}
                options={{ title: '⚡ Hackathon Radar' }}
              />
              <Stack.Screen
                name="Hackathons"
                component={LivePulseScreen}
                options={{ title: '⚡ Hackathon Radar' }}
              />
              <Stack.Screen
                name="Stalker"
                component={StalkerScreen}
                options={{ title: '🕵️ Developer Radar' }}
              />
              <Stack.Screen
                name="FileVault"
                component={FileVaultScreen}
                options={{ title: '📁 File Vault & Storage' }}
              />
              <Stack.Screen
                name="Keys"
                component={KeysScreen}
                options={{ title: '🔑 Keys Limit Health' }}
              />
              <Stack.Screen
                name="Research"
                component={ResearchScreen}
                options={{ title: '🔬 Deep Research' }}
              />
              <Stack.Screen
                name="Resume"
                component={ResumeScreen}
                options={{ title: '📄 Resume Builder' }}
              />
              <Stack.Screen
                name="ReelWeb"
                component={ReelWebScreen}
                options={{ title: 'Reel Knowledge Web' }}
              />
            </>
          ) : (
            <Stack.Screen
              name="Login"
              component={LoginScreen}
              options={{ headerShown: false }}
            />
          )}
        </Stack.Navigator>
      </NavigationContainer>

      <ShareToastOverlay
        banner={shareBanner}
        onOpenReelWeb={() => {
          setShareBanner(null);
          navigateToReelWebSafely({ refreshTs: Date.now() });
        }}
        onDismiss={async () => {
          const isError = shareBanner?.tone === 'error';
          setShareBanner(null);
          if (!isError) {
            await clearPendingShareUrls();
          }
        }}
        onRetry={() => {
          setShareBanner(null);
          drainPendingShares();
        }}
      />
    </View>
  );
}

export default function App() {
  return (
    <ShareIntentProvider options={{ resetOnBackground: false }}>
      <SafeAreaProvider>
        <AppShell />
      </SafeAreaProvider>
    </ShareIntentProvider>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    backgroundColor: '#0b0d10',
    justifyContent: 'center',
    alignItems: 'center',
  },
  bootText: {
    color: '#93b4fa',
    marginTop: 16,
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: 0.5,
  },
  errTitle: {
    color: '#ef4444',
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 10,
  },
  errBody: {
    color: '#a1a1aa',
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 20,
    lineHeight: 18,
  },
  retryButton: {
    backgroundColor: '#4f7df3',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 12,
  },
  retryText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 14,
  },
  toastOuter: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 999,
  },
  toastCard: {
    backgroundColor: '#141820',
    borderRadius: 16,
    borderWidth: 1,
    padding: 13,
    gap: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 3,
  },
  toastHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  toastIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toastTitle: {
    color: '#f3f4f6',
    fontSize: 13.5,
    fontWeight: '800',
  },
  toastSub: {
    color: '#a1a1aa',
    fontSize: 11.5,
    marginTop: 2,
    lineHeight: 16,
  },
  toastActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  toastPrimaryBtn: {
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  toastPrimaryText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '800',
  },
  toastDismissBtn: {
    backgroundColor: '#1a1f29',
    borderWidth: 1,
    borderColor: '#222733',
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  toastDismissText: {
    color: '#a1a1aa',
    fontSize: 12,
    fontWeight: '700',
  },
});
