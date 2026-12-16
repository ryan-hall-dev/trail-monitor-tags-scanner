// Bundle entry used only by scripts/check-no-demo-in-prod.sh. It bundles the demo-gated entry
// points (the ApiClient and DeviceAuthenticator factories, and the deep-link redirect that reaches
// the debug scan and demo control links) on their own, so the check proves every demo gate works
// independently of which screens call them.
import { redirectSystemPath } from '../../app/+native-intent';
import { createApiClient } from '../../src/api/createApiClient';
import { getDeviceAuthenticator } from '../../src/session/reauth';

export const demoGateProbe = { createApiClient, getDeviceAuthenticator, redirectSystemPath };
