/**
 * Gemini: the key, a test of the connection and the last requests with their times. When a
 * question stays loading, this says where: no answer at all, a limit, a model that is slow.
 */
import { Stack, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { ListGroup, Row, SectionFooter, SectionTitle } from '@/components/card';
import { KeyForm } from '@/components/coach-chat';
import { ScreenScroll } from '@/components/screen';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { haptics } from '@/services/haptics';
import { clearGeminiLog, coachFailure, forgetCoachKey, testGemini, useCoachKey, useGeminiLog, type GeminiLogEntry } from '@/services/coach';

export default function GeminiScreen() {
  const { key } = useCoachKey();
  return key ? <Gemini /> : <KeyForm />;
}

type Test = { phase: 'idle' } | { phase: 'running' } | { phase: 'done'; text: string; ok: boolean };

function Gemini() {
  const router = useRouter();
  const { key, model } = useCoachKey();
  const entries = useGeminiLog();
  const [test, setTest] = useState<Test>({ phase: 'idle' });
  const running = useRef<AbortController | null>(null);

  const run = async () => {
    const controller = new AbortController();
    running.current = controller;
    setTest({ phase: 'running' });
    try {
      const result = await testGemini(controller.signal);
      haptics.success();
      setTest({
        phase: 'done',
        ok: true,
        text: `Risponde in ${seconds(result.ms)}: «${result.answer.slice(0, 40)}». Modelli: ${result.models.join(', ')}.${result.waiting > 0 ? ` In coda c’erano ${result.waiting} domande.` : ''}`,
      });
    } catch (e) {
      haptics.error();
      setTest({ phase: 'done', ok: false, text: coachFailure(e) });
    } finally {
      running.current = null;
    }
  };

  const leave = () =>
    Alert.alert('Togliere la chiave?', 'Gemini smette di rispondere finché non ne incolli una.', [
      { text: 'Annulla', style: 'cancel' },
      {
        text: 'Togli',
        style: 'destructive',
        onPress: () => {
          forgetCoachKey();
          router.back();
        },
      },
    ]);

  return (
    <ScreenScroll>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon="ellipsis" accessibilityLabel="Altro">
          <Stack.Toolbar.MenuAction icon="trash" onPress={clearGeminiLog}>
            Svuota il registro
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction icon="key" destructive onPress={leave}>
            Togli la chiave
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>

      <ListGroup>
        <Row title="Chiave" detail={key ? `…${key.slice(-4)}` : '—'} chevron={false} />
        <Row title="Modello" detail={model ?? '—'} chevron={false} />
      </ListGroup>
      <View style={styles.actions}>
        {test.phase === 'running' ? (
          <Button title="Ferma la prova" variant="plain" onPress={() => running.current?.abort()} />
        ) : (
          <Button title="Prova la connessione" onPress={() => void run()} />
        )}
      </View>
      {test.phase === 'running' ? (
        <View style={styles.running}>
          <ActivityIndicator />
        </View>
      ) : test.phase === 'done' ? (
        <SectionFooter>
          <AppText variant="footnote" tone={test.ok ? 'accent' : 'warning'}>
            {test.text}
          </AppText>
        </SectionFooter>
      ) : null}

      <SectionTitle>Ultime chiamate</SectionTitle>
      {entries.length === 0 ? (
        <SectionFooter>Ancora nessuna.</SectionFooter>
      ) : (
        <ListGroup>
          {entries.map((entry, index) => (
            <LogRow key={`${entry.at}-${index}`} entry={entry} />
          ))}
        </ListGroup>
      )}
    </ScreenScroll>
  );
}

function LogRow({ entry }: { entry: GeminiLogEntry }) {
  const theme = useTheme();
  const ok = entry.status >= 200 && entry.status < 300 && !entry.note;
  const status = entry.status === -1 ? 'annullata' : entry.status === 0 ? 'nessuna risposta' : String(entry.status);
  const time = new Date(entry.at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const times = entry.ms > 0 ? [entry.firstMs !== null ? `primo dato ${seconds(entry.firstMs)}` : null, `fine ${seconds(entry.ms)}`].filter(Boolean).join(' · ') : null;
  return (
    <View style={[styles.row, { borderBottomColor: theme.separator }]}>
      <View style={styles.rowTop}>
        <AppText variant="subhead" weight="600" numberOfLines={1} style={styles.flex}>
          {entry.what}
        </AppText>
        <AppText variant="footnote" weight="600" tone={ok ? 'accent' : 'warning'} numeric>
          {status}
        </AppText>
      </View>
      <AppText variant="footnote" tone="textSecondary" numeric>
        {[time, times].filter(Boolean).join(' · ')}
      </AppText>
      {entry.note ? (
        <AppText variant="footnote" tone="warning" numberOfLines={3}>
          {entry.note}
        </AppText>
      ) : null}
    </View>
  );
}

function seconds(ms: number): string {
  return `${(ms / 1000).toLocaleString('it-IT', { maximumFractionDigits: 1 })} s`;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  actions: { marginTop: Spacing.lg },
  running: { paddingVertical: Spacing.md },
  row: { paddingHorizontal: Spacing.lg, paddingVertical: Spacing.sm, gap: 2, borderBottomWidth: StyleSheet.hairlineWidth },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
});
