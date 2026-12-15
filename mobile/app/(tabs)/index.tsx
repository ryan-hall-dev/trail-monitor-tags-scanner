// The Scan tab. The screen lives in src/features/scanner; the route only tells it whether the tab is
// focused, so the camera stops while History or Settings is showing.
import { useIsFocused } from 'expo-router';

import { ScannerScreen } from '../../src/features/scanner/ScannerScreen';

export default function ScanTabScreen() {
  const isScreenFocused = useIsFocused();
  return <ScannerScreen isScreenFocused={isScreenFocused} />;
}
