import { CliError } from './errors';
import type { AssertionResult } from './assertions';
export function writeError(error: unknown, json: boolean): number {
  const e =
    error instanceof CliError
      ? error
      : new CliError('EXECUTION_FAILED', '操作失败');
  console.error(
    json
      ? JSON.stringify({ error: e.message, code: e.code })
      : `错误：${e.message} (${e.code})`,
  );
  return e.exitCode;
}
export function writeResult(
  command: string,
  data: unknown,
  assertions: AssertionResult[],
  json: boolean,
): number {
  const ok = assertions.every((a) => a.passed);
  const result = { schemaVersion: 1, command, ok, data, assertions };
  console.log(
    json
      ? JSON.stringify(result)
      : `${command}: ${ok ? '通过' : '断言失败'}\n${JSON.stringify(data, null, 2)}`,
  );
  if (!ok)
    return writeError(
      new CliError('ASSERTION_FAILED', '结果不符合断言', 3),
      json,
    );
  return 0;
}
