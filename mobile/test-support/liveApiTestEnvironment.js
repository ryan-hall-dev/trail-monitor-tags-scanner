// Jest environment for `npm run test:live` only. The jest-expo setup files replace the global
// fetch with Expo's stubbed native fetch, so the real Node fetch is kept here, before they run,
// as `nodeFetchForLiveApiTests`.
const { TestEnvironment: NodeEnvironment } = require('jest-environment-node');

class LiveApiTestEnvironment extends NodeEnvironment {
  constructor(config, context) {
    super(config, context);
    this.global.nodeFetchForLiveApiTests = this.global.fetch;
  }
}

module.exports = LiveApiTestEnvironment;
