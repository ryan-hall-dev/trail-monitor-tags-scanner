import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { NotificationFeedbackType, notificationAsync } from 'expo-haptics';

import type { ScanStatus } from '../../src/domain/types';
import {
  playScanFeedback,
  prepareScanFeedbackSounds,
  resetScanFeedbackForTests,
} from '../../src/feedback/scanFeedback';
import { logger } from '../../src/logging/logger';

// jest-expo stubs every asset as `1`; give each sound a distinct stub so the fake players (which
// remember their source) can be told apart.
jest.mock('../../assets/sounds/scan-success.wav', () => 'scan-success');
jest.mock('../../assets/sounds/scan-warning.wav', () => 'scan-warning');

interface FakeAudioPlayer {
  source: unknown;
  seekTo: jest.Mock;
  play: jest.Mock;
  release: jest.Mock;
}

jest.mock('expo-audio', () => ({
  setAudioModeAsync: jest.fn(() => Promise.resolve()),
  createAudioPlayer: jest.fn((source: unknown) => ({
    source,
    seekTo: jest.fn(() => Promise.resolve()),
    play: jest.fn(),
    release: jest.fn(),
  })),
}));

jest.mock('expo-haptics', () => ({
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
  notificationAsync: jest.fn(() => Promise.resolve()),
}));

const mockedSetAudioModeAsync = jest.mocked(setAudioModeAsync);
const mockedCreateAudioPlayer = jest.mocked(createAudioPlayer);
const mockedNotificationAsync = jest.mocked(notificationAsync);

const SOUND_AND_HAPTICS_ON = { soundEnabled: true, hapticsEnabled: true };

function createdPlayers(): FakeAudioPlayer[] {
  return mockedCreateAudioPlayer.mock.results.map((result) => result.value as FakeAudioPlayer);
}

function playerForSoundFile(soundFileName: string): FakeAudioPlayer {
  const player = createdPlayers().find((candidate) => candidate.source === soundFileName);
  if (player === undefined) throw new Error(`No player was created for ${soundFileName}`);
  return player;
}

function playedSoundFileNames(): string[] {
  return createdPlayers()
    .filter((player) => player.play.mock.calls.length > 0)
    .map((player) => String(player.source));
}

describe('playScanFeedback', () => {
  beforeEach(async () => {
    await resetScanFeedbackForTests();
    jest.clearAllMocks();
  });

  it.each<[ScanStatus, string, NotificationFeedbackType]>([
    ['valid', 'scan-success', NotificationFeedbackType.Success],
    ['expired', 'scan-warning', NotificationFeedbackType.Warning],
    ['revoked', 'scan-warning', NotificationFeedbackType.Error],
    ['unable_to_verify', 'scan-warning', NotificationFeedbackType.Warning],
    ['invalid_qr', 'scan-warning', NotificationFeedbackType.Warning],
  ])('plays the %s pattern: %s sound and %s haptic', async (status, soundFile, hapticType) => {
    await playScanFeedback(status, SOUND_AND_HAPTICS_ON);

    expect(playedSoundFileNames()).toEqual([soundFile]);
    expect(mockedNotificationAsync).toHaveBeenCalledTimes(1);
    expect(mockedNotificationAsync).toHaveBeenCalledWith(hapticType);
  });

  it('sets an audio mode that respects the silent switch and mixes with other audio', async () => {
    await playScanFeedback('valid', SOUND_AND_HAPTICS_ON);

    expect(mockedSetAudioModeAsync).toHaveBeenCalledWith(
      expect.objectContaining({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' }),
    );
  });

  it('preloads the two players once and replays them from the start', async () => {
    await prepareScanFeedbackSounds();
    await playScanFeedback('valid', SOUND_AND_HAPTICS_ON);
    await playScanFeedback('valid', SOUND_AND_HAPTICS_ON);
    await playScanFeedback('expired', SOUND_AND_HAPTICS_ON);

    expect(mockedSetAudioModeAsync).toHaveBeenCalledTimes(1);
    expect(mockedCreateAudioPlayer).toHaveBeenCalledTimes(2);
    const successPlayer = playerForSoundFile('scan-success');
    expect(successPlayer.play).toHaveBeenCalledTimes(2);
    expect(successPlayer.seekTo).toHaveBeenCalledWith(0);
    expect(successPlayer.seekTo.mock.invocationCallOrder[1]).toBeLessThan(
      successPlayer.play.mock.invocationCallOrder[1],
    );
    expect(playerForSoundFile('scan-warning').play).toHaveBeenCalledTimes(1);
  });

  it('plays no sound and sets up no audio when sound is off, but still fires the haptic', async () => {
    await playScanFeedback('valid', { soundEnabled: false, hapticsEnabled: true });

    expect(mockedSetAudioModeAsync).not.toHaveBeenCalled();
    expect(mockedCreateAudioPlayer).not.toHaveBeenCalled();
    expect(mockedNotificationAsync).toHaveBeenCalledWith(NotificationFeedbackType.Success);
  });

  it('fires no haptic when haptics are off, but still plays the sound', async () => {
    await playScanFeedback('revoked', { soundEnabled: true, hapticsEnabled: false });

    expect(mockedNotificationAsync).not.toHaveBeenCalled();
    expect(playedSoundFileNames()).toEqual(['scan-warning']);
  });

  it('does nothing when both are off', async () => {
    await playScanFeedback('expired', { soundEnabled: false, hapticsEnabled: false });

    expect(mockedNotificationAsync).not.toHaveBeenCalled();
    expect(mockedCreateAudioPlayer).not.toHaveBeenCalled();
  });

  it('swallows and logs a haptic failure, and still plays the sound', async () => {
    const warnSpy = jest.spyOn(logger, 'warn');
    mockedNotificationAsync.mockRejectedValueOnce(new Error('haptic engine unavailable'));

    await expect(playScanFeedback('valid', SOUND_AND_HAPTICS_ON)).resolves.toBeUndefined();

    expect(warnSpy).toHaveBeenCalledWith('feedback.haptic_failed', expect.any(Object));
    expect(playedSoundFileNames()).toEqual(['scan-success']);
  });

  it('swallows and logs an audio setup failure, still fires the haptic, and retries setup', async () => {
    const warnSpy = jest.spyOn(logger, 'warn');
    mockedSetAudioModeAsync.mockRejectedValueOnce(new Error('audio session busy'));

    await expect(playScanFeedback('valid', SOUND_AND_HAPTICS_ON)).resolves.toBeUndefined();

    expect(warnSpy).toHaveBeenCalledWith('feedback.sound_failed', expect.any(Object));
    expect(mockedNotificationAsync).toHaveBeenCalledWith(NotificationFeedbackType.Success);

    await playScanFeedback('valid', SOUND_AND_HAPTICS_ON);
    expect(mockedSetAudioModeAsync).toHaveBeenCalledTimes(2);
    expect(playedSoundFileNames()).toEqual(['scan-success']);
  });

  it('swallows and logs a playback failure', async () => {
    const warnSpy = jest.spyOn(logger, 'warn');
    mockedCreateAudioPlayer.mockImplementationOnce(
      () =>
        ({
          source: 'broken',
          seekTo: jest.fn(() => Promise.reject(new Error('player not ready'))),
          play: jest.fn(),
          release: jest.fn(),
        }) as unknown as ReturnType<typeof createAudioPlayer>,
    );

    await expect(playScanFeedback('valid', SOUND_AND_HAPTICS_ON)).resolves.toBeUndefined();

    expect(warnSpy).toHaveBeenCalledWith('feedback.sound_failed', expect.any(Object));
  });

  it('prepareScanFeedbackSounds never rejects and logs the setup failure', async () => {
    const warnSpy = jest.spyOn(logger, 'warn');
    mockedSetAudioModeAsync.mockRejectedValueOnce(new Error('audio session busy'));

    await expect(prepareScanFeedbackSounds()).resolves.toBeUndefined();

    expect(warnSpy).toHaveBeenCalledWith('feedback.sound_setup_failed', expect.any(Object));
  });
});
