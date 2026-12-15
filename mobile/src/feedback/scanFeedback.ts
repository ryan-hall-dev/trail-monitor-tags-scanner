// Sound + haptic feedback for a scan result (DESIGN.md "Motion and feedback", plan Q18).
// - Haptics: success for valid, error for revoked, warning for the rest. They fire whenever the
//   haptics toggle is on, regardless of the silent switch.
// - Sound: success chirp for valid, warning double tone otherwise. The audio session uses
//   `playsInSilentMode: false`, so the iOS silent switch mutes it.
// Feedback is a nicety: failures are logged and never thrown into the scan flow.
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import { NotificationFeedbackType, notificationAsync } from 'expo-haptics';

import type { ScanStatus } from '../domain/types';
import { logger } from '../logging/logger';
import type { AppSettings } from '../storage/settingsStorage';

type FeedbackSound = 'success' | 'warning';

interface ScanFeedbackPattern {
  sound: FeedbackSound;
  hapticType: NotificationFeedbackType;
}

export const SCAN_FEEDBACK_PATTERN_BY_STATUS: Readonly<Record<ScanStatus, ScanFeedbackPattern>> = {
  valid: { sound: 'success', hapticType: NotificationFeedbackType.Success },
  expired: { sound: 'warning', hapticType: NotificationFeedbackType.Warning },
  revoked: { sound: 'warning', hapticType: NotificationFeedbackType.Error },
  unable_to_verify: { sound: 'warning', hapticType: NotificationFeedbackType.Warning },
  invalid_qr: { sound: 'warning', hapticType: NotificationFeedbackType.Warning },
};

export type ScanFeedbackSettings = Pick<AppSettings, 'soundEnabled' | 'hapticsEnabled'>;

type FeedbackPlayers = Record<FeedbackSound, AudioPlayer>;

let feedbackPlayersPromise: Promise<FeedbackPlayers> | undefined;

async function createFeedbackPlayers(): Promise<FeedbackPlayers> {
  // mixWithOthers: a short cue must not pause the marshal's music or a call.
  await setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' });
  // Metro resolves bundled assets only through require().
  return {
    success: createAudioPlayer(require('../../assets/sounds/scan-success.wav') as number),
    warning: createAudioPlayer(require('../../assets/sounds/scan-warning.wav') as number),
  };
}

// Set up once and shared; a failed setup clears the cache so the next scan retries.
function loadFeedbackPlayers(): Promise<FeedbackPlayers> {
  if (feedbackPlayersPromise === undefined) {
    feedbackPlayersPromise = createFeedbackPlayers().catch((error: unknown) => {
      feedbackPlayersPromise = undefined;
      throw error;
    });
  }
  return feedbackPlayersPromise;
}

async function playFeedbackSound(sound: FeedbackSound): Promise<void> {
  const player = (await loadFeedbackPlayers())[sound];
  // Preloaded players are replayed from the start rather than recreated per scan.
  await player.seekTo(0);
  player.play();
}

async function runWithoutThrowing(failureEvent: string, action: () => Promise<void>) {
  try {
    await action();
  } catch (error) {
    logger.warn(failureEvent, { error });
  }
}

/**
 * Sets the audio mode and preloads both sounds. Call early (e.g. when the scanner mounts with sound
 * on) so the first scan plays without a load delay; playScanFeedback does it lazily otherwise.
 * Never rejects.
 */
export function prepareScanFeedbackSounds(): Promise<void> {
  return runWithoutThrowing('feedback.sound_setup_failed', async () => {
    await loadFeedbackPlayers();
  });
}

/** Plays the sound and haptic for a scan result, per the toggles. Never rejects. */
export async function playScanFeedback(
  status: ScanStatus,
  settings: ScanFeedbackSettings,
): Promise<void> {
  const pattern = SCAN_FEEDBACK_PATTERN_BY_STATUS[status];
  const pendingFeedback: Promise<void>[] = [];
  if (settings.hapticsEnabled) {
    pendingFeedback.push(
      runWithoutThrowing('feedback.haptic_failed', () => notificationAsync(pattern.hapticType)),
    );
  }
  if (settings.soundEnabled) {
    pendingFeedback.push(
      runWithoutThrowing('feedback.sound_failed', () => playFeedbackSound(pattern.sound)),
    );
  }
  await Promise.all(pendingFeedback);
}

/** Test-only: releases the preloaded players so the next call sets up from scratch. */
export async function resetScanFeedbackForTests(): Promise<void> {
  const players = await feedbackPlayersPromise?.catch(() => undefined);
  feedbackPlayersPromise = undefined;
  players?.success.release();
  players?.warning.release();
}
