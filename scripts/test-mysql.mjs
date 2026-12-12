import { spawnSync } from 'node:child_process';
// Explicit opt-in integration gate: missing configuration is a failure, never a green skip.
const result = spawnSync(
  process.execPath,
  [
    'node_modules/vitest/vitest.mjs',
    'run',
    'tests/diagnostics/integration/mysql.test.ts',
  ],
  {
    env: { ...process.env, TOOLKIT_REQUIRE_MYSQL_TESTS: '1' },
    stdio: 'inherit',
    windowsHide: true,
  },
);
process.exitCode = result.status ?? 1;
