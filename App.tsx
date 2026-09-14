import 'react-native-gesture-handler';
import React, { useEffect, useState } from 'react';
import { View, ActivityIndicator, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { onAuthStateChanged, User } from 'firebase/auth';
import { initFirebase } from './src/lib/firebase';

import LoginScreen from './src/screens/LoginScreen';
import SessionsScreen from './src/screens/SessionsScreen';
import ChatScreen from './src/screens/ChatScreen';
import HQScreen from './src/screens/HQScreen';
import MemoryScreen from './src/screens/MemoryScreen';
import HackathonsScreen from './src/screens/HackathonsScreen';
import StalkerScreen from './src/screens/StalkerScreen';
import FileVaultScreen from './src/screens/FileVaultScreen';
import LivePulseScreen from './src/screens/LivePulseScreen';
import KeysScreen from './src/screens/KeysScreen';
import SeoScreen from './src/screens/SeoScreen';
import ResearchScreen from './src/screens/ResearchScreen';
import BuilderScreen from './src/screens/BuilderScreen';
import ResumeScreen from './src/screens/ResumeScreen';

const Stack = createNativeStackNavigator();

const DarkTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: '#040508',
    card: '#080a10',
    text: '#f8fafc',
    border: '#151b2a',
  },
};

export default function App() {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [initError, setInitError] = useState('');
  const unsubscribeRef = React.useRef<(() => void) | null>(null);

  function initialize() {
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
  }

  useEffect(() => {
    initialize();
    return () => {
      if (unsubscribeRef.current) {
        unsubscribeRef.current();
        unsubscribeRef.current = null;
      }
    };
  }, []);

  if (!ready) {
    return (
      <View style={styles.center}>
        <StatusBar style="light" />
        <ActivityIndicator size="large" color="#00f2fe" />
        <Text style={{ color: '#38bdf8', marginTop: 16, fontSize: 13, fontWeight: '600', letterSpacing: 0.5 }}>
          Igniting Bob Core...
        </Text>
      </View>
    );
  }

  if (initError) {
    return (
      <View style={[styles.center, { padding: 24 }]}>
        <StatusBar style="light" />
        <Text style={{ color: '#f43f5e', fontSize: 18, fontWeight: '700', textAlign: 'center', marginBottom: 10 }}>
          Connection Error
        </Text>
        <Text style={{ color: '#94a3b8', fontSize: 13, textAlign: 'center', marginBottom: 20, lineHeight: 18 }}>
          {initError}
        </Text>
        <TouchableOpacity
          style={styles.retryButton}
          onPress={initialize}
          activeOpacity={0.8}
        >
          <Text style={styles.retryText}>Retry Connection</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <NavigationContainer theme={DarkTheme}>
        <StatusBar style="light" />
        <Stack.Navigator
          screenOptions={{
            headerStyle: { backgroundColor: '#080a10' },
            headerTintColor: '#38bdf8',
            headerTitleStyle: { fontWeight: '800', fontSize: 16, color: '#f8fafc' },
            headerBackTitle: 'Back',
            headerShadowVisible: false,
          }}
        >
          {user ? (
            <>
              {/* 1. Main Chat Sessions */}
              <Stack.Screen
                name="Sessions"
                component={SessionsScreen}
                options={{ headerShown: false }}
              />

              {/* 2. Active Chat Screen */}
              <Stack.Screen
                name="Chat"
                component={ChatScreen}
              />

              {/* 3. Bob HQ Dashboard */}
              <Stack.Screen
                name="HQ"
                component={HQScreen}
                options={{ title: '🏠 Bob HQ Dashboard' }}
              />

              {/* 4. Memory Hub */}
              <Stack.Screen
                name="Memory"
                component={MemoryScreen}
                options={{ title: '🧠 Bob Memory Hub' }}
              />

              {/* 5. Hackathon Radar (Live Pulse + Smart Paste) */}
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

              {/* 6. Stalker Intelligence */}
              <Stack.Screen
                name="Stalker"
                component={StalkerScreen}
                options={{ title: '🕵️ Developer Radar' }}
              />

              {/* 7. File Vault & Storage */}
              <Stack.Screen
                name="FileVault"
                component={FileVaultScreen}
                options={{ title: '📁 File Vault & Storage' }}
              />


              {/* 9. Keys Limit */}
              <Stack.Screen
                name="Keys"
                component={KeysScreen}
                options={{ title: '🔑 Keys Limit Health' }}
              />

              {/* 10. SEO Studio */}
              <Stack.Screen
                name="Seo"
                component={SeoScreen}
                options={{ title: '🔍 SEO Studio' }}
              />

              {/* 11. Deep Research */}
              <Stack.Screen
                name="Research"
                component={ResearchScreen}
                options={{ title: '🔬 Deep Research' }}
              />

              {/* 12. Bob the Builder */}
              <Stack.Screen
                name="Builder"
                component={BuilderScreen}
                options={{ title: '🏗️ Bob the Builder', headerShown: false }}
              />

              {/* 13. Resume Builder */}
              <Stack.Screen
                name="Resume"
                component={ResumeScreen}
                options={{ title: '📄 Resume Builder' }}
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
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    backgroundColor: '#0b0b0f',
    justifyContent: 'center',
    alignItems: 'center',
  },
  retryButton: {
    backgroundColor: '#fff',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 12,
  },
  retryText: {
    color: '#000',
    fontWeight: '700',
    fontSize: 14,
  },
});
