/**
 * 歩き始める前に、診断を使う人に示す設定の案。前提と擬似訪問者の記録を並べ直すだけで、判断を加えない。
 */

const SOURCE = /** @type {Record<string, string>} */ ({ site: 'サイトの記述', brief: 'ご指定', inferred: '推定' });
const KIND = /** @type {Record<string, string>} */ ({ primary: '主たる成果', secondary: '次の成果', micro: '小さな行動' });
const INTENT = /** @type {Record<string, string>} */ ({
  'same-day': '当日型（その日のうちに行動まで行く）',
  deliberating: '検討型（その日は材料を集め、後日戻って行動する）',
});
const AWARENESS = /** @type {Record<string, string>} */ ({
  'problem-aware': '課題に気づいているが、解決の手段は知らない',
  'solution-aware': '解決の手段の種類は知っているが、このサイトの提供物はよく知らない',
  'product-aware': 'このサイトの提供物を知っていて、他と比べている',
  'most-aware': 'このサイトの提供物に決めかけていて、条件と手続きを確かめに来た',
});
const DEVICE = /** @type {Record<string, string>} */ ({ desktop: 'パソコン', mobile: 'スマートフォン' });
const CHANNEL = /** @type {Record<string, string>} */ ({ search: '検索結果から', ai: 'AI に聞いてから（回答の出典から入る）' });
const QUESTIONS_LABEL = /** @type {Record<string, string>} */ ({
  'same-day': '行動の前に確かめたいこと',
  deliberating: '候補に残すかを決めるために知りたいこと',
});

/**
 * @param {{ profile: any, visitors: readonly any[], planned: { search: boolean, ai: boolean }, baseline: any }} input
 *   baseline は run.json の baseline（前回を引き継いでいなければ null）
 * @returns {string}
 */
export function renderProposal({ profile, visitors, planned, baseline }) {
  /** @type {string[]} */
  const lines = [];
  const push = (/** @type {string} */ line = '') => lines.push(line);
  const goal = (/** @type {string} */ id) => profile.conversionGoals.find((/** @type {any} */ g) => g.id === id);
  const audience = (/** @type {string} */ id) => profile.audiences.find((/** @type {any} */ a) => a.id === id);

  push('## 診断の設定（案）');
  push();
  push('歩き始める前に、この設定で合っているかを確かめてください。〔 〕は出所です（サイトの記述／推定／ご指定）。');
  push();
  if (baseline !== null) {
    push(`この設定は、前回の診断（${baseline.runDir}）から引き継いだものです。前回と比べるため、同じ前提の同じ擬似訪問者が歩き、検索の段は前回と同じ検索語を取り直します。入口は、今回の検索結果（検索の段を行わないなら今回のサイト）から選び直します。設定を変えると前回とは比べられなくなるため、変える場合は引き継がずに新しく診断してください。`);
    push();
  }
  push('### サイトの前提');
  push();
  push(`- このサイト: ${profile.siteSummary}`);
  push(`- 名前の表記（AI の回答・検索語に名前が出たかの判定に使う）: ${profile.brandNames.map((/** @type {string} */ n) => `「${n}」`).join(' ')}`);
  for (const offering of profile.offerings) push(`- 提供物: ${offering.name} — ${offering.description}`);
  for (const a of profile.audiences) {
    push(`- ${a.priority === 'primary' ? '主たる利用者' : '副の利用者'}: ${a.segment} — ${a.situation}〔${SOURCE[a.source]}〕`);
  }
  for (const g of profile.conversionGoals) push(`- ${KIND[g.kind]}: ${g.label}〔${SOURCE[g.source]}〕`);
  for (const alternative of profile.alternatives) push(`- 比べられる相手: ${alternative.description}〔${SOURCE[alternative.source]}〕`);
  push();

  push('### 擬似訪問者（案）');
  push();
  for (const v of visitors) {
    push(`#### ${v.id}. ${v.label}`);
    push();
    push(`- ${INTENT[v.intent]}。${AWARENESS[v.awareness]}。${DEVICE[v.device]}で見る`);
    push(`- どんな人: ${v.persona}`);
    push(`- 困っていること: ${v.forces.push}`);
    push(`- 期待していること: ${v.forces.pull}`);
    push(`- 不安: ${v.forces.anxiety}`);
    push(`- 手放したくないもの: ${v.forces.habit}`);
    push(`- その日のゴール: ${v.successCondition}（目指す成果: ${goal(v.goalId)?.label}・利用者: ${audience(v.audienceId)?.segment}）`);
    push(`- 検索しそうな言葉: ${v.searchQueries.map((/** @type {string} */ q) => `「${q}」`).join(' ')}`);
    for (const p of v.aiPrompts) push(`- AI に聞きそうなこと（${p.named ? '名前を出す' : '名前を出さない'}）: 「${p.text}」`);
    push(`- 来る経路: ${CHANNEL[v.channel]}`);
    if (v.questions.length > 0) push(`- ${QUESTIONS_LABEL[v.intent]}: ${v.questions.join(' / ')}`);
    push();
  }

  if (profile.unknowns.length > 0) {
    push('### サイトからは判断できなかったこと');
    push();
    for (const unknown of profile.unknowns) push(`- ${unknown}`);
    push();
  }

  push('### 確かめてほしいこと');
  push();
  push('- 主たる利用者と、主たる成果は合っていますか（依頼先が本当に狙っている顧客・数えている成果と違えば教えてください）');
  push('- 擬似訪問者の状況・ゴール・不安に、実際の顧客と比べて違和感はありませんか。足したい・外したい人はいますか');
  push('- 検索しそうな言葉と AI に聞きそうなことは、その人が実際に打つ言葉になっていますか');
  push('- 名前の表記に、抜けている呼び名はありませんか');
  push();
  const paid = [planned.search ? '検索結果の取得' : null, planned.ai ? 'AI の回答の取得' : null].filter(Boolean);
  push(
    paid.length > 0
      ? `このまま進めてよければ「進めて」と、直したい点があればそのまま書いてください。合意の後に、${paid.join('と')}（有料の API）と、擬似訪問者がサイトを歩く段に進みます。`
      : 'このまま進めてよければ「進めて」と、直したい点があればそのまま書いてください。合意の後に、擬似訪問者がサイトを歩く段に進みます（今回は検索の段も AI の段も行いません）。',
  );
  return `${lines.join('\n')}\n`;
}
