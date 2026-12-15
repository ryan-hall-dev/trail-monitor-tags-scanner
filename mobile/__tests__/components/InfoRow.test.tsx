import { fireEvent, screen } from '@testing-library/react-native';

import { InfoRow } from '../../src/components';
import { hydrateAppSettingsFromStorage } from '../../src/settings/settingsStore';
import { SEMANTIC_COLORS } from '../../src/theme/tokens';
import { COLOR_SCHEMES, renderWithTheme } from './renderWithTheme';

describe('InfoRow', () => {
  beforeEach(() => hydrateAppSettingsFromStorage());

  it.each(COLOR_SCHEMES)('renders label and value with theme colours in %s', async (scheme) => {
    await renderWithTheme(
      <InfoRow label="Registered club" value="Pine Ridge Club" testID="row" />,
      scheme,
    );
    expect(
      screen.getByRole('text', { name: 'Registered club, Pine Ridge Club' }),
    ).toBeOnTheScreen();
    expect(screen.getByText('Registered club')).toHaveStyle({
      color: SEMANTIC_COLORS[scheme].textPrimary,
    });
    expect(screen.getByText('Pine Ridge Club')).toHaveStyle({
      color: SEMANTIC_COLORS[scheme].textSecondary,
    });
    expect(screen.getByTestId('row')).toHaveStyle({ minHeight: 44 });
  });

  it('makes the whole row a button when onPress is given', async () => {
    const onPress = jest.fn();
    await renderWithTheme(
      <InfoRow label="Appearance" value="System" onPress={onPress} testID="row" />,
      'light',
    );
    const row = screen.getByRole('button', { name: 'Appearance, System' });
    expect(row).toHaveStyle({ minHeight: 44 });
    await fireEvent.press(row);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('exposes a switch row with its checked state and toggles from the whole row', async () => {
    const onSwitchValueChange = jest.fn();
    await renderWithTheme(
      <InfoRow label="Scan sounds" switchValue onSwitchValueChange={onSwitchValueChange} />,
      'dark',
    );
    const row = screen.getByRole('switch', { name: 'Scan sounds' });
    expect(row).toBeChecked();
    await fireEvent.press(row);
    expect(onSwitchValueChange).toHaveBeenCalledWith(false);
  });

  it('shows an unchecked switch as unchecked', async () => {
    await renderWithTheme(
      <InfoRow label="Keep screen awake" switchValue={false} onSwitchValueChange={jest.fn()} />,
      'light',
    );
    expect(screen.getByRole('switch', { name: 'Keep screen awake' })).not.toBeChecked();
  });

  it('passes the accessibility hint through', async () => {
    await renderWithTheme(
      <InfoRow label="Sync now" onPress={jest.fn()} accessibilityHint="Downloads the roster" />,
      'light',
    );
    expect(screen.getByRole('button', { name: 'Sync now' })).toHaveProp(
      'accessibilityHint',
      'Downloads the roster',
    );
  });
});
