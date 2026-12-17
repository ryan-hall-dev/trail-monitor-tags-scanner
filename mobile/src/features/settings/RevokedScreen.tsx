// Access revoked (plan Decisions "Revocation (Q21/Q26)"). The wipe already ran; this screen only
// explains it and, on the user's tap, moves the gate to onboarding for a new activation code.
// No personal data: the session that owned any is gone.
import { Button } from '../../components/Button';
import { acknowledgeRevokedNotice } from '../../session/deviceSession';
import { CentredMessageScreen } from './CentredMessageScreen';

export function RevokedScreen() {
  return (
    <CentredMessageScreen
      testID="revoked-screen"
      iconName="shield-outline"
      tone="danger"
      title="Access revoked"
      bodyParagraphs={[
        'This device’s access was removed by your platform admin. Local data has been deleted.',
        'Ask your platform admin for a new activation code.',
      ]}
      actions={
        <Button
          label="Enter new activation code"
          leadingIconName="key-outline"
          onPress={acknowledgeRevokedNotice}
        />
      }
    />
  );
}
