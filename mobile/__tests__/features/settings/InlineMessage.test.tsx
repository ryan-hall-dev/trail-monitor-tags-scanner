import { screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { AccessibilityInfo } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { InlineMessage } from '../../../src/features/settings/InlineMessage';
import { ThemeProvider } from '../../../src/theme/ThemeProvider';
import { renderWithTheme, TEST_SAFE_AREA_METRICS } from '../../components/renderWithTheme';

const FIRST_MESSAGE = 'Couldn’t save that setting. Try again.';
const SECOND_MESSAGE = 'Sync didn’t finish. Try again.';

/** rerender replaces the whole tree, so it repeats renderWithTheme's providers to update in place. */
function withRenderWithThemeProviders(ui: ReactElement) {
  return (
    <SafeAreaProvider initialMetrics={TEST_SAFE_AREA_METRICS}>
      <ThemeProvider>{ui}</ThemeProvider>
    </SafeAreaProvider>
  );
}

let announceForAccessibilitySpy: jest.SpyInstance;

beforeEach(() => {
  announceForAccessibilitySpy = jest
    .spyOn(AccessibilityInfo, 'announceForAccessibility')
    .mockImplementation(() => undefined);
});

afterEach(() => {
  announceForAccessibilitySpy.mockRestore();
});

describe('InlineMessage', () => {
  it('renders the message as an alert', async () => {
    await renderWithTheme(<InlineMessage testID="inline" message={FIRST_MESSAGE} />, 'light');

    expect(screen.getByRole('alert', { name: FIRST_MESSAGE })).toBeOnTheScreen();
    expect(screen.getByText(FIRST_MESSAGE)).toBeOnTheScreen();
  });

  it('announces the message to VoiceOver once when it appears', async () => {
    await renderWithTheme(<InlineMessage message={FIRST_MESSAGE} />, 'light');

    expect(announceForAccessibilitySpy).toHaveBeenCalledTimes(1);
    expect(announceForAccessibilitySpy).toHaveBeenCalledWith(FIRST_MESSAGE);
  });

  it('announces again only when the message changes', async () => {
    const { rerender } = await renderWithTheme(<InlineMessage message={FIRST_MESSAGE} />, 'light');

    await rerender(withRenderWithThemeProviders(<InlineMessage message={FIRST_MESSAGE} />));
    expect(announceForAccessibilitySpy).toHaveBeenCalledTimes(1);

    await rerender(withRenderWithThemeProviders(<InlineMessage message={SECOND_MESSAGE} />));
    expect(announceForAccessibilitySpy).toHaveBeenCalledTimes(2);
    expect(announceForAccessibilitySpy).toHaveBeenLastCalledWith(SECOND_MESSAGE);
  });
});
