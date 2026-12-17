// Onboarding step 1 (plan task 4b.1): enter the single-use activation code.
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { Button } from '../../src/components/Button';
import {
  OnboardingInlineMessage,
  OnboardingStepLayout,
} from '../../src/features/onboarding/OnboardingStepLayout';
import { ONBOARDING_ROUTES } from '../../src/features/onboarding/onboardingRoutes';
import { useActivation } from '../../src/features/onboarding/useActivation';
import { selectIsActivated, useSessionStore } from '../../src/session/sessionStore';
import { useTheme } from '../../src/theme/ThemeProvider';
import { BORDER_WIDTH, RADIUS, SPACING, TOUCH_TARGET, TYPOGRAPHY } from '../../src/theme/tokens';

const FOCUSED_BORDER_WIDTH = 2;

export default function ActivateScreen() {
  const router = useRouter();
  // The gate shows the onboarding again from this first screen after it was interrupted (e.g. by
  // passcode-required) while activated: offer to continue instead of a code field.
  const isActivated = useSessionStore(selectIsActivated);

  if (isActivated) {
    return (
      <OnboardingStepLayout
        iconName="checkmark"
        title="Finish setup"
        supportingText="This device is already activated. Continue to finish setting it up."
        actions={
          <Button
            label="Continue setup"
            onPress={() => router.replace(ONBOARDING_ROUTES.activated)}
          />
        }
      />
    );
  }
  return <ActivationCodeForm onActivated={() => router.replace(ONBOARDING_ROUTES.activated)} />;
}

function ActivationCodeForm({ onActivated }: { onActivated: () => void }) {
  const { colors } = useTheme();
  const [isCodeFieldFocused, setIsCodeFieldFocused] = useState(false);
  const {
    activationCode,
    updateActivationCode,
    isSubmitting,
    canSubmit,
    errorMessage,
    submitActivation,
  } = useActivation();

  async function handleSubmit(): Promise<void> {
    if (await submitActivation()) onActivated();
  }

  return (
    <OnboardingStepLayout
      iconName="key-outline"
      title="Activate this device"
      supportingText="Enter the single-use code from your platform admin."
      actions={
        <>
          <Button
            testID="activate-button"
            label="Activate"
            onPress={() => void handleSubmit()}
            isLoading={isSubmitting}
            isDisabled={!canSubmit && !isSubmitting}
          />
          <OnboardingInlineMessage tone="info" message="Internet required for setup." />
        </>
      }
    >
      <View style={styles.form}>
        {/* Visible label (the placeholder disappears once typing starts). Hidden from screen readers:
            the field below carries the same accessibilityLabel, so it is not read twice. */}
        <Text
          style={[styles.codeFieldLabel, { color: colors.textSecondary }]}
          accessibilityElementsHidden
          importantForAccessibility="no"
        >
          Activation code
        </Text>
        <TextInput
          testID="activation-code-input"
          value={activationCode}
          onChangeText={updateActivationCode}
          onSubmitEditing={() => void handleSubmit()}
          onFocus={() => setIsCodeFieldFocused(true)}
          onBlur={() => setIsCodeFieldFocused(false)}
          editable={!isSubmitting}
          placeholder="Activation code"
          placeholderTextColor={colors.textSecondary}
          accessibilityLabel="Activation code"
          autoCapitalize="characters"
          autoCorrect={false}
          spellCheck={false}
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          returnKeyType="go"
          style={[
            styles.codeField,
            // Regular weight for the muted placeholder, so it never reads as a typed code.
            activationCode === '' ? styles.codeFieldShowingPlaceholder : undefined,
            {
              backgroundColor: colors.surface,
              color: colors.textPrimary,
              borderColor: isCodeFieldFocused ? colors.focusRing : colors.border,
              borderWidth: isCodeFieldFocused ? FOCUSED_BORDER_WIDTH : BORDER_WIDTH.card,
            },
          ]}
        />
        {errorMessage !== undefined && (
          <OnboardingInlineMessage testID="activation-error" tone="error" message={errorMessage} />
        )}
      </View>
    </OnboardingStepLayout>
  );
}

const styles = StyleSheet.create({
  form: {
    gap: SPACING.sm,
  },
  codeFieldLabel: {
    ...TYPOGRAPHY.support,
  },
  codeField: {
    ...TYPOGRAPHY.bodyStrong,
    minHeight: TOUCH_TARGET.primaryControl,
    borderRadius: RADIUS.button,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  codeFieldShowingPlaceholder: {
    fontWeight: TYPOGRAPHY.body.fontWeight,
  },
});
