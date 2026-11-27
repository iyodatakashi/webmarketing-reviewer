/**
 * findings.schema.json を解釈するための JSON Schema サブセット検証。
 * 対応キーワード: type / const / enum / required / properties / additionalProperties /
 * items / minItems / maxItems / minLength / minimum / pattern / oneOf / $ref。
 * 依存パッケージを持たない方針のため、必要な範囲のみを実装する。
 */

/**
 * @param {unknown} value
 * @param {string} type
 * @returns {boolean}
 */
function matchesType(value, type) {
  switch (type) {
    case 'object':
      return typeof value === 'object' && value !== null && !Array.isArray(value);
    case 'array':
      return Array.isArray(value);
    case 'string':
      return typeof value === 'string';
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'number':
      return typeof value === 'number';
    case 'boolean':
      return typeof value === 'boolean';
    case 'null':
      return value === null;
    default:
      return false;
  }
}

/**
 * @param {any} schema
 * @param {any} root
 * @returns {any}
 */
function deref(schema, root) {
  if (schema && typeof schema.$ref === 'string') {
    const path = schema.$ref.replace(/^#\//, '').split('/');
    return path.reduce((/** @type {any} */ node, /** @type {string} */ key) => node?.[key], root);
  }
  return schema;
}

/**
 * @param {unknown} value
 * @param {any} schema
 * @param {any} root
 * @param {string} path
 * @returns {string[]}
 */
export function validateAgainstSchema(value, schema, root = schema, path = '') {
  const resolved = deref(schema, root);
  if (!resolved) return [`${path || '(root)'}: 参照できないスキーマ`];
  /** @type {string[]} */
  const errors = [];
  const at = path || '(root)';

  if ('const' in resolved && value !== resolved.const) {
    errors.push(`${at}: ${JSON.stringify(resolved.const)} である必要がある`);
    return errors;
  }
  if (Array.isArray(resolved.enum) && !resolved.enum.includes(value)) {
    errors.push(`${at}: ${resolved.enum.join(' | ')} のいずれかである必要がある`);
    return errors;
  }
  if (resolved.type !== undefined) {
    const types = Array.isArray(resolved.type) ? resolved.type : [resolved.type];
    if (!types.some((/** @type {string} */ type) => matchesType(value, type))) {
      errors.push(`${at}: 型が ${types.join(' | ')} でない`);
      return errors;
    }
  }
  if (Array.isArray(resolved.oneOf)) {
    const branches = /** @type {string[][]} */ (
      resolved.oneOf.map((/** @type {any} */ branch) => validateAgainstSchema(value, branch, root, path))
    );
    const matched = branches.filter((branchErrors) => branchErrors.length === 0);
    if (matched.length === 1) return errors;
    if (matched.length > 1) {
      errors.push(`${at}: 複数の形に同時に適合する`);
      return errors;
    }
    // 判別共用体では、最も近い枝の違反を報告するほうが原因を特定できる
    const closest = branches.reduce((a, b) => (b.length < a.length ? b : a));
    errors.push(...closest);
    return errors;
  }
  if (typeof value === 'string') {
    if (resolved.minLength !== undefined && value.length < resolved.minLength) {
      errors.push(`${at}: 空にできない`);
    }
    if (resolved.pattern !== undefined && !new RegExp(resolved.pattern).test(value)) {
      errors.push(`${at}: 形式 ${resolved.pattern} に適合しない`);
    }
  }
  if (typeof value === 'number' && resolved.minimum !== undefined && value < resolved.minimum) {
    errors.push(`${at}: ${resolved.minimum} 以上である必要がある`);
  }
  if (Array.isArray(value)) {
    if (resolved.minItems !== undefined && value.length < resolved.minItems) {
      errors.push(`${at}: 要素が ${resolved.minItems} 件以上必要`);
    }
    if (resolved.maxItems !== undefined && value.length > resolved.maxItems) {
      errors.push(`${at}: 要素は ${resolved.maxItems} 件まで`);
    }
    if (resolved.items) {
      value.forEach((element, index) => {
        errors.push(...validateAgainstSchema(element, resolved.items, root, `${at}[${index}]`));
      });
    }
  }
  if (matchesType(value, 'object')) {
    const record = /** @type {Record<string, unknown>} */ (value);
    for (const key of resolved.required ?? []) {
      if (!(key in record)) errors.push(`${at}.${key}: 必須項目が欠けている`);
    }
    const properties = resolved.properties ?? {};
    for (const [key, entry] of Object.entries(record)) {
      if (properties[key]) {
        errors.push(...validateAgainstSchema(entry, properties[key], root, `${at}.${key}`));
      } else if (resolved.additionalProperties === false) {
        errors.push(`${at}.${key}: 定義されていない項目`);
      }
    }
  }
  return errors;
}
