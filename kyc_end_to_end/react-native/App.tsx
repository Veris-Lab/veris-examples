import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { KycStopped, runKyc } from './kyc';

const START = 'You need your ID and a well-lit place.';
const ANSWERS = {
  approved: 'You are verified.',
  review: 'Thank you. We will look at this and get back to you.',
  rejected: 'We could not verify you. Please try again.',
};

export default function App() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(START);

  const verify = async () => {
    setBusy(true);
    try {
      setMessage(ANSWERS[await runKyc()]);
    } catch (e) {
      setMessage(e instanceof KycStopped ? e.message || START : 'Something went wrong. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.page}>
      <Text style={styles.message}>{message}</Text>
      <Pressable accessibilityRole="button" style={[styles.button, busy && styles.busy]} disabled={busy} onPress={verify}>
        <Text style={styles.label}>{busy ? 'Please wait' : 'Verify me'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: '#fff' },
  message: { fontSize: 17, textAlign: 'center', marginBottom: 24, color: '#111' },
  button: { backgroundColor: '#0b3d2e', borderRadius: 12, padding: 16, alignItems: 'center' },
  busy: { opacity: 0.5 },
  label: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
