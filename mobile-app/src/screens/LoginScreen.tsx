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
  Image,
} from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import * as Google from 'expo-auth-session/providers/google';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StarDotsBg } from '../components/StarDotsBg';
import {
  signInWithGoogleIdToken,
  signInWithCustomToken,
  signInWithEmail,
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
      await signInWithEmail(cleanEmail, password);
    } catch (e: any) {
      // Return clear, secure feedback without account-takeover backdoor
      if (
        e.code === 'auth/invalid-credential' ||
        e.code === 'auth/wrong-password' ||
        e.code === 'auth/user-not-found'
      ) {
        setError('Invalid email or security password. If you originally signed in with Google, please use "Continue with Google" or tap "Reset Key?".');
      } else if (e.code === 'auth/too-many-requests') {
        setError('Too many failed attempts. Please reset your password or try again later.');
      } else {
        setError(e.message || 'Login failed. Please verify credentials.');
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleAuth() {
    setError('');
    setSuccessMsg('');
    setLoading(true);
    try {
      // 1. Try native Google Auth Request (via Google Identity Services)
      if (request) {
        const res = await promptAsync();
        if (res?.type === 'success') {
          const idToken = res.params?.id_token || (res as any).authentication?.idToken;
          if (idToken) {
            await signInWithGoogleIdToken(idToken);
            setLoading(false);
            return;
          }
        }
      }

      // 2. Fallback / Universal Web Auth Session
      const redirectUrl = 'bobmobile://auth';
      const authUrl = `${BACKEND_URL}/?mobile=1&redirect=${encodeURIComponent(redirectUrl)}`;
      const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUrl);

      if (result.type === 'success' && result.url) {
        const urlObj = new URL(result.url);
        const customToken = urlObj.searchParams.get('customToken');
        const idToken = urlObj.searchParams.get('token') || urlObj.searchParams.get('idToken');
        if (customToken) {
          await signInWithCustomToken(customToken);
          return;
        }
        if (idToken) {
          await signInWithGoogleIdToken(idToken);
          return;
        }
      }
    } catch (e: any) {
      console.error('[GoogleAuth] error:', e);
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
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <StarDotsBg />
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: insets.top + 20,
            paddingBottom: insets.bottom + 24,
            paddingLeft: insets.left + 20,
            paddingRight: insets.right + 20,
          },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {/* Brand Header with Cyber Blue Flame */}
        <View style={styles.brand}>
          <Image
            source={require('../../assets/icon.png')}
            style={styles.logoImage}
            resizeMode="cover"
          />
          <View style={styles.brandTitleRow}>
            <Text style={styles.title}>BOB</Text>
            <View style={styles.flameBadge}>
              <Text style={styles.flameBadgeText}>CORE v2.5</Text>
            </View>
          </View>
          <Text style={styles.subtitle}>Autonomous Agentic HQ & Intelligence Engine</Text>
        </View>

        {/* Auth Glass Card */}
        <View style={styles.card}>
          <Text style={styles.cardHeaderTitle}>Terminal Access</Text>
          <Text style={styles.cardHeaderSub}>
            Enter your admin credentials to initialize workstation session.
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
          <Text style={styles.inputLabel}>ADMIN EMAIL</Text>
          <TextInput
            style={styles.input}
            placeholder="admin@yourdomain.com"
            placeholderTextColor="#475569"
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
            <Text style={styles.inputLabel}>SECURITY KEY / PASSWORD</Text>
            <TouchableOpacity onPress={handleSendResetEmail}>
              <Text style={styles.forgotText}>Reset Key?</Text>
            </TouchableOpacity>
          </View>
          <TextInput
            style={styles.input}
            placeholder="Enter passphrase (min 6 chars)"
            placeholderTextColor="#475569"
            value={password}
            onChangeText={(t) => {
              setPassword(t);
              setError('');
            }}
            secureTextEntry
            autoCapitalize="none"
          />

          {/* Submit Flame Button */}
          <TouchableOpacity
            style={[styles.primaryButton, loading && styles.buttonDisabled]}
            onPress={handleLogin}
            disabled={loading}
            activeOpacity={0.85}
          >
            {loading ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <Text style={styles.primaryButtonText}>Authenticate & Ignite</Text>
            )}
          </TouchableOpacity>

          {/* Divider */}
          <View style={styles.dividerRow}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>OR SINGLE SIGN-ON</Text>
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
            <Text style={styles.googleButtonText}>Continue with Google Admin</Text>
          </TouchableOpacity>
        </View>

        {/* Sync hint */}
        <Text style={styles.hint}>
End-to-End Synced with Vercel Production & Firebase Engine.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  keyboardContainer: {
    flex: 1,
    backgroundColor: '#000000',
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  brand: {
    alignItems: 'center',
    marginBottom: 26,
  },
  logoImage: {
    width: 80,
    height: 80,
    borderRadius: 24,
    marginBottom: 12,
    borderWidth: 1.5,
    borderColor: '#ffffff',
  },
  brandTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  title: {
    fontSize: 28,
    fontWeight: '900',
    color: '#ffffff',
    letterSpacing: 1,
  },
  flameBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#ffffff',
  },
  flameBadgeText: {
    color: '#60a5fa',
    fontSize: 10,
    fontWeight: '800',
    fontFamily: 'monospace',
    letterSpacing: 0.6,
  },
  subtitle: {
    fontSize: 12,
    color: '#cbd5e1',
    textAlign: 'center',
    letterSpacing: 0.2,
  },
  card: {
    backgroundColor: 'rgba(4, 5, 9, 0.86)',
    borderRadius: 20,
    padding: 20,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.56)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 3,
  },
  cardHeaderTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#f3f4f6',
    marginBottom: 4,
  },
  cardHeaderSub: {
    fontSize: 12,
    color: '#71717a',
    marginBottom: 18,
    lineHeight: 16,
  },
  errorBox: {
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderRadius: 10,
    padding: 12,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.25)',
  },
  errorText: {
    color: '#ef4444',
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 17,
    fontWeight: '600',
  },
  successBox: {
    backgroundColor: 'rgba(34, 197, 94, 0.12)',
    borderRadius: 10,
    padding: 12,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: 'rgba(34, 197, 94, 0.25)',
  },
  successText: {
    color: '#22c55e',
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 17,
    fontWeight: '600',
  },
  inputLabel: {
    color: '#a1a1aa',
    fontSize: 10,
    marginBottom: 6,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  forgotText: {
    color: '#93b4fa',
    fontSize: 11,
    fontWeight: '600',
  },
  input: {
    backgroundColor: '#0f1217',
    color: '#f3f4f6',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#222733',
  },
  primaryButton: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
    borderWidth: 1.5,
    borderColor: '#ffffff',
    borderBottomWidth: 3,
    borderBottomColor: 'rgba(255, 255, 255, 0.45)',
  },
  primaryButtonText: {
    color: '#ffffff',
    fontWeight: '900',
    fontSize: 14,
    letterSpacing: 0.4,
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
    backgroundColor: '#222733',
  },
  dividerText: {
    color: '#71717a',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  googleButton: {
    flexDirection: 'row',
    backgroundColor: '#1a1f29',
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: '#222733',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  googleIconText: {
    color: '#93b4fa',
    fontSize: 16,
    fontWeight: '900',
  },
  googleButtonText: {
    color: '#f3f4f6',
    fontWeight: '700',
    fontSize: 13,
  },
  hint: {
    color: '#71717a',
    fontSize: 11,
    textAlign: 'center',
    marginTop: 20,
    lineHeight: 16,
    paddingHorizontal: 12,
  },
});
