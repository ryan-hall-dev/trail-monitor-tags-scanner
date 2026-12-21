// Every user-facing string of the Report a tag screen (DESIGN.md "Report a tag"). Result texts are
// chosen from the error class and failure kind, never from a response body. Only the two success
// outcomes may say the tag is blocked.
import type { ReportTagReason } from '../../api/ApiClient';

export const REPORT_TAG_SCREEN_TITLE = 'Report a tag';
export const REPORT_TAG_NOT_IN_ROSTER_HINT =
  'Rider not in the roster? Let them continue and contact Trail Monitor.';
export const REPORT_TAG_CONSEQUENCE_LINE =
  'This revokes the tag now. The rider needs a replacement.';

export const REPORT_TAG_REASON_OPTIONS: readonly ReportTagReason[] = ['damaged', 'lost', 'stolen'];
export const REPORT_TAG_REASON_LABELS: Record<ReportTagReason, string> = {
  damaged: 'Damaged',
  lost: 'Lost',
  stolen: 'Stolen',
};

export type ReportTagOutcome =
  | 'reported'
  | 'already_reported'
  | 'not_sent_offline'
  | 'may_have_been_received'
  | 'rate_limited'
  | 'invalid_number'
  | 'tag_not_found'
  | 'tag_conflict'
  | 'no_active_clubs'
  | 'unknown_failure';

export interface ReportTagOutcomeCopy {
  title: string;
  message: string;
}

export const REPORT_TAG_CONFLICT_MESSAGE =
  'This tag was already replaced, or already reported with a different reason. Contact the platform admin.';

export const REPORT_TAG_OUTCOME_COPY: Record<ReportTagOutcome, ReportTagOutcomeCopy> = {
  reported: {
    title: 'Tag reported',
    message: 'The tag is now blocked. The rider needs a replacement.',
  },
  already_reported: {
    title: 'Already reported',
    message: 'This tag was already reported and is blocked. The rider needs a replacement.',
  },
  not_sent_offline: {
    title: 'Report not sent',
    message: 'Report not sent. Connect and try again.',
  },
  may_have_been_received: {
    title: 'Report may have been received',
    message: 'The report may have been received. Try again; repeating is safe.',
  },
  rate_limited: {
    title: 'Too many attempts',
    message: 'Too many attempts. Try again shortly.',
  },
  invalid_number: {
    title: 'Invalid number',
    message: 'The platform did not accept this inventory number. Check the number on the tag.',
  },
  tag_not_found: {
    title: 'Tag not found',
    message: 'Tag not found for this device’s clubs',
  },
  tag_conflict: {
    title: 'Tag cannot be reported',
    message: REPORT_TAG_CONFLICT_MESSAGE,
  },
  no_active_clubs: {
    title: 'No active clubs',
    message: 'This scanner has no active clubs. Ask your platform admin.',
  },
  unknown_failure: {
    title: 'Something went wrong',
    message:
      'Something went wrong. The tag may not be blocked. Try again or contact the platform admin.',
  },
};

/** What the failure result offers besides Close: retry the same report, fix the number, or nothing. */
export type ReportTagFailureAction = 'try_again' | 'edit_number' | 'none';

export const REPORT_TAG_FAILURE_ACTION: Record<ReportTagOutcome, ReportTagFailureAction> = {
  reported: 'none',
  already_reported: 'none',
  not_sent_offline: 'try_again',
  may_have_been_received: 'try_again',
  rate_limited: 'try_again',
  unknown_failure: 'try_again',
  invalid_number: 'edit_number',
  tag_not_found: 'edit_number',
  tag_conflict: 'none',
  no_active_clubs: 'none',
};
