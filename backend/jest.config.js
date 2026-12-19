/** @type {import('jest').Config} */
const thresholds = { branches: 80, functions: 80, lines: 80, statements: 80 };

module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  rootDir: "src",
  testMatch: ["**/tests/**/*.test.ts"],
  setupFiles: ["<rootDir>/tests/setupEnv.ts"],
  collectCoverageFrom: ["**/*.ts", "!tests/**", "!server.ts", "!scripts/**"],
  coverageDirectory: "../coverage",
  clearMocks: true,
  // Database tests share one throwaway database, so run test files one at a time.
  maxWorkers: process.env.TEST_DATABASE_URL ? 1 : "50%",
  // Only files with their own tests get the 80% bar, not the whole repo.
  coverageThreshold: {
    "**/userService.ts": thresholds,
    "**/userRepository.ts": thresholds,
    "**/userController.ts": thresholds,
    "**/storageService.ts": thresholds,
    // Sign-in is tested against a real database (src/tests/db), which CI provides.
    ...(process.env.TEST_DATABASE_URL
      ? {
          "**/services/authService.ts": thresholds,
          "**/portalAuthService.ts": thresholds,
          "**/portalAdminService.ts": thresholds,
          "**/clubService.ts": thresholds,
          "**/clubAdminService.ts": thresholds,
          "**/portalAccess.ts": thresholds,
          "**/projectService.ts": thresholds,
        }
      : {}),
  },
};
