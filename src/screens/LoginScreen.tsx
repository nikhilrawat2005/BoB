import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Image,
} from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import * as Google from 'expo-auth-session/providers/google';
import { signInWithGoogleIdToken } from '../lib/firebase';
import {
  GOOGLE_WEB_CLIENT_ID,
  GOOGLE_IOS_CLIENT_ID,
  GOOGLE_ANDROID_CLIENT_ID,
} from '../lib/constants';

// Required once per app so the OAuth browser tab closes itself properly.
WebBrowser.maybeCompleteAuthSession();

export default function LoginScreen() {
  const [error, setError] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  const [request, response, promptAsync] = Google.useIdTokenAuthRequest({
    webClientId: GOOGLE_WEB_CLIENT_ID,
    iosClientId: GOOGLE_IOS_CLIENT_ID,
    androidClientId: GOOGLE_ANDROID_CLIENT_ID,
  });

  useEffect(() => {
    if (response?.type === 'success') {
      const idToken = response.params?.id_token;
      if (!idToken) {
        setError('Google se id_token nahi mila, dobara try kar.');
        return;
      }
      setSigningIn(true);
      setError('');
      signInWithGoogleIdToken(idToken)
        // Navigation happens automatically — App.tsx listens to auth state.
        .catch((e: any) => setError(e.message || 'Login failed'))
        .finally(() => setSigningIn(false));
    } else if (response?.type === 'error') {
      setError('Google sign-in cancel ho gaya ya fail hua.');
    }
  }, [response]);

  const busy = signingIn;

  return (
    <View style={styles.container}>
      <View style={styles.brand}>
        <View style={styles.logoCircle}>
          <Text style={styles.logoLetter}>B</Text>
        </View>
        <Text style={styles.title}>Bob</Text>
        <Text style={styles.subtitle}>Your assistant, everywhere you are</Text>
      </View>

      <View style={styles.bottom}>
        {error ? <Text style={styles.error}>{error}</Text> : null}

        <TouchableOpacity
          style={[styles.googleButton, busy && styles.buttonDisabled]}
          onPress={() => promptAsync()}
          disabled={!request || busy}
          activeOpacity={0.85}
        >
          {busy ? (
            <ActivityIndicator color="#111" />
          ) : (
            <>
              <Image
                source={{
                  uri: 'https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg',
                }}
                style={styles.googleIcon}
              />
              <Text style={styles.googleButtonText}>Continue with Google</Text>
            </>
          )}
        </TouchableOpacity>

        <Text style={styles.hint}>
          Same Google account jo laptop pe use karta hai — sessions aur memory
          automatically sync ho jayengi.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0b0b0f',
    justifyContent: 'space-between',
    paddingHorizontal: 28,
    paddingTop: 100,
    paddingBottom: 48,
  },
  brand: { alignItems: 'center' },
  logoCircle: {
    width: 72,
    height: 72,
    borderRadius: 20,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  logoLetter: { fontSize: 32, fontWeight: '800', color: '#0b0b0f' },
  title: { fontSize: 32, fontWeight: '700', color: '#fff', marginBottom: 6 },
  subtitle: { fontSize: 14, color: '#8a8a92', textAlign: 'center' },
  bottom: { width: '100%' },
  googleButton: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  buttonDisabled: { opacity: 0.7 },
  googleIcon: { width: 20, height: 20 },
  googleButtonText: { color: '#111', fontWeight: '600', fontSize: 16 },
  hint: {
    color: '#666',
    fontSize: 12,
    textAlign: 'center',
    marginTop: 16,
    lineHeight: 18,
  },
  error: {
    color: '#ff6b6b',
    marginBottom: 12,
    textAlign: 'center',
    fontSize: 13,
  },
});
