import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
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
  const byKind = new Map((data ?? []).map((s) => [s.kind, s]));
  const arrived = ORDER.filter((k) => byKind.has(k));

  const readNow = async () => {
    setBusy(true);
    try {
      const { files, added } = await importHealthInbox(db);
      haptics.success();
      toast.show(files === 0 ? 'Niente di nuovo da Comandi Rapidi' : `${added} dati nuovi`, 'heart.text.square');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScreenScroll>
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
        <SectionFooter>Ancora niente. Quando le automazioni di Comandi Rapidi partono, qui vedi ogni dato e quando è arrivato.</SectionFooter>
      )}
      <SectionFooter>
        Comandi Rapidi legge Salute e passa i dati a Fuel con l’azione «Invia dati di Salute a Fuel». Restano solo sul
        telefono: non vanno nel backup, perché Salute li tiene già.
      </SectionFooter>
      <View style={styles.button}>
        <Button title="Leggi adesso" variant="tinted" loading={busy} onPress={() => void readNow()} />
      </View>
    </ScreenScroll>
  );
}

const styles = StyleSheet.create({
  button: { paddingTop: Spacing.md },
});
