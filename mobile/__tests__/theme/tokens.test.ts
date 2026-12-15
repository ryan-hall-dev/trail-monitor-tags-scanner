import { SEMANTIC_COLORS, STATUS_COLORS } from '../../src/theme/tokens';

describe('tokens', () => {
  it('match DESIGN.md section 3 for key semantic colours', () => {
    expect(SEMANTIC_COLORS.light).toMatchObject({
      background: '#FFFCF3',
      surface: '#FFFFFF',
      accent: '#06452D',
      border: '#5F7F6F',
      danger: '#B91C1C',
    });
    expect(SEMANTIC_COLORS.dark).toMatchObject({
      background: '#06291F',
      surface: '#103D30',
      accent: '#86EDA4',
      border: '#3E7A63',
      danger: '#FF8A80',
    });
    expect(SEMANTIC_COLORS.light.headerBackground).toBe(SEMANTIC_COLORS.dark.headerBackground);
  });

  it('define the same token names in light and dark', () => {
    expect(Object.keys(SEMANTIC_COLORS.dark).sort()).toEqual(
      Object.keys(SEMANTIC_COLORS.light).sort(),
    );
    expect(Object.keys(STATUS_COLORS.dark).sort()).toEqual(Object.keys(STATUS_COLORS.light).sort());
  });

  it('use the AA-adjusted light status foregrounds (DESIGN.md section 9)', () => {
    expect(STATUS_COLORS.light.valid.fg).toBe('#166A32');
    expect(STATUS_COLORS.light.expired.fg).toBe('#9A4507');
    expect(STATUS_COLORS.light.invalid_qr.fg).toBe('#7A5800');
  });
});
