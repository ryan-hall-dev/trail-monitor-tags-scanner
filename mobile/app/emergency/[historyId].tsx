// Emergency (ICE) route `/emergency/<historyId>`, pushed from the result panel and from History.
import { useLocalSearchParams } from 'expo-router';

import { EmergencyContactScreen } from '../../src/features/scan-result/EmergencyContactScreen';

export default function EmergencyContactRoute() {
  const { historyId } = useLocalSearchParams<{ historyId: string }>();
  // An array would mean a malformed link; the screen then shows "no longer available".
  return <EmergencyContactScreen historyId={typeof historyId === 'string' ? historyId : ''} />;
}
