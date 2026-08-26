import 'react-native-gesture-handler';
import React, { useEffect, useState } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { getAuth, onAuthStateChanged, User } from 'firebase/auth';
import { initFirebase } from './src/lib/firebase';
import LoginScreen from './src/screens/LoginScreen';
import SessionsScreen from './src/screens/SessionsScreen';
import ChatScreen from './src/screens/ChatScreen';

const Stack = createNativeStackNavigator();

const DarkTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: '#0b0b0f',
    card: '#0b0b0f',
    text: '#fff',
    border: '#222',
  },
};

export default function App() {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [initError, setInitError] = useState('');

  useEffect(() => {
    initFirebase()
      .then((auth) => {
        onAuthStateChanged(auth, (u) => {
          setUser(u);
          setReady(true);
        });
      })
      .catch((e) => {
        setInitError(e.message);
        setReady(true);
      });
  }, []);

  if (!ready) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color="#fff" />
      </View>
    );
  }

  if (initError) {
    return (
      <View style={styles.center}>
        <StatusBar style="light" />
        {/* Most likely cause: BACKEND_URL in src/lib/constants.ts is wrong */}
      </View>
    );
  }

  return (
    <NavigationContainer theme={DarkTheme}>
      <StatusBar style="light" />
      <Stack.Navigator screenOptions={{ headerStyle: { backgroundColor: '#0b0b0f' } }}>
        {user ? (
          <>
            <Stack.Screen
              name="Sessions"
              component={SessionsScreen}
              options={{ headerShown: false }}
            />
            <Stack.Screen name="Chat" component={ChatScreen} />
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
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    backgroundColor: '#0b0b0f',
    justifyContent: 'center',
    alignItems: 'center',
  },
});
