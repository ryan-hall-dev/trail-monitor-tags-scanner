// Onboarding step 2 (plan task 4b.1): confirms the activation and runs the first authentication.
// The club name comes from the first roster sync (the activate response has none), so it usually
// shows on the next step.
import { useRouter } from 'expo-router';

import { Button } from '../../src/components/Button';
import {
  OnboardingInlineMessage,
  OnboardingStepLayout,
} from '../../src/features/onboarding/OnboardingStepLayout';
import { ONBOARDING_ROUTES } from '../../src/features/onboarding/onboardingRoutes';
import { useFirstUnlock } from '../../src/features/onboarding/useFirstUnlock';
import { selectClubName, useSessionStore } from '../../src/session/sessionStore';

export default function ActivatedScreen() {
  const router = useRouter();
  const clubName = useSessionStore(selectClubName);
  const { isUnlocking, didUnlockFail, runFirstUnlock } = useFirstUnlock();

  async function handleUnlock(): Promise<void> {
    if (await runFirstUnlock()) router.replace(ONBOARDING_ROUTES.rosterReady);
  }

  return (
    <OnboardingStepLayout
      iconName="checkmark"
      title="Device activated"
      subtitle={clubName}
      supportingText="Unlock with Face ID, Touch ID or your device passcode. This protects rider details on this device and downloads your club’s roster."
      actions={
        <Button
          testID="first-unlock-button"
          label={didUnlockFail ? 'Try again' : 'Unlock and continue'}
          leadingIconName="lock-closed-outline"
          onPress={() => void handleUnlock()}
          isLoading={isUnlocking}
        />
      }
    >
      {clubName === undefined && (
        <OnboardingInlineMessage
          tone="info"
          message="Your club’s details download in the next step."
        />
      )}
      {didUnlockFail && (
        <OnboardingInlineMessage
          testID="first-unlock-error"
          tone="error"
          message="Unlock didn’t work. Try again to continue."
        />
      )}
    </OnboardingStepLayout>
  );
}
