// The Report a tag screen (DESIGN.md "Report a tag"): form -> confirm -> result, one route. The
// request logic lives in useReportTag; this file only renders its state.
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { ReportTagReason } from '../../api/ApiClient';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { Icon } from '../../components/Icon';
import { InfoRow } from '../../components/InfoRow';
import { ScreenHeader } from '../../components/ScreenHeader';
import { useTheme } from '../../theme/ThemeProvider';
import {
  BORDER_WIDTH,
  PRESSED_OPACITY,
  RADIUS,
  SPACING,
  TOUCH_TARGET,
  TYPOGRAPHY,
} from '../../theme/tokens';
import { CentredMessageScreen } from '../settings/CentredMessageScreen';
import { InlineMessage } from '../settings/InlineMessage';
import {
  REPORT_TAG_CONSEQUENCE_LINE,
  REPORT_TAG_FAILURE_ACTION,
  REPORT_TAG_NOT_IN_ROSTER_HINT,
  REPORT_TAG_OUTCOME_COPY,
  REPORT_TAG_REASON_LABELS,
  REPORT_TAG_REASON_OPTIONS,
  REPORT_TAG_SCREEN_TITLE,
  type ReportTagOutcome,
} from './reportTagCopy';
import {
  INVENTORY_NUMBER_INVALID_MESSAGE,
  INVENTORY_NUMBER_PLACEHOLDER,
  normalizeInventoryNumber,
} from './reportTagValidation';
import { useReportTag, type ReportTagController } from './useReportTag';

export const REPORT_TAG_TEST_IDS = {
  numberInput: 'report-tag-number-input',
  numberError: 'report-tag-number-error',
  reasonDamaged: 'report-tag-reason-damaged',
  reasonLost: 'report-tag-reason-lost',
  reasonStolen: 'report-tag-reason-stolen',
  continueButton: 'report-tag-continue-button',
  cancelButton: 'report-tag-cancel-button',
  confirm: 'report-tag-confirm',
  sendButton: 'report-tag-send-button',
  backButton: 'report-tag-back-button',
  result: 'report-tag-result',
  resultDoneButton: 'report-tag-done-button',
  resultTryAgainButton: 'report-tag-try-again-button',
  resultEditNumberButton: 'report-tag-edit-number-button',
  resultCloseButton: 'report-tag-close-button',
} as const;

const REASON_TEST_IDS: Record<ReportTagReason, string> = {
  damaged: REPORT_TAG_TEST_IDS.reasonDamaged,
  lost: REPORT_TAG_TEST_IDS.reasonLost,
  stolen: REPORT_TAG_TEST_IDS.reasonStolen,
};

const FOCUSED_BORDER_WIDTH = 2;
const SELECTED_OPTION_ICON_SIZE = 24;

function leaveReportScreen(): void {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

export function ReportTagScreen() {
  const controller = useReportTag();
  if (controller.phase === 'result' && controller.outcome !== undefined) {
    return (
      <ReportTagResult
        outcome={controller.outcome}
        onTryAgain={controller.tryAgain}
        onEditNumber={controller.editNumber}
      />
    );
  }
  return <ReportTagFormOrConfirm controller={controller} />;
}

function ReportTagFormOrConfirm({ controller }: { controller: ReportTagController }) {
  const { colors } = useTheme();
  const safeAreaInsets = useSafeAreaInsets();
  const isConfirming = controller.phase === 'confirm' || controller.phase === 'sending';
  return (
    <View
      testID="report-tag-screen"
      style={[styles.screen, { backgroundColor: colors.background }]}
    >
      <ScreenHeader />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          { paddingBottom: safeAreaInsets.bottom + SPACING.lg },
        ]}
      >
        <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>
          {REPORT_TAG_SCREEN_TITLE}
        </Text>
        {isConfirming ? (
          <ConfirmStep controller={controller} />
        ) : (
          <FormStep controller={controller} />
        )}
      </ScrollView>
    </View>
  );
}

function FormStep({ controller }: { controller: ReportTagController }) {
  const { colors } = useTheme();
  const [isNumberFieldFocused, setIsNumberFieldFocused] = useState(false);
  return (
    <>
      <View style={styles.fieldGroup}>
        {/* Visible label; hidden from screen readers because the field carries the same label. */}
        <Text
          style={[styles.fieldLabel, { color: colors.textSecondary }]}
          accessibilityElementsHidden
          importantForAccessibility="no"
        >
          Inventory number
        </Text>
        <TextInput
          testID={REPORT_TAG_TEST_IDS.numberInput}
          value={controller.inventoryNumberText}
          onChangeText={controller.updateInventoryNumberText}
          onSubmitEditing={controller.continueToConfirm}
          onFocus={() => setIsNumberFieldFocused(true)}
          onBlur={() => {
            setIsNumberFieldFocused(false);
            controller.markInventoryNumberTouched();
          }}
          placeholder={INVENTORY_NUMBER_PLACEHOLDER}
          placeholderTextColor={colors.textSecondary}
          accessibilityLabel="Inventory number"
          autoCapitalize="characters"
          autoCorrect={false}
          spellCheck={false}
          returnKeyType="next"
          style={[
            styles.numberField,
            controller.inventoryNumberText === ''
              ? styles.numberFieldShowingPlaceholder
              : undefined,
            {
              backgroundColor: colors.surface,
              color: colors.textPrimary,
              borderColor: isNumberFieldFocused ? colors.focusRing : colors.border,
              borderWidth: isNumberFieldFocused ? FOCUSED_BORDER_WIDTH : BORDER_WIDTH.card,
            },
          ]}
        />
        {controller.isInventoryNumberErrorVisible && (
          <InlineMessage
            testID={REPORT_TAG_TEST_IDS.numberError}
            message={INVENTORY_NUMBER_INVALID_MESSAGE}
          />
        )}
      </View>

      <View style={styles.fieldGroup} accessibilityRole="radiogroup">
        <Text
          accessibilityRole="header"
          style={[styles.sectionTitle, { color: colors.textPrimary }]}
        >
          Reason
        </Text>
        {REPORT_TAG_REASON_OPTIONS.map((reasonOption) => (
          <ReasonRow
            key={reasonOption}
            reason={reasonOption}
            isSelected={controller.reason === reasonOption}
            onSelect={controller.selectReason}
          />
        ))}
      </View>

      <Text style={[styles.hint, { color: colors.textSecondary }]}>
        {REPORT_TAG_NOT_IN_ROSTER_HINT}
      </Text>

      <View style={styles.actions}>
        <Button
          testID={REPORT_TAG_TEST_IDS.continueButton}
          label="Continue"
          onPress={controller.continueToConfirm}
          isDisabled={!controller.canContinue}
        />
        <Button
          testID={REPORT_TAG_TEST_IDS.cancelButton}
          label="Cancel"
          variant="ghost"
          onPress={leaveReportScreen}
        />
      </View>
    </>
  );
}

function ReasonRow({
  reason,
  isSelected,
  onSelect,
}: {
  reason: ReportTagReason;
  isSelected: boolean;
  onSelect: (reason: ReportTagReason) => void;
}) {
  const { colors } = useTheme();
  const label = REPORT_TAG_REASON_LABELS[reason];
  return (
    <Pressable
      testID={REASON_TEST_IDS[reason]}
      onPress={() => onSelect(reason)}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected: isSelected }}
      style={({ pressed }) => [
        styles.reasonRow,
        { borderColor: isSelected ? colors.accent : colors.border },
        pressed && styles.pressed,
      ]}
    >
      <Text style={[styles.reasonLabel, { color: colors.textPrimary }]}>{label}</Text>
      {isSelected && (
        <Icon name="checkmark" size={SELECTED_OPTION_ICON_SIZE} color={colors.accent} />
      )}
    </Pressable>
  );
}

function ConfirmStep({ controller }: { controller: ReportTagController }) {
  const { colors } = useTheme();
  const reasonLabel =
    controller.reason === undefined ? '' : REPORT_TAG_REASON_LABELS[controller.reason];
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(REPORT_TAG_CONSEQUENCE_LINE);
  }, []);
  return (
    <View testID={REPORT_TAG_TEST_IDS.confirm} style={styles.confirmGroup}>
      <Card>
        <InfoRow
          label="Inventory number"
          value={normalizeInventoryNumber(controller.inventoryNumberText)}
        />
        <InfoRow label="Reason" value={reasonLabel} />
      </Card>
      <Text style={[styles.consequence, { color: colors.textPrimary }]}>
        {REPORT_TAG_CONSEQUENCE_LINE}
      </Text>
      <View style={styles.actions}>
        <Button
          testID={REPORT_TAG_TEST_IDS.sendButton}
          label="Send report"
          variant="destructive"
          onPress={controller.sendReport}
          isLoading={controller.isSending}
        />
        <Button
          testID={REPORT_TAG_TEST_IDS.backButton}
          label="Back"
          variant="secondary"
          onPress={controller.backToForm}
          isDisabled={controller.isSending}
        />
      </View>
    </View>
  );
}

const SUCCESS_OUTCOMES: readonly ReportTagOutcome[] = ['reported', 'already_reported'];

function ReportTagResult({
  outcome,
  onTryAgain,
  onEditNumber,
}: {
  outcome: ReportTagOutcome;
  onTryAgain: () => void;
  onEditNumber: () => void;
}) {
  const { title, message } = REPORT_TAG_OUTCOME_COPY[outcome];
  const isSuccess = SUCCESS_OUTCOMES.includes(outcome);
  const failureAction = REPORT_TAG_FAILURE_ACTION[outcome];
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(`${title}. ${message}`);
  }, [title, message]);
  return (
    <CentredMessageScreen
      testID={REPORT_TAG_TEST_IDS.result}
      iconName={isSuccess ? 'checkmark' : 'alert-circle-outline'}
      tone={isSuccess ? 'accent' : 'danger'}
      title={title}
      bodyParagraphs={[message]}
      actions={
        isSuccess ? (
          <Button
            testID={REPORT_TAG_TEST_IDS.resultDoneButton}
            label="Done"
            onPress={leaveReportScreen}
          />
        ) : (
          <>
            {failureAction === 'try_again' && (
              <Button
                testID={REPORT_TAG_TEST_IDS.resultTryAgainButton}
                label="Try again"
                onPress={onTryAgain}
              />
            )}
            {failureAction === 'edit_number' && (
              <Button
                testID={REPORT_TAG_TEST_IDS.resultEditNumberButton}
                label="Edit number"
                onPress={onEditNumber}
              />
            )}
            <Button
              testID={REPORT_TAG_TEST_IDS.resultCloseButton}
              label="Close"
              variant={failureAction === 'none' ? 'secondary' : 'ghost'}
              onPress={leaveReportScreen}
            />
          </>
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: {
    gap: SPACING.lg,
    paddingHorizontal: SPACING.screenHorizontal,
    paddingTop: SPACING.lg,
  },
  title: { ...TYPOGRAPHY.title },
  sectionTitle: { ...TYPOGRAPHY.section },
  fieldGroup: { gap: SPACING.md },
  fieldLabel: { ...TYPOGRAPHY.support },
  numberField: {
    ...TYPOGRAPHY.bodyStrong,
    minHeight: TOUCH_TARGET.primaryControl,
    borderRadius: RADIUS.button,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  numberFieldShowingPlaceholder: { fontWeight: TYPOGRAPHY.body.fontWeight },
  reasonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    minHeight: TOUCH_TARGET.primaryControl,
    borderWidth: BORDER_WIDTH.card,
    borderRadius: RADIUS.button,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  reasonLabel: { ...TYPOGRAPHY.body, flex: 1 },
  hint: { ...TYPOGRAPHY.support },
  confirmGroup: { gap: SPACING.lg },
  consequence: { ...TYPOGRAPHY.bodyStrong },
  actions: { gap: SPACING.sm },
  pressed: { opacity: PRESSED_OPACITY },
});
