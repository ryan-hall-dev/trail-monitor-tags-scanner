// State machine of the Report a tag screen: form -> confirm -> sending -> result.
//
// - Only one request at a time (a ref guard, as taps can arrive before the next render).
// - The request is aborted on unmount; its late result is dropped.
// - DeviceRevokedError (401) is the only wipe, as in useScanFlow. 403, 404, 409, 422 never wipe.
// - RequestCancelledError (unmount or a wipe mid-request) is dropped silently.
// - The outcome is chosen from the error class and failure kind, never from a body.
// - Find rider mode (session 2): the roster search and the confirm-step roster match are local reads
//   (useRosterLookup). Selecting a rider with a number fills it and goes straight to confirm; the
//   request body is still only the number and the reason.
// - Logging: the outcome class only. Never the inventory number, the reason, a name, the search
//   query or an error object.
import { useCallback, useEffect, useRef, useState } from 'react';

import type { ReportTagReason } from '../../api/ApiClient';
import { getSharedApiClient } from '../../api/createApiClient';
import {
  ClubInactiveError,
  ContractError,
  DeviceRevokedError,
  NetworkError,
  RequestCancelledError,
  TagConflictError,
  TagNotFoundError,
} from '../../api/errors';
import type { RosterEntry } from '../../domain/types';
import { logger } from '../../logging/logger';
import { recordAppActivity } from '../../session/appLock';
import { getAuthenticationCredentials, wipeDevice } from '../../session/deviceSession';
import type { ReportTagOutcome } from './reportTagCopy';
import {
  useRiderSearch,
  useRosterMatch,
  type RiderSearchState,
  type RosterMatch,
} from './useRosterLookup';
import { isValidInventoryNumber, normalizeInventoryNumber } from './reportTagValidation';

export type ReportTagPhase = 'form' | 'confirm' | 'sending' | 'result';

const INVALID_NUMBER_HTTP_STATUS = 422;

export function describeReportFailure(error: unknown): ReportTagOutcome {
  if (error instanceof TagNotFoundError) return 'tag_not_found';
  if (error instanceof TagConflictError) return 'tag_conflict';
  if (error instanceof ClubInactiveError) return 'no_active_clubs';
  if (error instanceof NetworkError) {
    if (error.failureKind === 'connection_failed') return 'not_sent_offline';
    if (error.failureKind === 'rate_limited') return 'rate_limited';
    return 'may_have_been_received';
  }
  if (error instanceof ContractError && error.httpStatus === INVALID_NUMBER_HTTP_STATUS) {
    return 'invalid_number';
  }
  return 'unknown_failure';
}

export type ReportTagFormMode = 'enter_number' | 'find_rider';

export interface ReportTagController {
  formMode: ReportTagFormMode;
  switchFormMode: () => void;
  riderSearch: RiderSearchState;
  /** Only rows with a tag number can be selected, and only once a reason is chosen. */
  selectRider: (rosterEntry: RosterEntry) => void;
  /** Roster row for the number on the confirm step; found, not in the roster, or unreadable. */
  rosterMatch: RosterMatch;
  phase: ReportTagPhase;
  inventoryNumberText: string;
  updateInventoryNumberText: (nextText: string) => void;
  /** Set once the field lost focus or Continue was tried: the inline error shows only then. */
  isInventoryNumberErrorVisible: boolean;
  markInventoryNumberTouched: () => void;
  reason: ReportTagReason | undefined;
  selectReason: (nextReason: ReportTagReason) => void;
  canContinue: boolean;
  continueToConfirm: () => void;
  backToForm: () => void;
  sendReport: () => void;
  isSending: boolean;
  outcome: ReportTagOutcome | undefined;
  /** Failure result -> back to the confirm step. */
  tryAgain: () => void;
  /** Failure result -> back to the form with the number and reason kept. */
  editNumber: () => void;
}

export function useReportTag(): ReportTagController {
  const [phase, setPhase] = useState<ReportTagPhase>('form');
  const [formMode, setFormMode] = useState<ReportTagFormMode>('enter_number');
  const [inventoryNumberText, setInventoryNumberText] = useState('');
  const [isInventoryNumberTouched, setIsInventoryNumberTouched] = useState(false);
  const [reason, setReason] = useState<ReportTagReason | undefined>(undefined);
  const [outcome, setOutcome] = useState<ReportTagOutcome | undefined>(undefined);
  const isSendInFlightRef = useRef(false);
  const inFlightAbortControllerRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      inFlightAbortControllerRef.current?.abort();
      inFlightAbortControllerRef.current = null;
    };
  }, []);

  const riderSearch = useRiderSearch(phase === 'form' && formMode === 'find_rider');
  const rosterMatch = useRosterMatch(
    phase === 'confirm' || phase === 'sending',
    inventoryNumberText,
  );

  const isNumberValid = isValidInventoryNumber(inventoryNumberText);
  const canContinue = isNumberValid && reason !== undefined;

  const continueToConfirm = useCallback(() => {
    setIsInventoryNumberTouched(true);
    if (canContinue) setPhase('confirm');
  }, [canContinue]);

  const switchFormMode = useCallback(() => {
    setFormMode((currentMode) => (currentMode === 'enter_number' ? 'find_rider' : 'enter_number'));
  }, []);

  const selectRider = useCallback(
    (rosterEntry: RosterEntry) => {
      if (rosterEntry.inventoryNumber === undefined || reason === undefined) return;
      // A roster number that fails the entry rule would dead-end on confirm: not selectable.
      if (!isValidInventoryNumber(rosterEntry.inventoryNumber)) return;
      setInventoryNumberText(rosterEntry.inventoryNumber);
      setPhase('confirm');
    },
    [reason],
  );

  const backToForm = useCallback(() => {
    if (isSendInFlightRef.current) return;
    setPhase('form');
  }, []);

  const tryAgain = useCallback(() => {
    setOutcome(undefined);
    setPhase('confirm');
  }, []);

  const editNumber = useCallback(() => {
    setOutcome(undefined);
    setPhase('form');
  }, []);

  const sendReport = useCallback(() => {
    if (isSendInFlightRef.current || reason === undefined || !isNumberValid) return;
    isSendInFlightRef.current = true;
    recordAppActivity();
    const abortController = new AbortController();
    inFlightAbortControllerRef.current = abortController;
    setPhase('sending');
    const inventoryNumber = normalizeInventoryNumber(inventoryNumberText);

    void (async () => {
      try {
        const credentials = await getAuthenticationCredentials();
        const reportResult = await getSharedApiClient().reportTag(
          { inventoryNumber, reason },
          credentials,
          abortController.signal,
        );
        logger.info('report_tag.outcome', { outcome: reportResult.status });
        if (!isMountedRef.current) return;
        setOutcome(reportResult.status);
        setPhase('result');
      } catch (reportError) {
        if (reportError instanceof DeviceRevokedError) {
          // The root gate then shows Access Revoked; the screen keeps showing "sending" meanwhile.
          logger.warn('report_tag.device_revoked');
          wipeDevice('revoked').catch((wipeError: unknown) => {
            logger.error('report_tag.revocation_wipe_failed', { error: wipeError });
            if (!isMountedRef.current) return;
            setOutcome('unknown_failure');
            setPhase('result');
          });
          return;
        }
        if (reportError instanceof RequestCancelledError || !isMountedRef.current) return;
        const failureOutcome = describeReportFailure(reportError);
        logger.warn('report_tag.outcome', { outcome: failureOutcome });
        setOutcome(failureOutcome);
        setPhase('result');
      } finally {
        isSendInFlightRef.current = false;
        if (inFlightAbortControllerRef.current === abortController) {
          inFlightAbortControllerRef.current = null;
        }
      }
    })();
  }, [inventoryNumberText, isNumberValid, reason]);

  return {
    formMode,
    switchFormMode,
    riderSearch,
    selectRider,
    rosterMatch,
    phase,
    inventoryNumberText,
    updateInventoryNumberText: setInventoryNumberText,
    isInventoryNumberErrorVisible:
      isInventoryNumberTouched && inventoryNumberText.trim() !== '' && !isNumberValid,
    markInventoryNumberTouched: () => setIsInventoryNumberTouched(true),
    reason,
    selectReason: setReason,
    canContinue,
    continueToConfirm,
    backToForm,
    sendReport,
    isSending: phase === 'sending',
    outcome,
    tryAgain,
    editNumber,
  };
}
