import { Command, CommanderError } from 'commander';
import { registerHttpCommand } from './diagnostics/commands/http';
import { registerLogsCommand } from './diagnostics/commands/logs';
import { registerMysqlCommand } from './diagnostics/commands/mysql';
import type { CommandContext } from './diagnostics/commands/common';
import { CliError } from './diagnostics/shared/errors';
import { writeError } from './diagnostics/shared/output';
import { registerIpCommand } from './commands/ip';
import { registerPortCommand } from './commands/port';
import { CLI_VERSION } from './version';
import { resolveProxyMode, setupProxy } from './core/proxy';
import { printError } from './utils/output';
class IpProxyError extends Error {}
export function createProgram(
  context: CommandContext = {
    signal: new AbortController().signal,
    exitCode: 0,
  },
): Command {
  const program = new Command()
    .name('toolkit-cli')
    .description('日常效率 CLI 工具集')
    .version(CLI_VERSION)
    .option('--json', 'JSON 输出')
    .option('--proxy <url>', '通过指定代理发起网络请求（IP/HTTP）')
    .option('--no-proxy', '强制直连，忽略代理环境变量（IP/HTTP）');
  program.configureOutput({ outputError: () => {} }).exitOverride();
  program.hook('preAction', (root, command) => {
    if (command.name() !== 'ip') return;
    command.setOptionValue('json', Boolean(command.optsWithGlobals().json));
    try {
      setupProxy(resolveProxyMode(root.opts().proxy));
    } catch (error) {
      printError(error instanceof Error ? error.message : String(error), {
        json: Boolean(command.optsWithGlobals().json),
      });
      throw new IpProxyError();
    }
  });
  program.hook('postAction', (_root, command) => {
    if (command.name() === 'ip')
      context.exitCode = Number(process.exitCode ?? 0);
  });
  registerIpCommand(program);
  registerPortCommand(program);
  registerHttpCommand(program, context);
  registerLogsCommand(program, context);
  registerMysqlCommand(program, context);
  return program;
}
export async function runCli(argv: string[]): Promise<number> {
  const controller = new AbortController();
  const context: CommandContext = { signal: controller.signal, exitCode: 0 };
  const interrupt = () => controller.abort('interrupt');
  process.once('SIGINT', interrupt);
  const program = createProgram(context);
  try {
    if (!argv.length) {
      program.outputHelp();
      return 0;
    }
    await program.parseAsync(argv, { from: 'user' });
    return context.exitCode;
  } catch (e) {
    if (e instanceof IpProxyError) return 1;
    if (e instanceof CommanderError && e.exitCode === 0) return 0;
    if (e instanceof CommanderError && program.args[0] === 'ip') {
      console.error(e.message);
      return 1;
    }
    return writeError(
      e instanceof CommanderError
        ? new CliError('INVALID_ARGUMENT', '命令或参数无效，请使用 --help', 2)
        : e,
      argv.includes('--json'),
    );
  } finally {
    process.removeListener('SIGINT', interrupt);
  }
}
