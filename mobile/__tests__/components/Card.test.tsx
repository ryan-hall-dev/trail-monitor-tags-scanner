import { screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { Card, CardDivider } from '../../src/components';
import { hydrateAppSettingsFromStorage } from '../../src/settings/settingsStore';
import { SEMANTIC_COLORS } from '../../src/theme/tokens';
import { COLOR_SCHEMES, renderWithTheme } from './renderWithTheme';

describe('Card', () => {
  beforeEach(() => hydrateAppSettingsFromStorage());

  it.each(COLOR_SCHEMES)('renders an outlined surface in %s', async (scheme) => {
    await renderWithTheme(
      <Card testID="card">
        <Text>Registered club</Text>
        <CardDivider />
        <Text>Device information</Text>
      </Card>,
      scheme,
    );
    expect(screen.getByTestId('card')).toHaveStyle({
      backgroundColor: SEMANTIC_COLORS[scheme].surface,
      borderColor: SEMANTIC_COLORS[scheme].border,
      borderWidth: 1,
      borderRadius: 16,
      padding: 16,
    });
    expect(screen.getByTestId('card-divider', { includeHiddenElements: true })).toHaveStyle({
      backgroundColor: SEMANTIC_COLORS[scheme].border,
    });
    expect(screen.getByText('Registered club')).toBeOnTheScreen();
  });

  it('hides dividers from accessibility and has no role of its own', async () => {
    await renderWithTheme(
      <Card testID="card">
        <CardDivider />
      </Card>,
      'light',
    );
    expect(screen.getByTestId('card')).not.toHaveProp('accessibilityRole');
    expect(screen.getByTestId('card-divider', { includeHiddenElements: true })).not.toBeVisible();
  });

  it('accepts layout overrides', async () => {
    await renderWithTheme(
      <Card testID="card" style={{ paddingVertical: 0 }}>
        <Text>Row</Text>
      </Card>,
      'light',
    );
    expect(screen.getByTestId('card')).toHaveStyle({ paddingVertical: 0 });
  });
});
