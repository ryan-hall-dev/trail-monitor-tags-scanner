// The root gate (plan Decisions "Route gating"): a pure function from the session to the one
// route group that may be shown. app/_layout.tsx applies it with Stack.Protected, e.g.
// `const rootRoute = useSessionStore(resolveRootRoute);` (a string, so no extra re-renders).
import type { SessionState } from './sessionStore';

export type RootRoute =
  'loading' | 'onboarding' | 'revoked' | 'passcode_required' | 'lock' | 'tabs';

export type RootRouteSessionSnapshot = Pick<
  SessionState,
  'activationState' | 'isOnboardingInProgress' | 'isPasscodeSet' | 'isLocked'
>;

/**
 * Precedence, first match wins:
 * 1. activation unknown (startup not finished) → loading
 * 2. revoked → revoked
 * 3. not activated → onboarding (activation itself needs no passcode)
 * 4. activated, passcode status not yet checked → loading
 * 5. activated, no device passcode → passcode_required. This beats onboarding on purpose: the
 *    onboarding's first authentication (and every later unlock) cannot succeed without a
 *    passcode, so the user sets one first and then returns to the onboarding.
 * 6. activated, onboarding still in progress → onboarding (it runs its own first authentication)
 * 7. locked → lock
 * 8. otherwise → tabs
 */
export function resolveRootRoute(session: RootRouteSessionSnapshot): RootRoute {
  switch (session.activationState) {
    case 'unknown':
      return 'loading';
    case 'revoked':
      return 'revoked';
    case 'not_activated':
      return 'onboarding';
    case 'activated':
      break;
  }
  if (session.isPasscodeSet === 'unknown') return 'loading';
  if (!session.isPasscodeSet) return 'passcode_required';
  if (session.isOnboardingInProgress) return 'onboarding';
  if (session.isLocked) return 'lock';
  return 'tabs';
}
