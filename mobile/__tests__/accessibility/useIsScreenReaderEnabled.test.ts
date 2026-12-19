import { act, renderHook } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

import { useIsScreenReaderEnabled } from '../../src/accessibility/useIsScreenReaderEnabled';
import { logger } from '../../src/logging/logger';

describe('useIsScreenReaderEnabled', () => {
  afterEach(() => jest.restoreAllMocks());

  it('reads the initial state and follows change events, removing the subscription on unmount', async () => {
    jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
    const remove = jest.fn();
    let emitChange: (isEnabled: boolean) => void = () => {};
    jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((
      _name: string,
      listener: (isEnabled: boolean) => void,
    ) => {
      emitChange = listener;
      return { remove };
    }) as never);

    const { result, unmount } = await renderHook(() => useIsScreenReaderEnabled());
    await act(async () => {});
    expect(result.current).toBe(true);

    await act(async () => emitChange(false));
    expect(result.current).toBe(false);

    await unmount();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('keeps the sighted default when the query fails', async () => {
    const loggerWarnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockRejectedValue(new Error('boom'));
    jest
      .spyOn(AccessibilityInfo, 'addEventListener')
      .mockReturnValue({ remove: jest.fn() } as never);

    const { result } = await renderHook(() => useIsScreenReaderEnabled());
    await act(async () => {});
    expect(result.current).toBe(false);
    expect(loggerWarnSpy).toHaveBeenCalledWith('accessibility.screen_reader_query_failed', {
      error: expect.any(Error),
    });
  });
});
