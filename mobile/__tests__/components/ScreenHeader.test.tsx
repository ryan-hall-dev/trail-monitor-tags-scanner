import { screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { ScreenHeader } from '../../src/components';
import { hydrateAppSettingsFromStorage } from '../../src/settings/settingsStore';
import { SEMANTIC_COLORS } from '../../src/theme/tokens';
import { COLOR_SCHEMES, TEST_SAFE_AREA_METRICS, renderWithTheme } from './renderWithTheme';

describe('ScreenHeader', () => {
  beforeEach(() => hydrateAppSettingsFromStorage());

  it.each(COLOR_SCHEMES)('renders the Forest band with Ivory text in %s', async (scheme) => {
    await renderWithTheme(<ScreenHeader clubName="Pine Ridge Club" testID="header" />, scheme);
    expect(screen.getByTestId('header')).toHaveStyle({
      backgroundColor: SEMANTIC_COLORS[scheme].headerBackground,
    });
    expect(screen.getByText('Pine Ridge Club')).toHaveStyle({
      color: SEMANTIC_COLORS[scheme].onHeader,
    });
  });

  it('gives the logo an accessible name', async () => {
    await renderWithTheme(<ScreenHeader />, 'light');
    expect(screen.getByRole('image', { name: 'Trail Monitor Tags' })).toBeOnTheScreen();
  });

  it('pads below the top safe-area inset', async () => {
    await renderWithTheme(<ScreenHeader testID="header" />, 'light');
    expect(screen.getByTestId('header')).toHaveStyle({
      paddingTop: TEST_SAFE_AREA_METRICS.insets.top + 8,
    });
  });

  it('omits the club row when there is no club or accessory', async () => {
    await renderWithTheme(<ScreenHeader />, 'light');
    expect(screen.queryByText('Pine Ridge Club')).toBeNull();
  });

  it('renders an accessory beside the club name', async () => {
    await renderWithTheme(
      <ScreenHeader clubName="Pine Ridge Club" accessory={<Text>Online</Text>} />,
      'dark',
    );
    expect(screen.getByText('Pine Ridge Club')).toBeOnTheScreen();
    expect(screen.getByText('Online')).toBeOnTheScreen();
  });

  it('caps Dynamic Type at 2x on header text', async () => {
    await renderWithTheme(<ScreenHeader clubName="Pine Ridge Club" />, 'light');
    expect(screen.getByText('Pine Ridge Club')).toHaveProp('maxFontSizeMultiplier', 2);
  });
});
