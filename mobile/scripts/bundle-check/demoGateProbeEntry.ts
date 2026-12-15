// Bundle entry used only by scripts/check-no-demo-in-prod.sh. It bundles the demo-gated factories
// (ApiClient and DeviceAuthenticator) on their own, so the check proves both demo gates work even
// while no screen calls them yet.
import { createApiClient } from '../../src/api/createApiClient';
import { getDeviceAuthenticator } from '../../src/session/reauth';

export const demoGateProbe = { createApiClient, getDeviceAuthenticator };
