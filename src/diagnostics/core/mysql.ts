import mysql, {
  type Connection,
  type ConnectionOptions,
  type FieldPacket,
} from 'mysql2';
import { dirname, resolve } from 'node:path';
import { fields } from '../shared/assertions';
import { CliError, checkAbort, deadline, invalid } from '../shared/errors';
import { readBoundedFile, readJsonFile, decodeUtf8 } from '../shared/files';
import { CONFIG_BYTES, RESULT_BYTES, positiveInteger } from '../shared/limits';
import { validateSql } from './sql-policy';

interface MysqlFileOptions {
  config: string;
  sqlFile: string;
  paramsFile?: string;
}
interface MysqlDirectOptions {
  host: string;
  port?: unknown;
  database: string;
  user: string;
  passwordEnv: string;
  tls?: boolean;
  caFile?: string;
  sql: string;
  params?: string;
}
export type MysqlOptions = (MysqlFileOptions | MysqlDirectOptions) & {
  timeoutMs?: unknown;
  maxRows?: unknown;
};
function destroyConnection(connection?: Connection): void {
  if (!connection) return;
  connection.destroy();
  // mysql2 3.x destroy() calls stream.end(), leaving a half-open peer able to
  // keep the CLI alive. This stream belongs exclusively to this connection.
  (
    connection as Connection & { stream?: { destroy(): void } }
  ).stream?.destroy();
}
async function connectionOptions(
  options: MysqlOptions,
  timeout: number,
): Promise<ConnectionOptions> {
  let config: Record<string, unknown>;
  let base = process.cwd();
  if ('config' in options) {
    const raw = await readJsonFile(options.config);
    fields(raw, ['host', 'port', 'database', 'user', 'passwordEnv', 'tls']);
    config = raw;
    base = dirname(resolve(options.config));
  } else {
    if (options.tls === false && options.caFile !== undefined)
      invalid('关闭 MySQL TLS 时不能指定 CA');
    const tls = options.caFile === undefined
      ? options.tls
      : { caFile: options.caFile };
    config = { ...options, tls };
  }
  for (const key of ['host', 'database', 'user', 'passwordEnv'])
    if (typeof config[key] !== 'string' || !config[key])
      invalid('MySQL 连接配置无效');
  const host = config.host as string;
  if (!/^[A-Za-z0-9_.:\-\[\]]+$/.test(host)) invalid('MySQL 主机无效');
  const password = process.env[config.passwordEnv as string];
  if (password === undefined) invalid('MySQL 密码环境变量未定义');
  let ssl: ConnectionOptions['ssl'] = { rejectUnauthorized: true };
  if (config.tls === false) {
    if (!['127.0.0.1', '::1', 'localhost'].includes(host))
      invalid('仅本机测试可关闭 MySQL TLS');
    ssl = undefined;
  } else if (config.tls !== undefined && config.tls !== true) {
    fields(config.tls, ['caFile']);
    if (typeof config.tls.caFile !== 'string' || !config.tls.caFile)
      invalid('MySQL CA 配置无效');
    ssl = {
      rejectUnauthorized: true,
      ca: await readBoundedFile(
        resolve(base, config.tls.caFile),
        CONFIG_BYTES,
      ),
    };
  }
  return {
    host,
    port: positiveInteger(config.port, 3306, 65535),
    database: config.database as string,
    user: config.user as string,
    password,
    ssl,
    connectTimeout: timeout,
    multipleStatements: false,
    flags: ['-LOCAL_FILES'],
    rowsAsArray: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
    decimalNumbers: false,
    dateStrings: true,
  };
}
export async function queryMysql(options: MysqlOptions, signal?: AbortSignal) {
  const maxRows = positiveInteger(options.maxRows, 100, 1000);
  const timeoutMs = positiveInteger(options.timeoutMs, 10000, 60000);
  checkAbort(signal);
  const config = await connectionOptions(options, timeoutMs);
  let source: string;
  let params: unknown = [];
  if ('config' in options) {
    source = decodeUtf8(
      await readBoundedFile(options.sqlFile, CONFIG_BYTES, signal),
    );
    if (options.paramsFile) params = await readJsonFile(options.paramsFile);
  } else {
    source = options.sql;
    if (
      Buffer.byteLength(source) > CONFIG_BYTES ||
      Buffer.byteLength(options.params ?? '') > CONFIG_BYTES
    )
      invalid('SQL 或参数超出大小上限');
    if (options.params !== undefined) {
      try {
        params = JSON.parse(options.params);
      } catch {
        invalid('SQL 参数必须为有效 JSON');
      }
    }
  }
  if (!Array.isArray(params)) invalid('SQL 参数必须为 JSON 数组');
  const query = validateSql(source, params, maxRows);
  const timer = deadline(timeoutMs, signal);
  let rejectAbort: (reason: unknown) => void = () => {};
  const aborted = new Promise<never>((_resolve, reject) => {
    rejectAbort = reject;
  });
  let connection: Connection | undefined;
  let stream:
    ReturnType<ReturnType<Connection['execute']>['stream']> | undefined;
  let completed = false;
  const abort = () => {
    rejectAbort(
      new CliError(
        timer.signal.reason === 'interrupt' ? 'INTERRUPTED' : 'TIMEOUT',
        'MySQL 操作已取消',
        timer.signal.reason === 'interrupt' ? 130 : 1,
      ),
    );
    stream?.destroy(
      new CliError(
        timer.signal.reason === 'interrupt' ? 'INTERRUPTED' : 'TIMEOUT',
        'MySQL 操作已取消',
        timer.signal.reason === 'interrupt' ? 130 : 1,
      ),
    );
    destroyConnection(connection);
  };
  try {
    checkAbort(timer.signal);
    connection = mysql.createConnection(config);
    // The driver also emits errors while connecting. The promise query handles failure;
    // retain a listener so a failed handshake cannot become an unhandled emitter error.
    connection.on('error', () => {});
    timer.signal.addEventListener('abort', abort, { once: true });
    await Promise.race([
      connection.promise().query('START TRANSACTION READ ONLY'),
      aborted,
    ]);
    checkAbort(timer.signal);
    // Streaming execute retains bound parameters without buffering the full result.
    stream = connection
      .execute({ sql: query.sql, rowsAsArray: true }, query.params)
      .stream({ highWaterMark: 1 });
    let columns: string[] = [];
    let invalidColumns = false;
    stream.on('fields', (metadata: FieldPacket[]) => {
      columns = metadata.map((f) => f.name);
      invalidColumns = new Set(columns).size !== columns.length;
    });
    const rows: Record<string, unknown>[] = [];
    let bytes = 0;
    for await (const row of stream) {
      checkAbort(timer.signal);
      if (
        invalidColumns ||
        !columns.length ||
        !Array.isArray(row) ||
        row.length !== columns.length
      )
        throw new CliError('INVALID_RESPONSE', 'MySQL 结果列无效或重复');
      if (
        row.some(
          (v) =>
            Buffer.isBuffer(v) ||
            (typeof v === 'number' && !Number.isFinite(v)),
        )
      )
        throw new CliError('INVALID_RESPONSE', 'MySQL 结果含不支持的值');
      const record: Record<string, unknown> = Object.create(null);
      row.forEach((v, i) => {
        record[columns[i]] = v;
      });
      rows.push(record);
      bytes += Buffer.byteLength(JSON.stringify(record));
      if (rows.length > maxRows || bytes > RESULT_BYTES)
        throw new CliError('LIMIT_EXCEEDED', 'MySQL 结果超出上限');
    }
    if (invalidColumns)
      throw new CliError('INVALID_RESPONSE', 'MySQL 结果列重复');
    const result = { columns, rows, rowCount: rows.length };
    if (Buffer.byteLength(JSON.stringify(result)) > RESULT_BYTES)
      throw new CliError('LIMIT_EXCEEDED', 'MySQL 结果超出上限');
    checkAbort(timer.signal);
    await Promise.race([connection.promise().query('ROLLBACK'), aborted]);
    await Promise.race([connection.promise().end(), aborted]);
    checkAbort(timer.signal);
    completed = true;
    return result;
  } catch (e) {
    checkAbort(timer.signal);
    if (e instanceof CliError) throw e;
    throw new CliError('CONNECT_FAILED', 'MySQL 连接或查询失败');
  } finally {
    timer.close();
    timer.signal.removeEventListener('abort', abort);
    if (!completed) {
      stream?.destroy();
      destroyConnection(connection);
    }
  }
}
