export function printResult(
  data: Record<string, unknown>,
  options: { json?: boolean; text: string },
): void {
  if (options.json) {
    console.log(JSON.stringify(data));
  } else {
    console.log(options.text);
  }
}

export function printError(message: string, options: { json?: boolean } = {}): void {
  if (options.json) {
    console.error(JSON.stringify({ error: message }));
  } else {
    console.error(`错误：${message}`);
  }
  process.exitCode = 1;
}
