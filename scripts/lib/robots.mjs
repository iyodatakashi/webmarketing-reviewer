/**
 * robots.txt から、AI のクローラーがサイトの入口（/）を取得できるかを判定する。
 * 検索のためのクローラー（締め出すとその AI の回答の出典に出られない）と、学習のためのクローラー（締め出すのはサイトの方針）を分ける。
 * 根拠は docs/method.md の 7 節（各社のクローラーの文書）。
 */

export const AI_CRAWLERS = /** @type {const} */ ([
  { token: 'Googlebot', owner: 'Google', purpose: 'search', note: '検索と AI による概要・AI モード' },
  { token: 'OAI-SearchBot', owner: 'OpenAI', purpose: 'search', note: 'ChatGPT の検索' },
  { token: 'ChatGPT-User', owner: 'OpenAI', purpose: 'user', note: 'ChatGPT の利用者の求めに応じた取得' },
  { token: 'PerplexityBot', owner: 'Perplexity', purpose: 'search', note: 'Perplexity の検索結果' },
  { token: 'Claude-SearchBot', owner: 'Anthropic', purpose: 'search', note: 'Claude の検索' },
  { token: 'Claude-User', owner: 'Anthropic', purpose: 'user', note: 'Claude の利用者の求めに応じた取得' },
  { token: 'GPTBot', owner: 'OpenAI', purpose: 'training', note: 'モデルの学習' },
  { token: 'ClaudeBot', owner: 'Anthropic', purpose: 'training', note: 'モデルの学習' },
  { token: 'Google-Extended', owner: 'Google', purpose: 'training', note: 'Gemini の学習と根拠づけ（Google 検索には影響しない）' },
]);

/**
 * @param {string} text
 * @returns {{ agents: string[], rules: { allow: boolean, path: string }[] }[]}
 */
export function parseRobots(text) {
  /** @type {{ agents: string[], rules: { allow: boolean, path: string }[] }[]} */
  const groups = [];
  /** @type {{ agents: string[], rules: { allow: boolean, path: string }[] } | null} */
  let current = null;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    const match = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!match) continue;
    const key = match[1].toLowerCase();
    const value = match[2].trim();
    if (key === 'user-agent') {
      if (!lastWasAgent || current === null) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (current !== null && (key === 'allow' || key === 'disallow')) {
      // 空の Disallow は「すべて許す」
      if (value.length > 0) current.rules.push({ allow: key === 'allow', path: value });
    }
  }
  return groups;
}

/**
 * RFC 9309 の決まり: 名前が一致する群があればそれを、無ければ * の群を使い、パスに一致する最も長い規則で決める（同じ長さなら許可）。
 * @param {ReturnType<typeof parseRobots>} groups
 * @param {string} token
 * @param {string} path
 * @returns {boolean}
 */
export function isAllowed(groups, token, path) {
  const name = token.toLowerCase();
  const named = groups.filter((g) => g.agents.includes(name));
  const applied = named.length > 0 ? named : groups.filter((g) => g.agents.includes('*'));
  const rules = applied.flatMap((g) => g.rules).filter((r) => matches(r.path, path));
  if (rules.length === 0) return true;
  const longest = Math.max(...rules.map((r) => r.path.length));
  return rules.filter((r) => r.path.length === longest).some((r) => r.allow);
}

/**
 * @param {string} pattern
 * @param {string} path
 */
function matches(pattern, path) {
  const anchored = pattern.endsWith('$');
  const body = (anchored ? pattern.slice(0, -1) : pattern).split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^${body.join('.*')}${anchored ? '$' : ''}`).test(path);
}

/**
 * RFC 9309: robots.txt が無い（4xx）ときはすべて許され、サーバーの誤り（5xx）のときはすべて締め出されているとみなす。
 * @param {{ status: number, text: string }} fetched
 */
export function assessAiCrawlers(fetched) {
  if (fetched.status >= 500) return AI_CRAWLERS.map((crawler) => ({ ...crawler, allowed: false }));
  const groups = fetched.status >= 200 && fetched.status < 300 ? parseRobots(fetched.text) : [];
  return AI_CRAWLERS.map((crawler) => ({ ...crawler, allowed: isAllowed(groups, crawler.token, '/') }));
}
