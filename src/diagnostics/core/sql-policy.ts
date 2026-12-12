import sqlParser from 'node-sql-parser';
import { CliError } from '../shared/errors';
import { positiveInteger } from '../shared/limits';
export type SqlValue = null | boolean | number | string;
// AST values are untrusted. Every node is checked before serialization.
type Node = Record<string, any>;
const parser = new sqlParser.Parser();
function reject(): never {
  throw new CliError('READ_ONLY_VIOLATION', '仅支持受限的单条只读 SELECT', 2);
}
function keys(n: Node, allowed: string[]) {
  if (
    !n ||
    typeof n !== 'object' ||
    Array.isArray(n) ||
    Object.keys(n).some((k) => !allowed.includes(k))
  )
    reject();
}
function identifier(x: unknown, nullable = true) {
  if (
    !(nullable && x == null) &&
    (typeof x !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(x))
  )
    reject();
}
export function validateSql(
  sql: string,
  params: unknown[],
  maxRows: number,
): { sql: string; params: SqlValue[] } {
  positiveInteger(maxRows, 100, 1000);
  if (
    typeof sql !== 'string' ||
    !sql.trim() ||
    Buffer.byteLength(sql) > 65536 ||
    /;|--|#|\/\*|\*\//.test(sql)
  )
    reject();
  if (
    !Array.isArray(params) ||
    params.some(
      (v) =>
        v !== null &&
        typeof v !== 'string' &&
        typeof v !== 'boolean' &&
        !(typeof v === 'number' && Number.isFinite(v)),
    )
  )
    reject();
  let ast: Node;
  try {
    ast = parser.astify(sql, { database: 'MySQL' }) as Node;
  } catch {
    reject();
  }
  keys(ast, [
    'with',
    'type',
    'options',
    'distinct',
    'columns',
    'into',
    'from',
    'where',
    'groupby',
    'having',
    'orderby',
    'limit',
    'locking_read',
    'window',
    'collate',
  ]);
  if (
    ast.type !== 'select' ||
    ast.with ||
    ast.options ||
    ast.distinct ||
    ast.locking_read ||
    ast.window ||
    ast.collate
  )
    reject();
  keys(ast.into, ['position']);
  if (ast.into.position != null) reject();
  let placeholders = 0;
  function expression(n: Node): void {
    if (!n || typeof n !== 'object' || Array.isArray(n)) reject();
    switch (n.type) {
      case 'column_ref':
        keys(n, ['type', 'table', 'column', 'collate']);
        identifier(n.table);
        identifier(n.column, false);
        if (n.collate) reject();
        break;
      case 'origin':
        keys(n, ['type', 'value']);
        if (n.value !== '?') reject();
        placeholders++;
        break;
      case 'number':
        keys(n, ['type', 'value']);
        if (typeof n.value !== 'number' || !Number.isFinite(n.value)) reject();
        break;
      case 'single_quote_string':
        keys(n, ['type', 'value']);
        if (typeof n.value !== 'string') reject();
        break;
      case 'null':
        keys(n, ['type', 'value']);
        if (n.value !== null) reject();
        break;
      case 'bool':
        keys(n, ['type', 'value']);
        if (typeof n.value !== 'boolean') reject();
        break;
      case 'binary_expr':
        keys(n, ['type', 'operator', 'left', 'right', 'parentheses']);
        if (
          ![
            '=',
            '!=',
            '<>',
            '>',
            '>=',
            '<',
            '<=',
            'AND',
            'OR',
            'LIKE',
            'NOT LIKE',
            'IS',
            'IS NOT',
            'IN',
            'NOT IN',
            '+',
            '-',
            '*',
            '/',
            '%',
          ].includes(n.operator)
        )
          reject();
        expression(n.left);
        expression(n.right);
        break;
      case 'expr_list':
        keys(n, ['type', 'value', 'parentheses']);
        if (!Array.isArray(n.value) || !n.value.length) reject();
        n.value.forEach(expression);
        break;
      case 'aggr_func':
        keys(n, ['type', 'name', 'args', 'over']);
        if (!['COUNT', 'SUM', 'MIN', 'MAX', 'AVG'].includes(n.name) || n.over)
          reject();
        keys(n.args, ['distinct', 'expr', 'orderby', 'separator']);
        if (n.args.distinct || n.args.orderby || n.args.separator) reject();
        if (n.name === 'COUNT' && n.args.expr?.type === 'star') {
          keys(n.args.expr, ['type', 'value']);
          if (n.args.expr.value !== '*') reject();
        } else expression(n.args.expr);
        break;
      default:
        reject();
    }
  }
  if (!Array.isArray(ast.columns) || !ast.columns.length) reject();
  ast.columns.forEach((c: Node) => {
    keys(c, ['expr', 'as']);
    identifier(c.as);
    expression(c.expr);
  });
  if (ast.from !== null) {
    if (!Array.isArray(ast.from) || !ast.from.length) reject();
    ast.from.forEach((t: Node) => {
      keys(t, ['db', 'table', 'as', 'join', 'on']);
      identifier(t.db);
      identifier(t.table, false);
      identifier(t.as);
      if (
        t.join &&
        !['INNER JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'JOIN'].includes(t.join)
      )
        reject();
      if (t.on) expression(t.on);
    });
  }
  if (ast.where) expression(ast.where);
  if (ast.having) expression(ast.having);
  if (ast.groupby) {
    keys(ast.groupby, ['columns', 'modifiers']);
    if (
      !Array.isArray(ast.groupby.columns) ||
      ast.groupby.modifiers?.some((v: unknown) => v !== null)
    )
      reject();
    ast.groupby.columns.forEach(expression);
  }
  if (ast.orderby) {
    if (!Array.isArray(ast.orderby)) reject();
    ast.orderby.forEach((o: Node) => {
      keys(o, ['expr', 'type']);
      if (o.type !== null && o.type !== 'ASC' && o.type !== 'DESC') reject();
      expression(o.expr);
    });
  }
  if (ast.limit) {
    keys(ast.limit, ['seperator', 'value']);
    if (
      !Array.isArray(ast.limit.value) ||
      ![1, 2].includes(ast.limit.value.length) ||
      !['', ',', 'offset'].includes(ast.limit.seperator)
    )
      reject();
    for (const n of ast.limit.value)
      if (n.type !== 'number' || !Number.isSafeInteger(n.value) || n.value < 0)
        reject();
    // The count is first with OFFSET syntax, last with comma syntax.
    const count =
      ast.limit.value[
        ast.limit.seperator === 'offset' ? 0 : ast.limit.value.length - 1
      ];
    count.value = Math.min(count.value, maxRows + 1);
  } else
    ast.limit = {
      seperator: '',
      value: [{ type: 'number', value: maxRows + 1 }],
    };
  if (placeholders !== params.length)
    throw new CliError('INVALID_ARGUMENT', 'SQL 占位符数量与参数不符', 2);
  try {
    return {
      sql: parser.sqlify(ast as any, { database: 'MySQL' }),
      params: params as SqlValue[],
    };
  } catch {
    reject();
  }
}
