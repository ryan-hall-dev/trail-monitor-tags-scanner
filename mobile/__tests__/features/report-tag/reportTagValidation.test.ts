import {
  isValidInventoryNumber,
  normalizeInventoryNumber,
} from '../../../src/features/report-tag/reportTagValidation';

describe('inventory number validation', () => {
  it('trims and uppercases', () => {
    expect(normalizeInventoryNumber('  tm-00000001 ')).toBe('TM-00000001');
  });

  it.each(['TM-1', 'tm-00000001', '  TM-A  '])('accepts %j', (typedText) => {
    expect(isValidInventoryNumber(typedText)).toBe(true);
  });

  it.each(['', '   ', 'TM-', 'TM- ', 'TM', 'XX-00000001', '00000001', 'TM00000001'])(
    'rejects %j',
    (typedText) => {
      expect(isValidInventoryNumber(typedText)).toBe(false);
    },
  );
});
