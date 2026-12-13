import type { Command } from 'commander';
import { queryMysql } from '../core/mysql';
import { execute, type CommandContext } from './common';
export function registerMysqlCommand(
  program: Command,
  context: CommandContext,
): void {
  program
    .command('mysql')
    .description('MySQL 受限只读查询')
    .requiredOption('--host <host>', 'MySQL 主机')
    .option('--port <port>', 'MySQL 端口，默认 3306')
    .requiredOption('--database <name>', '数据库名')
    .requiredOption('--user <name>', '只读账号')
    .requiredOption('--password-env <name>', '密码所在的环境变量')
    .option('--ca-file <path>', '用于 TLS 校验的 CA 文件')
    .option('--no-tls', '仅本机测试可关闭 TLS')
    .requiredOption('--sql <text>', '受限 SELECT 语句')
    .option('--params <json>', '绑定参数 JSON 数组')
    .option('--max-rows <count>', '最多结果行，默认 100')
    .option('--timeout-ms <ms>', '总超时，默认 10000')
    .option('--json', 'JSON 输出')
    .action(async (opts, cmd: Command) =>
      execute(context, 'mysql', cmd, async () => {
        const data = await queryMysql(opts, context.signal);
        return { data, assertions: [] };
      }),
    );
}
