import { fireEvent, screen } from '@testing-library/react-native';

import { Button } from '../../src/components';
import { hydrateAppSettingsFromStorage } from '../../src/settings/settingsStore';
import { SEMANTIC_COLORS } from '../../src/theme/tokens';
import { COLOR_SCHEMES, renderWithTheme } from './renderWithTheme';

describe('Button', () => {
  beforeEach(() => hydrateAppSettingsFromStorage());

  it.each(COLOR_SCHEMES)('renders a primary button with accent colours in %s', async (scheme) => {
    await renderWithTheme(<Button label="Scan next" onPress={jest.fn()} />, scheme);
    const button = screen.getByRole('button', { name: 'Scan next' });
    expect(button).toHaveStyle({
      backgroundColor: SEMANTIC_COLORS[scheme].accent,
      minHeight: 48,
    });
    expect(screen.getByText('Scan next')).toHaveStyle({ color: SEMANTIC_COLORS[scheme].onAccent });
  });

  it.each(COLOR_SCHEMES)('renders outlined variants from tokens in %s', async (scheme) => {
    const colors = SEMANTIC_COLORS[scheme];
    await renderWithTheme(
      <>
        <Button label="Emergency details" variant="secondary" onPress={jest.fn()} />
        <Button label="Deactivate device" variant="destructive" onPress={jest.fn()} />
        <Button label="Cancel" variant="ghost" onPress={jest.fn()} />
      </>,
      scheme,
    );
    expect(screen.getByRole('button', { name: 'Emergency details' })).toHaveStyle({
      borderColor: colors.secondaryButtonBorder,
      backgroundColor: 'transparent',
    });
    expect(screen.getByRole('button', { name: 'Deactivate device' })).toHaveStyle({
      borderColor: colors.danger,
    });
    expect(screen.getByText('Deactivate device')).toHaveStyle({ color: colors.danger });
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveStyle({ minHeight: 44 });
  });

  it('fires onPress when enabled', async () => {
    const onPress = jest.fn();
    await renderWithTheme(<Button label="Scan next" onPress={onPress} />, 'light');
    await fireEvent.press(screen.getByRole('button', { name: 'Scan next' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('does not fire onPress when disabled and exposes the disabled state', async () => {
    const onPress = jest.fn();
    await renderWithTheme(<Button label="Unlock" onPress={onPress} isDisabled />, 'light');
    const button = screen.getByRole('button', { name: 'Unlock' });
    expect(button).toBeDisabled();
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('does not fire onPress while loading and announces busy', async () => {
    const onPress = jest.fn();
    await renderWithTheme(
      <Button label="Sync now" onPress={onPress} isLoading testID="sync-button" />,
      'dark',
    );
    const button = screen.getByRole('button', { name: 'Sync now' });
    expect(button).toBeBusy();
    expect(button).toBeDisabled();
    expect(screen.getByTestId('sync-button-spinner')).toBeOnTheScreen();
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('uses a custom accessibility label and hint when given', async () => {
    await renderWithTheme(
      <Button
        label="Call Sam"
        accessibilityLabel="Call Sam Taylor"
        accessibilityHint="Opens the phone app"
        onPress={jest.fn()}
      />,
      'light',
    );
    expect(screen.getByRole('button', { name: 'Call Sam Taylor' })).toHaveProp(
      'accessibilityHint',
      'Opens the phone app',
    );
  });

  it('renders a decorative leading icon hidden from accessibility', async () => {
    await renderWithTheme(
      <Button label="Sync now" leadingIconName="sync-outline" onPress={jest.fn()} />,
      'light',
    );
    expect(screen.getByRole('button', { name: 'Sync now' })).toBeOnTheScreen();
    expect(screen.queryByRole('image')).toBeNull();
  });
});
