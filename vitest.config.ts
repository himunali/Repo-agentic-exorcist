import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The vendor/ skill templates ship a template test file whose relative
    // imports only resolve once copied into a site (see tests-agentified/).
    // It is not part of this project's test suite.
    // tests-agentified/ is a node:test suite (run: node --import tsx --test
    // "tests-agentified/*.test.mjs"), not a vitest suite — exclude it so
    // `npm test` does not try to run it as one.
    exclude: ["**/node_modules/**", "**/dist/**", "**/vendor/**", "**/tests-agentified/**"],
  },
});
