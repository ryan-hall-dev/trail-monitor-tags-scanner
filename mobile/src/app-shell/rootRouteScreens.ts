// Which root Stack screens each gate value unlocks (plan Decisions "Route gating"). The root layout
// wraps each list in a Stack.Protected whose guard is `resolveRootRoute(session) === route`.
//
// Every route file under app/ MUST be listed here: expo-router adds an undeclared route to the
// Stack WITHOUT a guard, which would make it reachable while locked or not activated. The test
// __tests__/app/rootRouteScreens.test.ts fails when a route file is missing from this map.
//
// Routes in a group without its own _layout (like `(onboarding)` today) are listed one by one; if
// the group gets a _layout, list the group name instead (4b agents must NOT edit this file;
// the coordinator pre-declared the 4b routes and their placeholder files).
import type { RootRoute } from '../session/resolveRootRoute';

export type GatedRootRoute = Exclude<RootRoute, 'loading'>;

export const ROOT_ROUTE_SCREEN_NAMES: Readonly<Record<GatedRootRoute, readonly string[]>> = {
  onboarding: ['(onboarding)/activate', '(onboarding)/activated', '(onboarding)/roster-ready'],
  revoked: ['revoked'],
  passcode_required: ['passcode-required'],
  lock: ['lock'],
  tabs: ['(tabs)', 'scan', 'report-tag', 'emergency/[historyId]'],
};

export const GATED_ROOT_ROUTES = Object.keys(ROOT_ROUTE_SCREEN_NAMES) as GatedRootRoute[];
