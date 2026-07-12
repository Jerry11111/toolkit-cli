import { Command } from 'commander';
import { registerIpCommand } from './commands/ip';
import { resolveProxyMode, setupProxy } from './core/proxy';
import { printError } from './utils/output';
import { registerPortCommand } from './commands/port';
import { CLI_VERSION } from './version';

const program = new Command();

program
  .name('toolkit-cli')
  .description('日常效率 CLI 工具集')
  .version(CLI_VERSION)
  .option('--proxy <url>', '通过指定代理发起网络请求（优先于代理环境变量）')
  .option('--no-proxy', '强制直连，忽略代理环境变量');

program.hook('preAction', (thisCommand, actionCommand) => {
  try {
    setupProxy(resolveProxyMode(thisCommand.opts().proxy));
  } catch (err) {
    printError(err instanceof Error ? err.message : String(err), {
      json: Boolean(actionCommand.opts().json),
    });
    // printError 只置 exitCode，此处必须显式退出以阻止命令继续执行
    process.exit(1);
  }
});

registerIpCommand(program);
registerPortCommand(program);

program.parseAsync();
