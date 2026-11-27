/**
 * 手法の版。歩行と統合の判断の基準（エージェント・スキル・ナレッジ）、記録の形、計算と抽出の処理の中身から決まる。
 * 版が違う診断どうしは、同じ方法で測ったものとして比べない。
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const METHOD_DIRS = ['agents', 'assets', 'knowledge', 'schema', 'scripts', 'skills'];

/**
 * @param {string} productRoot
 * @returns {string}
 */
export function methodVersion(productRoot) {
  const hash = createHash('sha256');
  for (const dir of METHOD_DIRS) {
    const files = readdirSync(join(productRoot, dir), { recursive: true })
      .map(String)
      .filter((file) => statSync(join(productRoot, dir, file)).isFile())
      .sort();
    for (const file of files) {
      hash.update(`${dir}/${file}\0`);
      hash.update(readFileSync(join(productRoot, dir, file)));
    }
  }
  return hash.digest('hex').slice(0, 12);
}
