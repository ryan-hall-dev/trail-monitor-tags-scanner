import Ionicons from '@expo/vector-icons/Ionicons';
import { render, screen } from '@testing-library/react-native';

import { Icon } from '../../src/components';
import { ICON_NAMES } from '../../src/components/Icon';

describe('Icon', () => {
  it('is hidden from accessibility by default', async () => {
    await render(<Icon name="checkmark" size={20} color="#000000" testID="icon" />);
    expect(screen.queryByRole('image')).toBeNull();
    expect(screen.getByTestId('icon', { includeHiddenElements: true })).not.toBeVisible();
  });

  it('is announced as an image when given a label', async () => {
    await render(
      <Icon name="warning-outline" size={20} color="#000000" accessibilityLabel="Warning" />,
    );
    expect(screen.getByRole('image', { name: 'Warning' })).toBeOnTheScreen();
  });

  it('renders the Ionicons glyph in the given size and colour, without font scaling', async () => {
    await render(<Icon name="scan-outline" size={24} color="#06452D" testID="glyph" />);
    const glyph = screen.getByTestId('glyph', { includeHiddenElements: true });
    const ioniconsGlyphMap = Ionicons.glyphMap as Record<string, number>;
    expect(glyph).toHaveTextContent(String.fromCodePoint(ioniconsGlyphMap['scan-outline']));
    expect(glyph).toHaveStyle({ color: '#06452D', fontSize: 24 });
    expect(glyph).toHaveProp('allowFontScaling', false);
  });

  it('only offers names that exist in the Ionicons glyph map', () => {
    const ioniconsGlyphMap = Ionicons.glyphMap as Record<string, number>;
    const missingIconNames = ICON_NAMES.filter((iconName) => !(iconName in ioniconsGlyphMap));
    expect(missingIconNames).toEqual([]);
  });
});
