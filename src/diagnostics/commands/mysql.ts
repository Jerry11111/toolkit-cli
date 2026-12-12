import type { Command } from 'commander';
import { queryMysql } from '../core/mysql';
import { evaluateAssertions } from '../shared/assertions';
import { execute, loadAssertions, type CommandContext } from './common';
export function registerMysqlCommand(
  program: Command,
  context: CommandContext,
): void {
  program
    .command('mysql')
    .description('MySQL 受限只读查询及结果断言')
    .requiredOption('--config <path>', '连接配置 JSON')
    .requiredOption('--sql-file <path>', '受限 SELECT 文件')
    .option('--params-file <path>', 'JSON 值数组')
    .option('--assert-file <path>', '结果断言 JSON')
    .option('--max-rows <count>', '最多结果行，默认 100')
    .option('--timeout-ms <ms>', '总超时，默认 10000')
    .option('--json', 'JSON 输出')
    .action(async (opts, cmd: Command) =>
      execute(context, 'mysql', cmd, async () => {
        const assertions = await loadAssertions(opts.assertFile);
        const data = await queryMysql(opts, context.signal);
        return { data, assertions: evaluateAssertions(data, assertions) };
      }),
    );
}
