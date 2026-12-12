import type { Command } from 'commander';
import { queryLogs } from '../core/logs';
import { positiveInteger } from '../shared/limits';
import { execute, type CommandContext } from './common';
export function registerLogsCommand(
  program: Command,
  context: CommandContext,
): void {
  program
    .command('logs')
    .description('只读查询本机 UTF-8 日志文件')
    .requiredOption('--file <path>', '普通日志文件')
    .requiredOption('--contains <text>', '大小写敏感的单行字面量')
    .option('--min-matches <count>', '最少匹配数，默认 1，允许 0')
    .option('--max-results <count>', '结果上限，默认 100')
    .option('--max-bytes <bytes>', '文件扫描大小，默认 10 MiB')
    .option('--timeout-ms <ms>', '总超时，默认 10000')
    .option('--json', 'JSON 输出')
    .action(async (opts, cmd: Command) =>
      execute(context, 'logs', cmd, async () => {
        const min = positiveInteger(opts.minMatches, 1, 1000, true);
        const data = await queryLogs(opts, context.signal);
        return {
          data,
          assertions: [
            { path: '/matchCount', op: 'gte', passed: data.matchCount >= min },
          ],
        };
      }),
    );
}
