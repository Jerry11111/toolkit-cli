import type { Command } from 'commander';
import { requestHttp } from '../core/http';
import { evaluateAssertions } from '../shared/assertions';
import { positiveInteger } from '../shared/limits';
import { execute, loadAssertions, type CommandContext } from './common';
export function registerHttpCommand(
  program: Command,
  context: CommandContext,
): void {
  program
    .command('http')
    .description('HTTP 请求及业务断言')
    .requiredOption('--url <url>', 'HTTP/HTTPS URL')
    .option('--method <method>', '方法，默认 GET')
    .option('--headers-file <path>', 'JSON 请求头')
    .option('--body-file <path>', '请求正文文件')
    .option('--expect-status <status>', '期望状态码，默认 2xx')
    .option('--assert-file <path>', '业务断言 JSON')
    .option('--timeout-ms <ms>', '总超时，默认 10000')
    .option('--proxy <url>', '显式 HTTP/HTTPS 代理')
    .option('--no-proxy', '忽略代理环境变量')
    .option('--json', 'JSON 输出')
    .action(async (opts, cmd: Command) =>
      execute(context, 'http', cmd, async () => {
        const assertions = await loadAssertions(opts.assertFile);
        const proxy = Object.hasOwn(opts, 'proxy')
          ? opts.proxy
          : cmd.parent?.opts().proxy;
        const data = await requestHttp({ ...opts, proxy }, context.signal);
        const status =
          opts.expectStatus === undefined
            ? undefined
            : positiveInteger(opts.expectStatus, 200, 599);
        return {
          data,
          assertions: [
            {
              path: '/status',
              op: status === undefined ? '2xx' : 'eq',
              passed:
                status === undefined
                  ? data.status >= 200 && data.status <= 299
                  : data.status === status,
            },
            ...evaluateAssertions(data, assertions),
          ],
        };
      }),
    );
}
