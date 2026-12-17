// Emergency (ICE) screen (DESIGN.md "Emergency screen", plan Decisions "ICE button (Q6)", "History").
// Reads the contact from the scan's encrypted history snapshot, so it works offline and after the
// roster expires. One contact, a "Call" button that opens `tel:`, and no auto-dismiss: it stays
// until the user goes back (or history clears at midnight). Phone numbers and names are never
// logged.
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useMidnightResetSubscription } from '../../app-shell/AppShellProvider';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Icon } from '../../components/Icon';
import { ScreenHeader } from '../../components/ScreenHeader';
import { scanStatusAllowsPersonalData } from '../../domain/scanStatusRules';
import type { EmergencyContact, HistoryEntry } from '../../domain/types';
import { logger } from '../../logging/logger';
import { recordAppActivity } from '../../session/appLock';
import { getById } from '../../storage/historyRepository';
import { useTheme } from '../../theme/ThemeProvider';
import { SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { buildTelephoneUrl, getFirstName } from './emergencyCall';

// "Emergency" must fit on one line next to the heart icon at the largest Dynamic Type sizes;
// uncapped, the 32pt title broke inside the word. 1.5x (48pt) still wraps only between words.
export const EMERGENCY_TITLE_MAX_FONT_SIZE_MULTIPLIER = 1.5;

export interface EmergencyContactScreenProps {
  historyId: string;
}

type EmergencyScanLoadState =
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  | { kind: 'loaded'; historyEntry: HistoryEntry; emergencyContact: EmergencyContact };

async function loadEmergencyScan(historyId: string): Promise<EmergencyScanLoadState> {
  try {
    const historyEntry = await getById(historyId);
    // Unable to verify / Invalid QR rows never carry personal data (Q7); treat them as unavailable.
    if (
      historyEntry === null ||
      historyEntry.emergencyContact === undefined ||
      !scanStatusAllowsPersonalData(historyEntry.status)
    ) {
      return { kind: 'unavailable' };
    }
    return { kind: 'loaded', historyEntry, emergencyContact: historyEntry.emergencyContact };
  } catch (error) {
    // e.g. the device was wiped meanwhile: the scan is gone either way.
    logger.warn('emergency.load_failed', { error });
    return { kind: 'unavailable' };
  }
}

export function EmergencyContactScreen({ historyId }: EmergencyContactScreenProps) {
  const { colors } = useTheme();
  const router = useRouter();
  const safeAreaInsets = useSafeAreaInsets();
  const [loadState, setLoadState] = useState<EmergencyScanLoadState>({ kind: 'loading' });

  useEffect(() => {
    let isCurrentLoad = true;
    void loadEmergencyScan(historyId).then((nextLoadState) => {
      if (isCurrentLoad) setLoadState(nextLoadState);
    });
    return () => {
      isCurrentLoad = false;
    };
  }, [historyId]);

  // History (and with it this scan's snapshot) is cleared at local midnight, even while open.
  useMidnightResetSubscription(() => setLoadState({ kind: 'unavailable' }));

  function handleBackPress() {
    recordAppActivity();
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <ScreenHeader />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: safeAreaInsets.bottom + SPACING.lg },
        ]}
      >
        <View style={styles.titleRow}>
          <Icon name="heart-outline" size={32} color={colors.textPrimary} />
          <Text
            testID="emergency-title"
            accessibilityRole="header"
            maxFontSizeMultiplier={EMERGENCY_TITLE_MAX_FONT_SIZE_MULTIPLIER}
            style={[styles.title, { color: colors.textPrimary }]}
          >
            Emergency details
          </Text>
        </View>

        {loadState.kind === 'loading' && (
          <Text testID="emergency-loading" style={[styles.body, { color: colors.textSecondary }]}>
            Loading…
          </Text>
        )}

        {loadState.kind === 'unavailable' && (
          <Text testID="emergency-unavailable" style={[styles.body, { color: colors.textPrimary }]}>
            This scan is no longer available.
          </Text>
        )}

        {loadState.kind === 'loaded' && (
          <EmergencyContactDetails
            historyEntry={loadState.historyEntry}
            emergencyContact={loadState.emergencyContact}
          />
        )}

        <Button
          testID="emergency-back"
          label="Back"
          variant="secondary"
          onPress={handleBackPress}
        />
      </ScrollView>
    </View>
  );
}

type CallAttemptState = 'idle' | 'calling' | 'call_unavailable';

function EmergencyContactDetails({
  historyEntry,
  emergencyContact,
}: {
  historyEntry: HistoryEntry;
  emergencyContact: EmergencyContact;
}) {
  const { colors } = useTheme();
  const [callAttemptState, setCallAttemptState] = useState<CallAttemptState>('idle');
  // Null when the stored number cannot be dialled safely: no Call button, only the number to dial.
  const telephoneUrl = buildTelephoneUrl(emergencyContact.phone);
  const callUnavailableMessage = `This device can’t place the call. Dial ${emergencyContact.phone} manually.`;

  async function handleCallPress(dialableTelephoneUrl: string) {
    recordAppActivity();
    setCallAttemptState('calling');
    try {
      // No canOpenURL pre-check: it needs LSApplicationQueriesSchemes on iOS and can report false
      // for a dialable number. A device without a dialer rejects openURL instead.
      await Linking.openURL(dialableTelephoneUrl);
      setCallAttemptState('idle');
    } catch (error) {
      logger.warn('emergency.call_failed', { error });
      setCallAttemptState('call_unavailable');
      // The notice appears below the focused Call button; VoiceOver would not read it otherwise.
      AccessibilityInfo.announceForAccessibility(callUnavailableMessage);
    }
  }

  return (
    <>
      <View style={styles.rider}>
        {historyEntry.riderName !== undefined && (
          <Text style={[styles.riderName, { color: colors.textPrimary }]}>
            {historyEntry.riderName}
          </Text>
        )}
        {historyEntry.clubName !== undefined && (
          <Text style={[styles.body, { color: colors.textPrimary }]}>{historyEntry.clubName}</Text>
        )}
      </View>

      <Card style={styles.contactCard}>
        <Text style={[styles.overline, { color: colors.textSecondary }]}>Primary contact</Text>
        <Text style={[styles.contactName, { color: colors.textPrimary }]}>
          {emergencyContact.name}
        </Text>
        <Text selectable style={[styles.contactPhone, { color: colors.textPrimary }]}>
          {emergencyContact.phone}
        </Text>
        {telephoneUrl === null ? (
          <ManualDialNotice message={`Dial ${emergencyContact.phone} manually.`} />
        ) : (
          <Button
            testID="emergency-call"
            label={`Call ${getFirstName(emergencyContact.name)}`}
            accessibilityLabel={`Call ${emergencyContact.name}`}
            leadingIconName="call"
            isLoading={callAttemptState === 'calling'}
            onPress={() => void handleCallPress(telephoneUrl)}
          />
        )}
        {callAttemptState === 'call_unavailable' && (
          <ManualDialNotice message={callUnavailableMessage} />
        )}
      </Card>
    </>
  );
}

function ManualDialNotice({ message }: { message: string }) {
  const { colors } = useTheme();
  return (
    <View testID="emergency-call-unavailable" style={styles.callUnavailable}>
      <Icon name="alert-circle-outline" size={20} color={colors.danger} />
      <Text style={[styles.support, { color: colors.textPrimary }]}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    paddingHorizontal: SPACING.screenHorizontal,
    paddingTop: SPACING.lg,
    gap: SPACING.lg,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
  },
  title: {
    ...TYPOGRAPHY.title,
    flexShrink: 1,
  },
  rider: {
    alignItems: 'center',
    gap: SPACING.xs,
  },
  riderName: {
    ...TYPOGRAPHY.title,
    textAlign: 'center',
  },
  contactCard: {
    gap: SPACING.sm,
  },
  overline: {
    ...TYPOGRAPHY.overline,
  },
  contactName: {
    ...TYPOGRAPHY.section,
  },
  // Larger than body: the number is what a responder reads out or dials by hand.
  contactPhone: {
    ...TYPOGRAPHY.section,
  },
  body: {
    ...TYPOGRAPHY.body,
    textAlign: 'center',
  },
  support: {
    ...TYPOGRAPHY.support,
    flexShrink: 1,
  },
  callUnavailable: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
});
