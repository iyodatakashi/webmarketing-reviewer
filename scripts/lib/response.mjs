/**
 * エージェントの返却テキストから、返却形式の json ブロックを取り出す。
 */
const JSON_BLOCK = /```json\s*\n([\s\S]*?)\n```/g;

/**
 * 最後の json ブロックを返す。返却の前に説明文や途中の例があってもよいように、最後のものを正とする。
 * @param {string} text
 * @returns {{ kind: 'ok', value: unknown } | { kind: 'invalid', errors: string[] }}
 */
export function extractJsonBlock(text) {
  const blocks = [...text.matchAll(JSON_BLOCK)].map((match) => match[1]);
  const last = blocks.at(-1);
  if (last === undefined) return { kind: 'invalid', errors: ['json ブロックが無い'] };
  try {
    return { kind: 'ok', value: JSON.parse(last) };
  } catch (error) {
    return { kind: 'invalid', errors: [`json ブロックを解釈できない: ${error instanceof Error ? error.message : String(error)}`] };
  }
}
