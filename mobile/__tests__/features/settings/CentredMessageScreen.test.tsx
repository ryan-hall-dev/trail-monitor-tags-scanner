import { screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import {
  CENTRED_MESSAGE_HEADER_TEST_ID,
  CentredMessageScreen,
} from '../../../src/features/settings/CentredMessageScreen';
import { hydrateAppSettingsFromStorage } from '../../../src/settings/settingsStore';
import { SEMANTIC_COLORS } from '../../../src/theme/tokens';
import {
  COLOR_SCHEMES,
  TEST_SAFE_AREA_METRICS,
  renderWithTheme,
} from '../../components/renderWithTheme';

beforeEach(() => hydrateAppSettingsFromStorage());

function renderCentredMessageScreen(
  colorScheme: 'light' | 'dark',
  overrides: { tone?: 'accent' | 'danger'; statusMessage?: string } = {},
) {
  return renderWithTheme(
    <CentredMessageScreen
      testID="centred-message-screen"
      iconName="lock-closed-outline"
      tone={overrides.tone ?? 'accent'}
      title="Trail Monitor Tags is locked"
      bodyParagraphs={['Use Face ID or your device passcode to continue.']}
      statusMessage={overrides.statusMessage}
      actions={<Text>Action</Text>}
    />,
    colorScheme,
  );
}

describe('CentredMessageScreen', () => {
  it.each(COLOR_SCHEMES)('shows the Forest header band in %s', async (colorScheme) => {
    await renderCentredMessageScreen(colorScheme);
    expect(screen.getByTestId(CENTRED_MESSAGE_HEADER_TEST_ID)).toHaveStyle({
      backgroundColor: SEMANTIC_COLORS[colorScheme].headerBackground,
    });
    expect(screen.getByRole('image', { name: 'Trail Monitor Tags' })).toBeOnTheScreen();
    expect(screen.getByTestId('centred-message-screen')).toHaveStyle({
      backgroundColor: SEMANTIC_COLORS[colorScheme].background,
    });
  });

  it('shows only the brand in the header (no club row)', async () => {
    await renderCentredMessageScreen('light');
    const header = screen.getByTestId(CENTRED_MESSAGE_HEADER_TEST_ID);
    // Brand row only: the club row is left out when there is no club name.
    expect(header.children).toHaveLength(1);
  });

  it('colours the title danger for the danger tone', async () => {
    await renderCentredMessageScreen('light', { tone: 'danger' });
    expect(screen.getByRole('header', { name: 'Trail Monitor Tags is locked' })).toHaveStyle({
      color: SEMANTIC_COLORS.light.danger,
    });
  });

  it('shows the status message as an alert', async () => {
    await renderCentredMessageScreen('light', { statusMessage: 'Couldn’t unlock.' });
    expect(screen.getByRole('alert', { name: 'Couldn’t unlock.' })).toBeOnTheScreen();
  });

  it('keeps the actions above the bottom safe-area inset', async () => {
    await renderCentredMessageScreen('light');
    expect(screen.getByText('Action').parent).toHaveStyle({
      paddingBottom: TEST_SAFE_AREA_METRICS.insets.bottom + 16,
    });
  });
});
