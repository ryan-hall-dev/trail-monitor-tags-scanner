import { screen } from '@testing-library/react-native';

import { StatusBadge } from '../../src/components';
import { hydrateAppSettingsFromStorage } from '../../src/settings/settingsStore';
import { SCAN_STATUSES, getStatusPresentation } from '../../src/theme/statusPresentation';
import { SEMANTIC_COLORS } from '../../src/theme/tokens';
import { COLOR_SCHEMES, renderWithTheme } from './renderWithTheme';

const STATUS_AND_SCHEME_CASES = SCAN_STATUSES.flatMap((status) =>
  COLOR_SCHEMES.map((scheme) => [status, scheme] as const),
);

function expectBadgeToBeAnnouncedAs(label: string) {
  const badge = screen.getByTestId('badge');
  expect(badge).toHaveProp('accessible', true);
  expect(badge).toHaveProp('accessibilityRole', 'text');
  expect(badge).toHaveProp('accessibilityLabel', label);
}

describe('StatusBadge', () => {
  beforeEach(() => hydrateAppSettingsFromStorage());

  it.each(STATUS_AND_SCHEME_CASES)(
    '%s (%s, large) shows the label, the icon and status colours',
    async (status, scheme) => {
      const presentation = getStatusPresentation(status, scheme);
      await renderWithTheme(<StatusBadge status={status} size="large" testID="badge" />, scheme);

      expectBadgeToBeAnnouncedAs(presentation.label);
      expect(screen.getByText(presentation.label)).toHaveStyle({
        color: presentation.fg,
        fontSize: 40,
      });
      expect(
        screen.getByTestId(`badge-icon-${presentation.iconName}`, { includeHiddenElements: true }),
      ).toHaveStyle({ color: presentation.fg });
      expect(screen.getByTestId('badge-disc')).toHaveStyle({
        backgroundColor: presentation.tint,
        width: 96,
        height: 96,
      });
    },
  );

  it.each(STATUS_AND_SCHEME_CASES)(
    '%s (%s, small) shows the label beside a 24pt disc',
    async (status, scheme) => {
      const presentation = getStatusPresentation(status, scheme);
      await renderWithTheme(<StatusBadge status={status} testID="badge" />, scheme);

      expectBadgeToBeAnnouncedAs(presentation.label);
      expect(screen.getByText(presentation.label)).toHaveStyle({
        color: SEMANTIC_COLORS[scheme].textPrimary,
      });
      expect(
        screen.getByTestId(`badge-icon-${presentation.iconName}`, { includeHiddenElements: true }),
      ).toBeTruthy();
      expect(screen.getByTestId('badge-disc')).toHaveStyle({ width: 24, height: 24 });
    },
  );
});
