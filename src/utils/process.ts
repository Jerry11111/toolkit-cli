import { execFile } from 'node:child_process';

export type CommandResult = { stdout: string; stderr: string };
export type CommandRunner = (file: string, args: string[]) => Promise<CommandResult>;

export const runCommand: CommandRunner = (file, args) => new Promise((resolve, reject) => {
  execFile(file, args, { windowsHide: true, encoding: 'utf8', timeout: 10_000, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
    if (error) {
      if ('code' in error && error.code === 'ENOENT') error.message = `找不到系统命令：${file}`;
      Object.assign(error, { stdout, stderr });
      reject(error);
    } else resolve({ stdout, stderr });
  });
});
