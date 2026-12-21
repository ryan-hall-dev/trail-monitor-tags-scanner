// Client-side rule for the printed inventory number (plan Decisions "Input validation"): trim,
// uppercase, then it must start with `TM-` and have at least one character after it. The real
// format is unconfirmed (example TM-00000001), so the backend's 422 does the rest.
export const INVENTORY_NUMBER_PATTERN = /^TM-.+$/;

export const INVENTORY_NUMBER_PLACEHOLDER = 'TM-00000001';
export const INVENTORY_NUMBER_INVALID_MESSAGE =
  'Enter the number printed on the tag, starting with TM-.';

export function normalizeInventoryNumber(typedText: string): string {
  return typedText.trim().toUpperCase();
}

export function isValidInventoryNumber(typedText: string): boolean {
  return INVENTORY_NUMBER_PATTERN.test(normalizeInventoryNumber(typedText));
}
