import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ListGroup, Row, SectionFooter, SectionTitle } from '@/components/card';
import { ScreenScroll } from '@/components/screen';
import { toast } from '@/components/toast';
import { Spacing } from '@/constants/theme';
import { getHealthStatus, type HealthKindStatus } from '@/db/health';
import { useLiveQuery } from '@/db/live';
import { formatNumber } from '@/lib/format';
import { HEALTH_KINDS, sleepStage } from '@/lib/health';
import { haptics } from '@/services/haptics';
import { importHealthInbox } from '@/services/health-inbox';
import { connectHealthKit, healthKitFailure, healthKitState, syncHealthKit, type HealthKitState } from '@/services/healthkit';
import { AppText } from '@/components/app-text';

const ORDER = Object.keys(HEALTH_KINDS) as (keyof typeof HEALTH_KINDS)[];

/** "oggi 10:24", "ieri 23:40", "28/11 07:02". */
function when(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86_400_000);
  const time = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === today.toDateString()) return `oggi ${time}`;
  if (d.toDateString() === yesterday.toDateString()) return `ieri ${time}`;
  return `${d.getDate()}/${d.getMonth() + 1} ${time}`;
}

function lastValue(s: HealthKindStatus): string {
  const meta = HEALTH_KINDS[s.kind];
  if (s.kind === 'sleep') return s.text ?? '';
  if (s.value === null) return s.text ?? '';
  return `${formatNumber(s.value, s.value < 10 ? 2 : 0)}${meta.unit ? ` ${meta.unit}` : ''}`;
}

/**
 * Apple Watch and Health: what has arrived through Shortcuts, kind by kind, and when. The way to
 * see that the automations work.
 */
export default function HealthScreen() {
  const db = useSQLiteContext();
  const { data } = useLiveQuery('health-status', getHealthStatus, ['body']);
  const [busy, setBusy] = useState(false);
  const [direct, setDirect] = useState<HealthKitState | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  useEffect(() => {
    void healthKitState(db).then(setDirect);
  }, [db]);

  // Straight from Health: Health asks once what Fuel may read, then everything comes by itself.
  const connect = async () => {
    setBusy(true);
    setFailure(null);
    try {
      await connectHealthKit(db);
      setDirect('connected');
      const added = await syncHealthKit(db);
      haptics.success();
      toast.show(added > 0 ? `${added} dati da Salute` : 'Collegato a Salute', 'heart.fill');
    } catch (e) {
      setFailure(healthKitFailure(e));
      haptics.error();
    } finally {
      setBusy(false);
    }
  };
  const byKind = new Map((data ?? []).map((s) => [s.kind, s]));
  const arrived = ORDER.filter((k) => byKind.has(k));

  const readNow = async () => {
    setBusy(true);
    try {
      const { added } = await importHealthInbox(db);
      const fromHealth = direct === 'connected' ? await syncHealthKit(db) : 0;
      haptics.success();
      toast.show(added + fromHealth === 0 ? 'Niente di nuovo' : `${added + fromHealth} dati nuovi`, 'heart.text.square');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScreenScroll>
      {direct === 'not-asked' ? (
        <>
          <View style={styles.button}>
            <Button title="Collega Apple Salute" loading={busy} onPress={() => void connect()} />
          </View>
          <SectionFooter>
            Fuel legge da Salute le calorie bruciate, il battito, il sonno e gli allenamenti del Watch. Salute ti chiede cosa
            permettere: consenti tutto.
          </SectionFooter>
          {failure ? (
            <AppText variant="footnote" tone="danger" style={styles.failure}>
              {failure}
            </AppText>
          ) : null}
        </>
      ) : null}
      <SectionTitle>Arrivati</SectionTitle>
      {arrived.length > 0 ? (
        <ListGroup>
          {arrived.map((kind) => {
            const s = byKind.get(kind)!;
            const stage = kind === 'sleep' ? sleepStage(s.text) : null;
            return (
              <Row
                key={kind}
                title={HEALTH_KINDS[kind].label}
                subtitle={`${formatNumber(s.count, 0)} campioni · arrivati ${when(s.receivedAt)}`}
                detail={stage ? s.text ?? '' : lastValue(s)}
              />
            );
          })}
        </ListGroup>
      ) : (
        <SectionFooter>Ancora niente. Qui vedi ogni dato di Salute e quando è arrivato.</SectionFooter>
      )}
      <SectionFooter>
        {direct === 'connected'
          ? 'Collegato a Salute: Fuel legge i dati nuovi ogni volta che si apre. Restano sul telefono, fuori dal backup, perché Salute li tiene già.'
          : 'Senza il collegamento diretto, i dati arrivano da Comandi Rapidi con l’azione «Invia dati di Salute a Fuel». Restano sul telefono, fuori dal backup.'}
      </SectionFooter>
      <View style={styles.button}>
        <Button title="Leggi adesso" variant="tinted" loading={busy} onPress={() => void readNow()} />
      </View>
    </ScreenScroll>
  );
}

const styles = StyleSheet.create({
  button: { paddingTop: Spacing.md },
  failure: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.sm },
});
