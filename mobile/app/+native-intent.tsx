// Every incoming deep link passes through here before expo-router routes it (plan Decisions
// "Route gating"). V1 has no inbound deep links:
// - release builds (not demo, not __DEV__): every link other than the root is redirected to `/`;
// - development builds (__DEV__): ordinary links pass through unchanged, so the dev-client launcher
//   still works; Stack.Protected in app/_layout.tsx still guards them;
// - demo builds: ordinary links pass through unchanged (also guarded by Stack.Protected).
// `debug/...` links:
// - release / development builds: always redirected to `/`, never processed;
// - demo builds only: `debug/scan?payload=<64 hex or fixture key>` feeds the payload into the
//   camera screen's pipeline (`/scan`) and returns null (stay on the camera). It only reaches an
//   already-mounted camera (on Home it is logged as scanner_not_mounted and redirected to `/`), and
//   only while the app is unlocked (rejected to `/` otherwise);
//   `debug/scenario`, `debug/authenticator` and `debug/lock` (src/features/demo-controls) flip the
//   fake backend / fake authenticator or lock the app on any screen, then return null (stay on the
//   current screen; `/` for the launch link). Invalid ones are rejected to `/`. None can unlock.
// The demo handler (and the fixtures it imports) is reached only through the inline require below,
// so production bundles contain neither (scripts/check-no-demo-in-prod.sh).
// Expo-router warns that a throw here can crash the app, so any failure redirects to `/`.
import { isDebugDeepLink, parseDeepLink } from '../src/features/scanner/deepLinkPath';
import { logger } from '../src/logging/logger';

const ROOT_PATH = '/';

export function redirectSystemPath({
  path,
  initial,
}: {
  path: string;
  initial: boolean;
}): string | null {
  try {
    if (process.env.EXPO_PUBLIC_DEMO_MODE === '1') {
      type DemoDeepLinkModule = typeof import('../src/features/scanner/demoDebugScanDeepLink');
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const demoDeepLink = require('../src/features/scanner/demoDebugScanDeepLink');
      return (demoDeepLink as DemoDeepLinkModule).redirectDemoDeepLink(path, initial);
    }
    const parsedDeepLink = parseDeepLink(path);
    if (isDebugDeepLink(parsedDeepLink)) {
      logger.warn('deep_link.debug_link_rejected', { reason: 'not_demo_build' });
      return ROOT_PATH;
    }
    if (__DEV__ || parsedDeepLink.routeSegments.length === 0) return path;
    logger.info('deep_link.link_rejected', { reason: 'no_inbound_deep_links' });
    return ROOT_PATH;
  } catch (redirectError) {
    logger.error('deep_link.redirect_failed', { error: redirectError });
    return ROOT_PATH;
  }
}
