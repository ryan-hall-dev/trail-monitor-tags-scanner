import { act, renderHook } from '@testing-library/react-native';

import {
  CAMERA_HINT_SECONDS,
  CAMERA_IDLE_RETURN_SECONDS,
  useCameraIdleTimers,
} from '../../../src/features/scanner/useCameraIdleTimers';

let mockIsScreenReaderEnabled = false;
jest.mock('../../../src/accessibility/useIsScreenReaderEnabled', () => ({
  useIsScreenReaderEnabled: () => mockIsScreenReaderEnabled,
}));

const advanceSeconds = (seconds: number) =>
  act(async () => {
    jest.advanceTimersByTime(seconds * 1000);
  });

describe('useCameraIdleTimers', () => {
  const onIdleTimeout = jest.fn();

  beforeEach(() => {
    jest.useFakeTimers();
    onIdleTimeout.mockClear();
    mockIsScreenReaderEnabled = false;
  });
  afterEach(() => jest.useRealTimers());

  const render = (isActive = true) =>
    renderHook((props: { isActive: boolean }) => useCameraIdleTimers({ ...props, onIdleTimeout }), {
      initialProps: { isActive },
    });

  it('shows the hint after the hint delay and calls onIdleTimeout after the idle delay', async () => {
    const { result } = await render();
    await advanceSeconds(CAMERA_HINT_SECONDS - 1);
    expect(result.current.isHintVisible).toBe(false);
    await advanceSeconds(1);
    expect(result.current.isHintVisible).toBe(true);
    await advanceSeconds(CAMERA_IDLE_RETURN_SECONDS - CAMERA_HINT_SECONDS - 1);
    expect(onIdleTimeout).not.toHaveBeenCalled();
    await advanceSeconds(1);
    expect(onIdleTimeout).toHaveBeenCalledTimes(1);
  });

  it('does nothing while inactive', async () => {
    const { result } = await render(false);
    await advanceSeconds(CAMERA_IDLE_RETURN_SECONDS * 2);
    expect(result.current.isHintVisible).toBe(false);
    expect(onIdleTimeout).not.toHaveBeenCalled();
  });

  it('going inactive hides the hint and resets both timers from full on reactivation', async () => {
    const { result, rerender } = await render();
    await advanceSeconds(CAMERA_HINT_SECONDS);
    expect(result.current.isHintVisible).toBe(true);
    await rerender({ isActive: false });
    expect(result.current.isHintVisible).toBe(false);
    await advanceSeconds(CAMERA_IDLE_RETURN_SECONDS * 2);
    expect(onIdleTimeout).not.toHaveBeenCalled();

    await rerender({ isActive: true });
    await advanceSeconds(CAMERA_HINT_SECONDS - 1);
    expect(result.current.isHintVisible).toBe(false);
    await advanceSeconds(1);
    expect(result.current.isHintVisible).toBe(true);
    await advanceSeconds(CAMERA_IDLE_RETURN_SECONDS - CAMERA_HINT_SECONDS);
    expect(onIdleTimeout).toHaveBeenCalledTimes(1);
  });

  it('notifyDecoded hides the hint and restarts both timers', async () => {
    const { result } = await render();
    await advanceSeconds(CAMERA_HINT_SECONDS);
    expect(result.current.isHintVisible).toBe(true);
    await act(async () => result.current.notifyDecoded());
    expect(result.current.isHintVisible).toBe(false);
    await advanceSeconds(CAMERA_HINT_SECONDS - 1);
    expect(result.current.isHintVisible).toBe(false);
    await advanceSeconds(1);
    expect(result.current.isHintVisible).toBe(true);
    await advanceSeconds(CAMERA_IDLE_RETURN_SECONDS - CAMERA_HINT_SECONDS - 1);
    expect(onIdleTimeout).not.toHaveBeenCalled();
    await advanceSeconds(1);
    expect(onIdleTimeout).toHaveBeenCalledTimes(1);
  });

  it('notifyActivity resets only the idle timer', async () => {
    const { result } = await render();
    await advanceSeconds(CAMERA_HINT_SECONDS);
    expect(result.current.isHintVisible).toBe(true);
    await advanceSeconds(30);
    await act(async () => result.current.notifyActivity());
    expect(result.current.isHintVisible).toBe(true);
    await advanceSeconds(CAMERA_IDLE_RETURN_SECONDS - 1);
    expect(onIdleTimeout).not.toHaveBeenCalled();
    await advanceSeconds(1);
    expect(onIdleTimeout).toHaveBeenCalledTimes(1);
  });

  it('notifyActivity and notifyDecoded are no-ops while inactive', async () => {
    const { result } = await render(false);
    await act(async () => {
      result.current.notifyActivity();
      result.current.notifyDecoded();
    });
    await advanceSeconds(CAMERA_IDLE_RETURN_SECONDS * 2);
    expect(onIdleTimeout).not.toHaveBeenCalled();
    expect(result.current.isHintVisible).toBe(false);
  });

  it('a screen-reader answer arriving mid-session does not reset the hint timer or hide the hint', async () => {
    const { result, rerender } = await render();
    await advanceSeconds(CAMERA_HINT_SECONDS - 1);
    mockIsScreenReaderEnabled = true;
    await rerender({ isActive: true });
    await advanceSeconds(1);
    expect(result.current.isHintVisible).toBe(true);

    await advanceSeconds(CAMERA_IDLE_RETURN_SECONDS * 2);
    expect(result.current.isHintVisible).toBe(true);
    expect(onIdleTimeout).not.toHaveBeenCalled();
  });

  it('never calls onIdleTimeout with a screen reader on, but the hint still shows', async () => {
    mockIsScreenReaderEnabled = true;
    const { result } = await render();
    await advanceSeconds(CAMERA_HINT_SECONDS);
    expect(result.current.isHintVisible).toBe(true);
    await act(async () => result.current.notifyActivity());
    await advanceSeconds(CAMERA_IDLE_RETURN_SECONDS * 2);
    expect(onIdleTimeout).not.toHaveBeenCalled();
  });

  it('a changing onIdleTimeout callback does not reset the timers and the latest one is called', async () => {
    const firstCallback = jest.fn();
    const latestCallback = jest.fn();
    const { rerender } = await renderHook(
      ({ callback }: { callback: () => void }) =>
        useCameraIdleTimers({ isActive: true, onIdleTimeout: callback }),
      { initialProps: { callback: firstCallback } },
    );
    await advanceSeconds(CAMERA_IDLE_RETURN_SECONDS - 1);
    await rerender({ callback: latestCallback });
    await advanceSeconds(1);
    expect(firstCallback).not.toHaveBeenCalled();
    expect(latestCallback).toHaveBeenCalledTimes(1);
  });
});
