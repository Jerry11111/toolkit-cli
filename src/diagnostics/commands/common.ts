import type { Command } from 'commander';
import {
  type AssertionResult,
} from '../shared/assertions';
import { writeError, writeResult } from '../shared/output';
export interface CommandContext {
  signal: AbortSignal;
  exitCode: number;
}
export async function execute(
  context: CommandContext,
  name: string,
  command: Command,
  action: () => Promise<{ data: unknown; assertions: AssertionResult[] }>,
): Promise<void> {
  const json = Boolean(command.optsWithGlobals().json);
  try {
    const result = await action();
    context.exitCode = writeResult(name, result.data, result.assertions, json);
  } catch (e) {
    context.exitCode = writeError(e, json);
  }
}
