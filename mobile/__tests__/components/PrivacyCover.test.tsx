import { screen } from '@testing-library/react-native';

import { PRIVACY_COVER_TEST_ID, PrivacyCover } from '../../src/components';
import { hydrateAppSettingsFromStorage } from '../../src/settings/settingsStore';
import { SEMANTIC_COLORS } from '../../src/theme/tokens';
import { COLOR_SCHEMES, renderWithTheme } from './renderWithTheme';

describe('PrivacyCover', () => {
  beforeEach(() => hydrateAppSettingsFromStorage());

  it.each(COLOR_SCHEMES)('is a full-screen opaque cover in %s', async (scheme) => {
    await renderWithTheme(<PrivacyCover />, scheme);
    expect(screen.getByTestId(PRIVACY_COVER_TEST_ID)).toHaveStyle({
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: SEMANTIC_COLORS[scheme].background,
    });
  });

  it('shows the brand symbol with an accessible name and traps VoiceOver focus', async () => {
    await renderWithTheme(<PrivacyCover />, 'light');
    expect(screen.getByRole('image', { name: 'Trail Monitor Tags' })).toBeOnTheScreen();
    expect(screen.getByTestId(PRIVACY_COVER_TEST_ID)).toHaveProp('accessibilityViewIsModal', true);
  });
});
