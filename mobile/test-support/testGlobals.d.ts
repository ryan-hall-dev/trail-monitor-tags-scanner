// TypeScript 6 no longer loads every @types package automatically; this pulls in the Jest globals
// (describe/it/expect/jest) and Node types for tests and test-support files.
/// <reference types="jest" />
/// <reference types="node" />
