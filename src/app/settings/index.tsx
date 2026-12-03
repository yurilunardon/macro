import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { Stack, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { ActivityIndicator, Alert, Linking, Switch } from 'react-native';

import { ListGroup, Row, SectionFooter, SectionTitle } from '@/components/card';
import { Icon } from '@/components/icon';
import { ScreenScroll } from '@/components/screen';
import { toast } from '@/components/toast';
import { pickBackup, restoreBackup, shareBackup } from '@/db/backup';
import { exportBodyCsv, exportDiaryCsv } from '@/db/export';
import { useLiveQuery } from '@/db/live';
import { getSetting, setSetting } from '@/db/settings';
import { useExerciseNames } from '@/hooks/use-exercise-names';
import { useTheme } from '@/hooks/use-theme';
import { BackupFormatError } from '@/lib/backup';
import { formatCloudTime } from '@/lib/cloud';
import { useCloudBackup } from '@/services/cloud-backup';
import { haptics } from '@/services/haptics';

const BACKUP_REMINDER_DAYS = 7;

function backupStatus(lastBackupAt: string | null): { text: string; stale: boolean } {
  if (!lastBackupAt) return { text: 'Non hai ancora esportato un backup.', stale: true };
  const days = Math.floor((Date.now() - new Date(lastBackupAt).getTime()) / 86_400_000);
  const when = days <= 0 ? 'oggi' : days === 1 ? 'ieri' : `${days} giorni fa`;
  // The share sheet does not say whether the file was saved, so this is the last export attempt.
  return { text: `Ultima esportazione: ${when}.`, stale: days >= BACKUP_REMINDER_DAYS };
}

export default function SettingsScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const theme = useTheme();
  const { language } = useExerciseNames();
  const cloud = useCloudBackup();
  const [busy, setBusy] = useState<'export' | 'import' | 'csv' | null>(null);

  const { data } = useLiveQuery('settings', async (database) => {
    const [lastBackupAt, counts] = await Promise.all([
      getSetting(database, 'lastBackupAt'),
      database.getFirstAsync<{ entries: number; foods: number; recipes: number; meals: number }>(
        `SELECT (SELECT COUNT(*) FROM entries) AS entries, (SELECT COUNT(*) FROM foods) AS foods,
           (SELECT COUNT(*) FROM recipes) AS recipes, (SELECT COUNT(*) FROM saved_meals) AS meals`,
      ),
    ]);
    return { lastBackupAt, counts };
  }, ['food', 'settings']);

  const status = backupStatus(data?.lastBackupAt ?? null);
  const cloudStatus = !cloud.session
    ? 'Non attivo: tocca per accedere'
    : cloud.error
      ? cloud.error
      : !cloud.auto
        ? 'In pausa'
        : cloud.savedAt
          ? `Ultima copia ${formatCloudTime(cloud.savedAt)}`
          : 'Attivo';

  const exportCsv = async (which: 'diary' | 'body') => {
    setBusy('csv');
    try {
      const result = which === 'diary' ? await exportDiaryCsv(db) : await exportBodyCsv(db);
      if (result === 'unavailable') Alert.alert('Condivisione non disponibile su questo dispositivo.');
    } catch {
      Alert.alert('Esportazione non riuscita', 'Riprova tra un momento.');
    } finally {
      setBusy(null);
    }
  };

  const exportBackup = async () => {
    setBusy('export');
    try {
      const result = await shareBackup(db);
      if (result === 'unavailable') Alert.alert('Condivisione non disponibile su questo dispositivo.');
    } catch {
      Alert.alert('Backup non riuscito', 'Riprova tra un momento.');
    } finally {
      setBusy(null);
    }
  };

  const importBackup = async () => {
    setBusy('import');
    try {
      const picked = await pickBackup();
      if (!picked) return;
      const { backup, fileName } = picked;
      const exported = backup.exportedAt ? new Date(backup.exportedAt).toLocaleString('it-IT') : 'data sconosciuta';
      Alert.alert(
        'Sostituire tutti i dati?',
        `${fileName}\nCreato il ${exported}\n${backup.entries.length} voci di diario, ${backup.foods.length} alimenti, ${backup.weights.length} pesate.\n\nI dati attuali del telefono verranno cancellati.`,
        [
          { text: 'Annulla', style: 'cancel' },
          {
            text: 'Ripristina',
            style: 'destructive',
            onPress: async () => {
              try {
                await restoreBackup(db, backup);
                haptics.success();
                toast.show('Backup ripristinato');
              } catch {
                Alert.alert('Ripristino non riuscito', 'I dati del telefono non sono stati modificati.');
              }
            },
          },
        ],
      );
    } catch (error) {
      Alert.alert(
        'File non valido',
        error instanceof BackupFormatError ? error.message : 'Non riesco a leggere questo file.',
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <ScreenScroll>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon="xmark" accessibilityLabel="Chiudi" onPress={() => router.back()} />
      </Stack.Toolbar>

      <SectionTitle>Notifiche</SectionTitle>
      <ListGroup>
        <Row
          title="Promemoria"
          subtitle="Integratori, pesata, pasti, scadenza"
          icon={<Icon name="bell.fill" size={20} tone="accent" />}
          onPress={() => router.push('/settings/reminders')}
        />
      </ListGroup>

      <SectionTitle>Allenamento</SectionTitle>
      <ListGroup>
        <Row
          title="Apple Watch e Salute"
          subtitle="Calorie, battito e sonno da Comandi Rapidi"
          icon={<Icon name="applewatch" size={20} tone="accent" />}
          onPress={() => router.push('/settings/health')}
        />
        <Row
          title="Nomi degli esercizi in inglese"
          subtitle={language === 'en' ? 'Bench press, poi Panca piana' : 'Panca piana, poi Bench press'}
          chevron={false}
          detail={
            <Switch
              value={language === 'en'}
              onValueChange={(english) => {
                haptics.selection();
                void setSetting(db, 'exerciseNames', english ? 'en' : 'it');
              }}
              trackColor={{ true: theme.accent }}
              accessibilityLabel="Nomi degli esercizi in inglese"
            />
          }
        />
      </ListGroup>

      <SectionTitle>Gemini</SectionTitle>
      <ListGroup>
        <Row
          title="Gemini"
          subtitle="Chiave, prova della connessione, ultime chiamate"
          icon={<Icon name="sparkles" size={20} tone="accent" />}
          onPress={() => router.push('/settings/gemini')}
        />
      </ListGroup>

      <SectionTitle>Backup</SectionTitle>
      <ListGroup>
        <Row
          title="Backup online"
          subtitle={cloudStatus}
          icon={<Icon name="icloud.fill" size={20} tone={cloud.session && !cloud.error && cloud.auto ? 'accent' : 'warning'} />}
          onPress={() => router.push('/settings/cloud')}
        />
        <Row
          title="Esporta backup"
          subtitle={status.text}
          icon={<Icon name="square.and.arrow.up" size={20} tone={status.stale ? 'warning' : 'accent'} />}
          detail={busy === 'export' ? <ActivityIndicator /> : undefined}
          onPress={busy ? undefined : () => void exportBackup()}
          chevron={false}
        />
        <Row
          title="Ripristina da un backup"
          icon={<Icon name="arrow.counterclockwise" size={20} tone="accent" />}
          detail={busy === 'import' ? <ActivityIndicator /> : undefined}
          onPress={busy ? undefined : () => void importBackup()}
          chevron={false}
        />
        <Row
          title="Diario in CSV"
          subtitle="Per Excel o Numbers"
          icon={<Icon name="tablecells" size={20} tone="accent" />}
          detail={busy === 'csv' ? <ActivityIndicator /> : undefined}
          onPress={busy ? undefined : () => void exportCsv('diary')}
          chevron={false}
        />
        <Row
          title="Peso e misure in CSV"
          icon={<Icon name="tablecells" size={20} tone="accent" />}
          onPress={busy ? undefined : () => void exportCsv('body')}
          chevron={false}
        />
      </ListGroup>
      <SectionFooter>
        {`Il backup online salva da solo una copia al giorno nel tuo Supabase: se perdi il telefono, accedi dal nuovo e la ripristini. Il file è una copia in più, da mettere dove vuoi con «Salva su File».${
          data?.counts ? `\n\nSul telefono: ${data.counts.entries} voci di diario, ${data.counts.foods} alimenti.` : ''
        }`}
      </SectionFooter>

      <SectionTitle>Informazioni</SectionTitle>
      <ListGroup>
        <Row
          title="Dati prodotti: Open Food Facts"
          subtitle="Database libero, licenza ODbL"
          icon={<Icon name="globe" size={20} tone="accent" />}
          onPress={() => void Linking.openURL('https://it.openfoodfacts.org')}
        />
        <Row
          title="Alimenti base: USDA FoodData Central"
          subtitle="Valori medi, pubblico dominio"
          icon={<Icon name="leaf.fill" size={20} tone="accent" />}
          onPress={() => void Linking.openURL('https://fdc.nal.usda.gov')}
        />
        <Row title="Versione" detail={Constants.expoConfig?.version ?? '—'} />
        {Updates.createdAt && !Updates.isEmbeddedLaunch ? (
          <Row
            title="Ultimo aggiornamento"
            detail={Updates.createdAt.toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
          />
        ) : null}
      </ListGroup>
    </ScreenScroll>
  );
}
