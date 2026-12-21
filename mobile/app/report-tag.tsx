// The Report a tag route, a root Stack screen above the tabs (opened from Home). Lock-gated through
// ROOT_ROUTE_SCREEN_NAMES. No swipe-back: the form holds typed input and leaving is explicit.
import { Stack } from 'expo-router';

import { ReportTagScreen } from '../src/features/report-tag/ReportTagScreen';

export default function ReportTagRoute() {
  return (
    <>
      <Stack.Screen options={{ gestureEnabled: false }} />
      <ReportTagScreen />
    </>
  );
}
