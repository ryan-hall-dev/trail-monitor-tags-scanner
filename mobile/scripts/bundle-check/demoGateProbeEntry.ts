// Bundle entry used only by scripts/check-no-demo-in-prod.sh. It bundles the ApiClient factory on
// its own, so the check proves the demo gate works even while no screen calls the factory yet.
import { createApiClient } from '../../src/api/createApiClient';

export const demoGateProbe = createApiClient;
