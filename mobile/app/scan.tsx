// The camera route `/scan`, a root Stack screen above the tabs (opened from Home). No transition
// animation and no swipe-back: leaving is only the Home button, a result's Next Scan / Home, or
// the idle return, all of which call router.dismissTo('/').
import { Stack, useIsFocused } from 'expo-router';

import { ScannerScreen } from '../src/features/scanner/ScannerScreen';

export default function ScanRoute() {
  const isScreenFocused = useIsFocused();
  return (
    <>
      <Stack.Screen options={{ animation: 'none', gestureEnabled: false }} />
      <ScannerScreen isScreenFocused={isScreenFocused} />
    </>
  );
}
