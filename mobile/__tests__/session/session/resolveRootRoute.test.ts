import {
  resolveRootRoute,
  type RootRoute,
  type RootRouteSessionSnapshot,
} from '../../../src/session/resolveRootRoute';
import {
  getSessionState,
  resetSessionStoreForTests,
  sessionStore,
} from '../../../src/session/sessionStore';

const ACTIVATED_UNLOCKED: RootRouteSessionSnapshot = {
  activationState: 'activated',
  isOnboardingInProgress: false,
  isPasscodeSet: true,
  isLocked: false,
};

describe('resolveRootRoute', () => {
  it.each<[string, Partial<RootRouteSessionSnapshot>, RootRoute]>([
    ['activation unknown', { activationState: 'unknown' }, 'loading'],
    [
      'activation unknown even when locked without passcode',
      { activationState: 'unknown', isPasscodeSet: false, isLocked: true },
      'loading',
    ],
    ['revoked', { activationState: 'revoked' }, 'revoked'],
    [
      'revoked beats no passcode and lock',
      { activationState: 'revoked', isPasscodeSet: false, isLocked: true },
      'revoked',
    ],
    ['not activated', { activationState: 'not_activated' }, 'onboarding'],
    [
      'not activated without a passcode (activation needs none)',
      { activationState: 'not_activated', isPasscodeSet: false, isLocked: true },
      'onboarding',
    ],
    ['activated, passcode status unknown', { isPasscodeSet: 'unknown' }, 'loading'],
    ['activated, no passcode', { isPasscodeSet: false }, 'passcode_required'],
    [
      'activated, no passcode beats lock',
      { isPasscodeSet: false, isLocked: true },
      'passcode_required',
    ],
    [
      'activated, no passcode beats onboarding in progress',
      { isPasscodeSet: false, isOnboardingInProgress: true },
      'passcode_required',
    ],
    [
      'activated, onboarding in progress beats lock',
      { isOnboardingInProgress: true, isLocked: true },
      'onboarding',
    ],
    ['activated, locked', { isLocked: true }, 'lock'],
    ['activated, unlocked', {}, 'tabs'],
  ])('%s → %s', (_description, sessionChanges, expectedRoute) => {
    expect(resolveRootRoute({ ...ACTIVATED_UNLOCKED, ...sessionChanges })).toBe(expectedRoute);
  });

  it('accepts the store state directly and shows loading at launch', () => {
    resetSessionStoreForTests();

    expect(resolveRootRoute(getSessionState())).toBe('loading');

    sessionStore.setState({ activationState: 'activated', isPasscodeSet: true });
    expect(resolveRootRoute(getSessionState())).toBe('lock');
  });
});
