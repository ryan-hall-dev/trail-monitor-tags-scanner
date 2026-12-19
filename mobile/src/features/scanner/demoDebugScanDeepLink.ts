// DEMO ONLY (plan Decisions "Route gating", task 5.1b): handles
// `trailmonitortags-demo://debug/scan?payload=<64 hex or fixture key>` by feeding the payload into
// the camera screen's pipeline (route `/scan`) through simulateScanBus. It only reaches an
// already-mounted camera: there is no queue, so on Home it is logged and rejected. Reach it only
// through the inline require gated on `process.env.EXPO_PUBLIC_DEMO_MODE === '1'` in
// app/+native-intent.tsx, never at top level.
// The demo fixtures are loaded the same way (an inline, demo-gated require), never imported.
//
// The link is rejected (redirect to `/` = Home, payload never processed) unless the unlocked app is
// showing: never while locked, not activated, onboarding or revoked. An emitted scan returns null
// (stay on the camera; a redirect to `/` would navigate away from it).
// The demo control links (`debug/scenario`, `debug/authenticator`, `debug/lock`) are dispatched to
// src/features/demo-controls, which apply on every root route and never unlock.
import { logger } from '../../logging/logger';
import { resolveRootRoute } from '../../session/resolveRootRoute';
import { getSessionState } from '../../session/sessionStore';
import { demoControlDeepLinkHandler } from '../demo-controls/demoControlDeepLink';
import { findDemoControlName } from '../demo-controls/parseDemoControlDeepLink';
import { isDebugDeepLink, parseDeepLink } from './deepLinkPath';
import { emitSimulatedScan } from './simulateScanBus';

const ROOT_PATH = '/';
const QR_TEXT_PATTERN = /^[0-9a-fA-F]{64}$/;

/** Fixture keys accepted in place of a 64-hex payload (see src/api/fake/fixtures.ts). */
function loadDemoScanPayloadByFixtureKey(): ReadonlyMap<string, string> {
  if (process.env.EXPO_PUBLIC_DEMO_MODE !== '1') {
    throw new Error('Demo scan fixtures are only available in demo builds.');
  }
  type DemoFixturesModule = typeof import('../../api/fake/fixtures');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const demoFixtures = require('../../api/fake/fixtures') as DemoFixturesModule;
  const fixtureQrText = (fixtureId: Parameters<DemoFixturesModule['findDemoTagFixture']>[0]) =>
    demoFixtures.findDemoTagFixture(fixtureId).qrText;
  return new Map([
    ['valid', fixtureQrText('valid_with_emergency_contact')],
    ['valid_no_contact', fixtureQrText('valid_without_emergency_contact')],
    ['expired', fixtureQrText('expired')],
    ['not_yet_valid', fixtureQrText('not_yet_valid')],
    ['revoked', fixtureQrText('revoked')],
    ['rider_inactive', fixtureQrText('rider_inactive')],
    ['rider_cancelled', fixtureQrText('rider_cancelled')],
    ['tag_damaged', fixtureQrText('tag_damaged')],
    ['cancelled', fixtureQrText('unrecognised_status_cancelled')],
    ['other_club', fixtureQrText('other_club')],
    ['unknown', demoFixtures.DEMO_UNREGISTERED_QR_TEXT],
    ['invalid', demoFixtures.DEMO_INVALID_QR_TEXT],
  ]);
}

/**
 * The raw payload to scan for a fixture key or a 64-hex QR text; null for anything else. Throws
 * outside demo builds.
 */
export function resolveDemoScanPayload(payloadParameter: string | undefined): string | null {
  if (payloadParameter === undefined) return null;
  const fixturePayload = loadDemoScanPayloadByFixtureKey().get(payloadParameter);
  if (fixturePayload !== undefined) return fixturePayload;
  return QR_TEXT_PATTERN.test(payloadParameter) ? payloadParameter : null;
}

/**
 * redirectSystemPath for demo builds. Non-debug links pass through unchanged; null means "stay on
 * the current screen" (a control link applied while the app runs, or a scan handed to the
 * camera). Throws on a malformed URL.
 */
export function redirectDemoDeepLink(path: string, isInitialLink: boolean): string | null {
  const parsedDeepLink = parseDeepLink(path);
  if (!isDebugDeepLink(parsedDeepLink)) return path;
  if (findDemoControlName(parsedDeepLink) !== null) {
    return demoControlDeepLinkHandler.redirectDemoControlDeepLink(parsedDeepLink, isInitialLink);
  }

  if (parsedDeepLink.routeSegments.join('/').toLowerCase() !== 'debug/scan') {
    logger.warn('deep_link.debug_link_rejected', { reason: 'unknown_debug_route' });
    return ROOT_PATH;
  }
  const rootRoute = resolveRootRoute(getSessionState());
  if (rootRoute !== 'tabs') {
    logger.warn('deep_link.debug_link_rejected', { reason: 'not_unlocked', rootRoute });
    return ROOT_PATH;
  }
  const rawPayload = resolveDemoScanPayload(parsedDeepLink.queryParameters.payload);
  if (rawPayload === null) {
    logger.warn('deep_link.debug_link_rejected', { reason: 'unrecognised_scan_value' });
    return ROOT_PATH;
  }
  if (!emitSimulatedScan(rawPayload)) {
    logger.warn('deep_link.debug_link_rejected', { reason: 'scanner_not_mounted' });
    return ROOT_PATH;
  }
  return null;
}
