import type { Command } from 'commander';
import { requestHttp } from '../core/http';
import { execute, type CommandContext } from './common';
export function registerHttpCommand(
  program: Command,
  context: CommandContext,
): void {
  program
    .command('http')
    .description('HTTP 请求')
    .requiredOption('--url <url>', 'HTTP/HTTPS URL')
    .option('--method <method>', '方法，默认 GET')
    .option(
      '--header <name:value>',
      '请求头，可重复传入',
      (header: string, previous: string[]) => [...previous, header],
      [],
    )
    .option('--body <text>', '请求正文')
    .option('--timeout-ms <ms>', '总超时，默认 10000')
    .option('--proxy <url>', '显式 HTTP/HTTPS 代理')
    .option('--no-proxy', '忽略代理环境变量')
    .option('--json', 'JSON 输出')
    .action(async (opts, cmd: Command) =>
      execute(context, 'http', cmd, async () => {
        const proxy = Object.hasOwn(opts, 'proxy')
          ? opts.proxy
          : cmd.parent?.opts().proxy;
        const data = await requestHttp({ ...opts, proxy }, context.signal);
        return { data, assertions: [] };
      }),
    );
}
