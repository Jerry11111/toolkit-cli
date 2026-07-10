import { Command } from 'commander';
import { registerIpCommand } from './commands/ip';

const program = new Command();

program
  .name('toolkit-cli')
  .description('日常效率 CLI 工具集')
  .version('0.1.0');

registerIpCommand(program);

program.parseAsync();
