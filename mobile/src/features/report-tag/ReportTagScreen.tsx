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
  type TextInputProps,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { ReportTagReason } from '../../api/ApiClient';
import type { RosterEntry } from '../../domain/types';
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
  ENTER_NUMBER_SWITCH_LABEL,
  FIND_RIDER_CHOOSE_REASON_NOTE,
  FIND_RIDER_NO_RESULTS,
  FIND_RIDER_NO_ROSTER_MESSAGE,
  FIND_RIDER_NO_TAG_NUMBER_NOTE,
  FIND_RIDER_SWITCH_LABEL,
  FIND_RIDER_SYNC_NOTE,
  FIND_RIDER_UNAVAILABLE_MESSAGE,
  REPORT_TAG_CONSEQUENCE_LINE,
  REPORT_TAG_FAILURE_ACTION,
  REPORT_TAG_NOT_IN_ROSTER_HINT,
  REPORT_TAG_OUTCOME_COPY,
  REPORT_TAG_REASON_LABELS,
  REPORT_TAG_REASON_OPTIONS,
  REPORT_TAG_SCREEN_TITLE,
  ROSTER_MATCH_NOT_FOUND_VALUE,
  type ReportTagOutcome,
} from './reportTagCopy';
import {
  INVENTORY_NUMBER_INVALID_MESSAGE,
  INVENTORY_NUMBER_PLACEHOLDER,
  isValidInventoryNumber,
  normalizeInventoryNumber,
} from './reportTagValidation';
import { useReportTag, type ReportTagController } from './useReportTag';

export const REPORT_TAG_TEST_IDS = {
  numberInput: 'report-tag-number-input',
  numberError: 'report-tag-number-error',
  switchModeButton: 'report-tag-switch-mode-button',
  riderSearchInput: 'report-tag-rider-search-input',
  riderSearchMessage: 'report-tag-rider-search-message',
  riderResultPrefix: 'report-tag-rider-result-',
  rosterMatchName: 'report-tag-roster-match-name',
  rosterMatchClub: 'report-tag-roster-match-club',
  rosterMatchNotFound: 'report-tag-roster-match-not-found',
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

/** A TextInput that draws the focus ring (DESIGN.md "Focus") around itself. */
function FocusableTextInput({
  onFocus,
  onBlur,
  style,
  ...textInputProps
}: TextInputProps & { value: string }) {
  const { colors } = useTheme();
  const [isFocused, setIsFocused] = useState(false);
  return (
    <TextInput
      {...textInputProps}
      onFocus={(event) => {
        setIsFocused(true);
        onFocus?.(event);
      }}
      onBlur={(event) => {
        setIsFocused(false);
        onBlur?.(event);
      }}
      placeholderTextColor={colors.textSecondary}
      autoCorrect={false}
      spellCheck={false}
      style={[
        styles.numberField,
        textInputProps.value === '' ? styles.numberFieldShowingPlaceholder : undefined,
        {
          backgroundColor: colors.surface,
          color: colors.textPrimary,
          borderColor: isFocused ? colors.focusRing : colors.border,
          borderWidth: isFocused ? FOCUSED_BORDER_WIDTH : BORDER_WIDTH.card,
        },
        style,
      ]}
    />
  );
}

function FormStep({ controller }: { controller: ReportTagController }) {
  const { colors } = useTheme();
  const isFindRiderMode = controller.formMode === 'find_rider';
  return (
    <>
      <Button
        testID={REPORT_TAG_TEST_IDS.switchModeButton}
        label={isFindRiderMode ? ENTER_NUMBER_SWITCH_LABEL : FIND_RIDER_SWITCH_LABEL}
        variant="secondary"
        onPress={controller.switchFormMode}
      />

      {isFindRiderMode ? (
        <View style={styles.fieldGroup}>
          <Text
            style={[styles.fieldLabel, { color: colors.textSecondary }]}
            accessibilityElementsHidden
            importantForAccessibility="no"
          >
            Rider name
          </Text>
          <FocusableTextInput
            testID={REPORT_TAG_TEST_IDS.riderSearchInput}
            value={controller.riderSearch.searchQuery}
            onChangeText={controller.riderSearch.updateSearchQuery}
            placeholder="Search by name"
            accessibilityLabel="Rider name"
            autoCapitalize="words"
            returnKeyType="search"
          />
          <Text style={[styles.hint, { color: colors.textSecondary }]}>{FIND_RIDER_SYNC_NOTE}</Text>
        </View>
      ) : (
        <View style={styles.fieldGroup}>
          {/* Visible label; hidden from screen readers because the field carries the same label. */}
          <Text
            style={[styles.fieldLabel, { color: colors.textSecondary }]}
            accessibilityElementsHidden
            importantForAccessibility="no"
          >
            Inventory number
          </Text>
          <FocusableTextInput
            testID={REPORT_TAG_TEST_IDS.numberInput}
            value={controller.inventoryNumberText}
            onChangeText={controller.updateInventoryNumberText}
            onSubmitEditing={controller.continueToConfirm}
            onBlur={controller.markInventoryNumberTouched}
            placeholder={INVENTORY_NUMBER_PLACEHOLDER}
            accessibilityLabel="Inventory number"
            autoCapitalize="characters"
            returnKeyType="next"
          />
          {controller.isInventoryNumberErrorVisible && (
            <InlineMessage
              testID={REPORT_TAG_TEST_IDS.numberError}
              message={INVENTORY_NUMBER_INVALID_MESSAGE}
            />
          )}
        </View>
      )}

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

      {isFindRiderMode && <RiderSearchResults controller={controller} />}

      <Text style={[styles.hint, { color: colors.textSecondary }]}>
        {REPORT_TAG_NOT_IN_ROSTER_HINT}
      </Text>

      <View style={styles.actions}>
        {!isFindRiderMode && (
          <Button
            testID={REPORT_TAG_TEST_IDS.continueButton}
            label="Continue"
            onPress={controller.continueToConfirm}
            isDisabled={!controller.canContinue}
          />
        )}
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

function RiderSearchResults({ controller }: { controller: ReportTagController }) {
  const { colors } = useTheme();
  const { availability, results, hasSearched } = controller.riderSearch;
  const isReasonChosen = controller.reason !== undefined;
  const message = (() => {
    if (availability === 'no_roster') return FIND_RIDER_NO_ROSTER_MESSAGE;
    if (availability === 'unavailable') return FIND_RIDER_UNAVAILABLE_MESSAGE;
    if (availability === 'ready' && hasSearched && results.length === 0) {
      return FIND_RIDER_NO_RESULTS;
    }
    return undefined;
  })();
  return (
    <View style={styles.fieldGroup}>
      {message !== undefined && (
        <Text
          testID={REPORT_TAG_TEST_IDS.riderSearchMessage}
          accessibilityRole="alert"
          style={[styles.hint, { color: colors.textPrimary }]}
        >
          {message}
        </Text>
      )}
      {!isReasonChosen && results.length > 0 && (
        <Text style={[styles.hint, { color: colors.textSecondary }]}>
          {FIND_RIDER_CHOOSE_REASON_NOTE}
        </Text>
      )}
      {results.map((rosterEntry) => (
        <RiderResultRow
          key={rosterEntry.qrIdHash}
          rosterEntry={rosterEntry}
          isReasonChosen={isReasonChosen}
          onSelect={controller.selectRider}
        />
      ))}
    </View>
  );
}

function RiderResultRow({
  rosterEntry,
  isReasonChosen,
  onSelect,
}: {
  rosterEntry: RosterEntry;
  isReasonChosen: boolean;
  onSelect: (rosterEntry: RosterEntry) => void;
}) {
  const { colors } = useTheme();
  const hasTagNumber =
    rosterEntry.inventoryNumber !== undefined &&
    isValidInventoryNumber(rosterEntry.inventoryNumber);
  const isSelectable = hasTagNumber && isReasonChosen;
  const accessibilityLabel = `${rosterEntry.riderName}, ${rosterEntry.clubName}${
    hasTagNumber ? '' : `. ${FIND_RIDER_NO_TAG_NUMBER_NOTE}`
  }`;
  return (
    <Pressable
      testID={`${REPORT_TAG_TEST_IDS.riderResultPrefix}${rosterEntry.qrIdHash}`}
      onPress={() => onSelect(rosterEntry)}
      disabled={!isSelectable}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: !isSelectable }}
      style={({ pressed }) => [
        styles.riderRow,
        { borderColor: colors.border, opacity: isSelectable ? 1 : 0.5 },
        pressed && styles.pressed,
      ]}
    >
      <Text style={[styles.reasonLabel, { color: colors.textPrimary }]}>
        {rosterEntry.riderName}
      </Text>
      <Text style={[styles.hint, { color: colors.textSecondary }]}>{rosterEntry.clubName}</Text>
      {!hasTagNumber && (
        <Text style={[styles.hint, { color: colors.textSecondary }]}>
          {FIND_RIDER_NO_TAG_NUMBER_NOTE}
        </Text>
      )}
    </Pressable>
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
        {controller.rosterMatch.status === 'found' && (
          <>
            <InfoRow
              testID={REPORT_TAG_TEST_IDS.rosterMatchName}
              label="Rider"
              value={controller.rosterMatch.entry.riderName}
            />
            <InfoRow
              testID={REPORT_TAG_TEST_IDS.rosterMatchClub}
              label="Club"
              value={controller.rosterMatch.entry.clubName}
            />
          </>
        )}
        {controller.rosterMatch.status === 'not_in_roster' && (
          <InfoRow
            testID={REPORT_TAG_TEST_IDS.rosterMatchNotFound}
            label="Rider"
            value={ROSTER_MATCH_NOT_FOUND_VALUE}
          />
        )}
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
  riderRow: {
    minHeight: TOUCH_TARGET.primaryControl,
    borderWidth: BORDER_WIDTH.card,
    borderRadius: RADIUS.button,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  hint: { ...TYPOGRAPHY.support },
  confirmGroup: { gap: SPACING.lg },
  consequence: { ...TYPOGRAPHY.bodyStrong },
  actions: { gap: SPACING.sm },
  pressed: { opacity: PRESSED_OPACITY },
});
