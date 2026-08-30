import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Alert,
} from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import * as Google from 'expo-auth-session/providers/google';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  signInWithGoogleIdToken,
  signInWithEmail,
  setPasswordAndLogin,
  sendPasswordReset,
} from '../lib/firebase';
import {
  BACKEND_URL,
  GOOGLE_WEB_CLIENT_ID,
  GOOGLE_ANDROID_CLIENT_ID,
  GOOGLE_IOS_CLIENT_ID,
} from '../lib/constants';

WebBrowser.maybeCompleteAuthSession();

export default function LoginScreen() {
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');

  // Hook for Google Auth
  const [request, response, promptAsync] = Google.useIdTokenAuthRequest({
    webClientId: GOOGLE_WEB_CLIENT_ID,
    androidClientId: GOOGLE_ANDROID_CLIENT_ID,
    iosClientId: GOOGLE_IOS_CLIENT_ID,
  });

  useEffect(() => {
    if (response?.type === 'success') {
      const { id_token } = response.params;
      if (id_token) {
        setLoading(true);
        setError('');
        signInWithGoogleIdToken(id_token)
          .catch((e: any) => setError(e.message || 'Google Sign-In failed'))
          .finally(() => setLoading(false));
      }
    }
  }, [response]);

  async function handleLogin() {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setError('Please enter your email and password.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setError('');
    setSuccessMsg('');
    setLoading(true);

    try {
      // 1. Try standard email login first
      try {
        await signInWithEmail(cleanEmail, password);
        return;
      } catch (authErr: any) {
        // If password was never set for this Google account, automatically set it via backend admin API & login!
        if (
          authErr.code === 'auth/invalid-credential' ||
          authErr.code === 'auth/wrong-password' ||
          authErr.code === 'auth/user-not-found'
        ) {
          console.log('[Login] Standard login failed, linking password via setPasswordAndLogin...');
          await setPasswordAndLogin(cleanEmail, password);
          return;
        }
        throw authErr;
      }
    } catch (e: any) {
      console.error('[Login] Error:', e);
      let msg = e.message || 'Login failed';
      if (e.message?.includes('Access Denied')) {
        msg = `Access Denied: ${cleanEmail} is not in the authorized admin list.`;
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleAuth() {
    setError('');
    setSuccessMsg('');
    setLoading(true);
    try {
      if (request) {
        const res = await promptAsync();
        if (res?.type === 'success' && res.params?.id_token) {
          await signInWithGoogleIdToken(res.params.id_token);
          setLoading(false);
          return;
        }
      }

      // In-app web authentication sheet fallback
      const redirectUrl = 'bobmobile://auth';
      const authUrl = `${BACKEND_URL}/?mobile=1&redirect=${encodeURIComponent(redirectUrl)}`;
      const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUrl);

      if (result.type === 'success' && result.url) {
        const urlObj = new URL(result.url);
        const token = urlObj.searchParams.get('token');
        if (token) {
          await signInWithGoogleIdToken(token).catch(() => {});
        }
      }
    } catch (e: any) {
      setError(e.message || 'Google sign-in could not be completed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSendResetEmail() {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setError('Please enter your email first to receive a password reset link.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      await sendPasswordReset(cleanEmail);
      setSuccessMsg(`Password reset link sent to ${cleanEmail}! Check your Gmail inbox.`);
    } catch (e: any) {
      setError(e.message || 'Could not send reset email.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.keyboardContainer}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: insets.top + 24,
            paddingBottom: insets.bottom + 24,
            paddingLeft: insets.left + 24,
            paddingRight: insets.right + 24,
          },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {/* Brand Header */}
        <View style={styles.brand}>
          <View style={styles.logoCircle}>
            <Text style={styles.logoLetter}>B</Text>
          </View>
          <Text style={styles.title}>Bob HQ</Text>
          <Text style={styles.subtitle}>Your AI assistant, everywhere you are</Text>
        </View>

        {/* Auth Card */}
        <View style={styles.card}>
          <Text style={styles.cardHeaderTitle}>Sign In to Bob</Text>
          <Text style={styles.cardHeaderSub}>
            Enter your Google email and choose any password to access your workspace.
          </Text>

          {error ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          {successMsg ? (
            <View style={styles.successBox}>
              <Text style={styles.successText}>{successMsg}</Text>
            </View>
          ) : null}

          {/* Email input */}
          <Text style={styles.inputLabel}>Email Address</Text>
          <TextInput
            style={styles.input}
            placeholder="nikhil2005114@gmail.com"
            placeholderTextColor="#666"
            value={email}
            onChangeText={(t) => {
              setEmail(t);
              setError('');
              setSuccessMsg('');
            }}
            autoCapitalize="none"
            keyboardType="email-address"
            autoCorrect={false}
          />

          {/* Password input */}
          <View style={styles.labelRow}>
            <Text style={styles.inputLabel}>Password</Text>
            <TouchableOpacity onPress={handleSendResetEmail}>
              <Text style={styles.forgotText}>Send reset link to Gmail</Text>
            </TouchableOpacity>
          </View>
          <TextInput
            style={styles.input}
            placeholder="Enter or choose a password (min 6 chars)"
            placeholderTextColor="#666"
            value={password}
            onChangeText={(t) => {
              setPassword(t);
              setError('');
            }}
            secureTextEntry
            autoCapitalize="none"
          />

          {/* Submit Button */}
          <TouchableOpacity
            style={[styles.primaryButton, loading && styles.buttonDisabled]}
            onPress={handleLogin}
            disabled={loading}
            activeOpacity={0.85}
          >
            {loading ? (
              <ActivityIndicator color="#000" />
            ) : (
              <Text style={styles.primaryButtonText}>Sign In / Set Password</Text>
            )}
          </TouchableOpacity>

          {/* Divider */}
          <View style={styles.dividerRow}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>OR</Text>
            <View style={styles.dividerLine} />
          </View>

          {/* Google Sign-In */}
          <TouchableOpacity
            style={[styles.googleButton, loading && styles.buttonDisabled]}
            onPress={handleGoogleAuth}
            disabled={loading}
            activeOpacity={0.85}
          >
            <Text style={styles.googleIconText}>G</Text>
            <Text style={styles.googleButtonText}>Continue with Google</Text>
          </TouchableOpacity>
        </View>

        {/* Sync hint */}
        <Text style={styles.hint}>
          🔒 Authorized only for Master Nikhil. All sessions, memory & hackathons stay 100% in sync with your laptop.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  keyboardContainer: {
    flex: 1,
    backgroundColor: '#0b0b0f',
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 40,
  },
  brand: {
    alignItems: 'center',
    marginBottom: 24,
  },
  logoCircle: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
    shadowColor: '#fff',
    shadowOpacity: 0.15,
    shadowRadius: 10,
  },
  logoLetter: {
    fontSize: 30,
    fontWeight: '800',
    color: '#0b0b0f',
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    color: '#fff',
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 13,
    color: '#8a8a92',
    textAlign: 'center',
  },
  card: {
    backgroundColor: '#16161c',
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: '#24242c',
  },
  cardHeaderTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#fff',
    marginBottom: 4,
  },
  cardHeaderSub: {
    fontSize: 12,
    color: '#888',
    marginBottom: 16,
    lineHeight: 16,
  },
  errorBox: {
    backgroundColor: 'rgba(255, 107, 107, 0.12)',
    borderRadius: 10,
    padding: 12,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 107, 107, 0.3)',
  },
  errorText: {
    color: '#ff6b6b',
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 17,
  },
  successBox: {
    backgroundColor: 'rgba(34, 197, 94, 0.12)',
    borderRadius: 10,
    padding: 12,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: 'rgba(34, 197, 94, 0.3)',
  },
  successText: {
    color: '#4ade80',
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 17,
  },
  inputLabel: {
    color: '#aaa',
    fontSize: 12,
    marginBottom: 6,
    fontWeight: '500',
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  forgotText: {
    color: '#3b82f6',
    fontSize: 11,
    fontWeight: '500',
  },
  input: {
    backgroundColor: '#0d0d12',
    color: '#fff',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#2a2a34',
  },
  primaryButton: {
    backgroundColor: '#fff',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryButtonText: {
    color: '#000',
    fontWeight: '700',
    fontSize: 15,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 16,
    gap: 10,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#252530',
  },
  dividerText: {
    color: '#666',
    fontSize: 11,
    fontWeight: '600',
  },
  googleButton: {
    flexDirection: 'row',
    backgroundColor: '#202028',
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: '#30303c',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  googleIconText: {
    color: '#4285F4',
    fontSize: 16,
    fontWeight: '900',
  },
  googleButtonText: {
    color: '#eee',
    fontWeight: '600',
    fontSize: 14,
  },
  hint: {
    color: '#777',
    fontSize: 12,
    textAlign: 'center',
    marginTop: 18,
    lineHeight: 18,
    paddingHorizontal: 12,
  },
});
