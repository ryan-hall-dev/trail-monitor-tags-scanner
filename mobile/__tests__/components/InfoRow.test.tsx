import { fireEvent, screen } from '@testing-library/react-native';

import { InfoRow } from '../../src/components';
import { INFO_ROW_STACKED_FONT_SCALE_THRESHOLD } from '../../src/components/InfoRow';
import { hydrateAppSettingsFromStorage } from '../../src/settings/settingsStore';
import { SEMANTIC_COLORS } from '../../src/theme/tokens';
import { COLOR_SCHEMES, renderWithTheme } from './renderWithTheme';

const mockUseWindowDimensions = jest.fn();
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockUseWindowDimensions(),
}));

function setFontScale(fontScale: number) {
  mockUseWindowDimensions.mockReturnValue({ width: 390, height: 844, scale: 3, fontScale });
}

describe('InfoRow', () => {
  beforeEach(() => {
    hydrateAppSettingsFromStorage();
    setFontScale(1);
  });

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

  describe('Dynamic Type', () => {
    it('keeps label and value on one line at the default text size', async () => {
      await renderWithTheme(<InfoRow label="Offline until" value="17 Dec, 12:24" />, 'light');
      expect(screen.getByText('Offline until')).toHaveStyle({ flex: 1 });
      expect(screen.getByText('17 Dec, 12:24')).toHaveStyle({ textAlign: 'right' });
      expect(screen.getByText('Offline until').parent).toHaveStyle({
        flexDirection: 'row',
      });
    });

    it('keeps the inline layout at the threshold scale', async () => {
      setFontScale(INFO_ROW_STACKED_FONT_SCALE_THRESHOLD);
      await renderWithTheme(<InfoRow label="Offline until" value="17 Dec, 12:24" />, 'light');
      expect(screen.getByText('17 Dec, 12:24')).toHaveStyle({ textAlign: 'right' });
    });

    it.each([1.35, 2, 3.1])(
      'stacks the value under the label with the full row width at font scale %p',
      async (fontScale) => {
        setFontScale(fontScale);
        await renderWithTheme(
          <InfoRow label="Offline until" value="17 Dec, 12:24" testID="row" />,
          'light',
        );
        const label = screen.getByText('Offline until');
        const value = screen.getByText('17 Dec, 12:24');
        // The label no longer shares the line (flex: 1 squeezed it so it broke inside a word).
        expect(label).not.toHaveStyle({ flex: 1 });
        expect(value).not.toHaveStyle({ textAlign: 'right' });
        expect(label.parent).not.toHaveStyle({ flexDirection: 'row' });
        expect(label.parent).toHaveStyle({ flex: 1 });
        // Order and the combined accessibility label are unchanged.
        expect(screen.getByRole('text', { name: 'Offline until, 17 Dec, 12:24' })).toBe(
          screen.getByTestId('row'),
        );
      },
    );

    it('stacks switch and button rows too, keeping their trailing control', async () => {
      setFontScale(2);
      await renderWithTheme(
        <>
          <InfoRow label="Scan sounds" switchValue onSwitchValueChange={jest.fn()} />
          <InfoRow label="Appearance" value="System" onPress={jest.fn()} />
        </>,
        'light',
      );
      expect(screen.getByRole('switch', { name: 'Scan sounds' })).toBeChecked();
      expect(screen.getByRole('button', { name: 'Appearance, System' })).toBeOnTheScreen();
      expect(screen.getByText('System')).not.toHaveStyle({ textAlign: 'right' });
    });
  });
});
