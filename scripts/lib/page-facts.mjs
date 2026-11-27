/**
 * 抽出した事実を、1 ページ分の記録（JSON）と、歩く主体が読む要約（Markdown）に整える。
 * 本文・リンク・フォームはデスクトップ幅の抽出を正とし、モバイル幅からはファーストビューと
 * 横方向のはみ出しだけを残す。判定はしない。
 */

/**
 * @param {string} href
 * @returns {string}
 */
function hostOf(href) {
  return new URL(href).hostname.replace(/^www\./, '');
}

/**
 * ファーストビューに見えているもの。行動の喚起の候補は、ボタンの見た目を持つもの・本文の帯にあるリンク・
 * ボタン要素とし、同じページの中の移動（# だけが違うリンク）は除く。
 * @param {any} facts
 */
function firstViewOf(facts) {
  const page = String(facts.url).split('#')[0];
  return {
    headings: facts.headings
      .filter((/** @type {any} */ h) => h.firstView)
      .map((/** @type {any} */ h) => `h${h.level}: ${h.text}`),
    text: facts.outline.filter((/** @type {any} */ block) => block.firstView).map((/** @type {any} */ block) => block.text),
    actions: [
      ...facts.links
        .filter((/** @type {any} */ link) => link.firstView && (link.buttonLike || link.region === 'main'))
        .filter((/** @type {any} */ link) => link.href.split('#')[0] !== page)
        .map((/** @type {any} */ link) => ({ text: link.text, href: link.href, buttonLike: link.buttonLike })),
      ...facts.buttons
        .filter((/** @type {any} */ button) => button.firstView)
        .map((/** @type {any} */ button) => ({ text: button.text, href: null, buttonLike: true })),
    ],
  };
}

/**
 * @typedef {{ facts: any, screenshots: string[], loadTimedOut: boolean }} Captured
 */

/**
 * @param {object} input
 * @param {string} input.id
 * @param {string} input.requestedUrl
 * @param {string} input.capturedAt
 * @param {Captured} input.desktop
 * @param {Captured | { kind: 'unreachable', reason: string }} input.mobile
 */
export function buildPageRecord({ id, requestedUrl, capturedAt, desktop, mobile }) {
  const facts = desktop.facts;
  const siteHost = hostOf(facts.url);
  return {
    id,
    requestedUrl,
    finalUrl: facts.url,
    capturedAt,
    status: facts.status,
    loadTimedOut: desktop.loadTimedOut,
    title: facts.title,
    lang: facts.lang,
    description: facts.description,
    headings: facts.headings,
    outline: facts.outline,
    links: facts.links.map((/** @type {any} */ link) => ({
      ...link,
      internal: /^https?:/.test(link.href) && hostOf(link.href) === siteHost,
    })),
    buttons: facts.buttons,
    forms: facts.forms,
    iframes: facts.iframes,
    desktop: { layout: facts.layout, firstView: firstViewOf(facts), screenshots: desktop.screenshots },
    mobile:
      'facts' in mobile
        ? {
            layout: mobile.facts.layout,
            horizontalOverflow: mobile.facts.layout.documentWidth > mobile.facts.layout.viewportWidth,
            firstView: firstViewOf(mobile.facts),
            screenshots: mobile.screenshots,
          }
        : null,
    mobileFailure: 'facts' in mobile ? null : mobile.reason,
  };
}

const REGION_LABEL = /** @type {Record<string, string>} */ ({
  header: 'ヘッダー',
  nav: 'ナビゲーション',
  main: '本文',
  aside: '補足',
  footer: 'フッター',
});

/**
 * @param {string} href
 * @param {string} base
 * @returns {string}
 */
function shortHref(href, base) {
  try {
    const url = new URL(href);
    return url.origin === new URL(base).origin ? `${url.pathname}${url.search}${url.hash}` : href;
  } catch {
    return href;
  }
}

/**
 * 歩く主体が最初に読む 1 ページの要約。記録（JSON）と同じ事実を、読む量を抑えた形で並べる。
 * @param {ReturnType<typeof buildPageRecord>} record
 * @returns {string}
 */
export function renderPageDigest(record) {
  /** @type {string[]} */
  const lines = [];
  const push = (/** @type {string} */ line = '') => lines.push(line);
  const href = (/** @type {string} */ value) => shortHref(value, record.finalUrl);

  push(`# ${record.id}: ${record.title || '（タイトルなし）'}`);
  push();
  push(`- URL: ${record.finalUrl}${record.finalUrl !== record.requestedUrl ? `（要求した URL: ${record.requestedUrl}）` : ''}`);
  push(`- 応答: ${record.status ?? '不明'}${record.loadTimedOut ? '（読み込みの完了を待ちきれずに取得）' : ''}`);
  push(`- 説明文（検索結果や共有で表示されうる）: ${record.description ?? '（なし）'}`);
  if (record.mobile) {
    push(`- モバイル幅の横方向のはみ出し: ${record.mobile.horizontalOverflow ? 'あり' : 'なし'}`);
  } else {
    push(`- モバイル幅では取得できなかった: ${record.mobileFailure}`);
  }
  push();

  push('## ファーストビュー');
  push();
  for (const [label, view] of /** @type {const} */ ([
    ['デスクトップ（1440×900）', record.desktop],
    ['モバイル（390×844）', record.mobile],
  ])) {
    if (!view) continue;
    push(`### ${label}`);
    push();
    push(`- 画面（上から順）: ${view.screenshots.join(', ')}`);
    push(`- 見出し: ${view.firstView.headings.join(' / ') || '（なし）'}`);
    push(`- 文字: ${view.firstView.text.join(' / ') || '（なし）'}`);
    const actions = view.firstView.actions
      .map((a) => `「${a.text}」${a.href ? ` → ${href(a.href)}` : ''}${a.buttonLike ? '［ボタン］' : ''}`)
      .join(' / ');
    push(`- 行動の喚起の候補: ${actions || '（なし）'}`);
    push();
  }
  push('画像の中に描かれた文字は、上の「文字」に現れない。見た目に依る判断は画面を見て行う。');
  push();

  push('## 見出し');
  push();
  for (const heading of record.headings.filter((/** @type {any} */ h) => h.visible)) {
    push(`${'  '.repeat(Math.max(0, heading.level - 1))}- h${heading.level}: ${heading.text}`);
  }
  push();

  push('## 本文（文書順。ヘッダーとナビゲーションの文字はリンクの節に回す）');
  push();
  for (const block of record.outline.filter((/** @type {any} */ b) => b.region !== 'header' && b.region !== 'nav')) {
    const prefix = block.kind === 'text' ? '' : `[${block.kind}] `;
    const region = block.region === 'main' ? '' : `（${REGION_LABEL[block.region]}）`;
    push(`${prefix}${block.text}${region}`);
  }
  push();

  push('## フォーム');
  push();
  if (record.forms.length === 0) push('（なし）');
  record.forms.forEach((/** @type {any} */ form, /** @type {number} */ index) => {
    const fields = form.fields.map((/** @type {any} */ f) => `${f.label || f.type}${f.required ? '*' : ''}`).join(', ');
    push(
      `- フォーム ${index + 1}${form.visible ? '' : '［非表示］'}: 送信「${form.submitText || '不明'}」→ ${href(form.action)}。${form.fields.length} 項目（* は必須）: ${fields || 'なし'}`,
    );
  });
  const frames = record.iframes.filter((/** @type {any} */ f) => f.visible && f.src);
  if (frames.length > 0) {
    push(`- 埋め込み: ${frames.map((/** @type {any} */ f) => `${f.title || '無題'}（${f.src.slice(0, 120)}）`).join(' / ')}`);
  }
  push();

  push('## リンク（置き場所ごと。★ はファーストビュー、［ボタン］はボタンの見た目、（外部）は別サイト）');
  push();
  for (const region of ['header', 'nav', 'main', 'aside', 'footer']) {
    const links = record.links.filter((/** @type {any} */ l) => l.region === region && l.visible && l.text);
    if (links.length === 0) continue;
    push(`### ${REGION_LABEL[region]}（${links.length} 件）`);
    push();
    for (const link of links) {
      push(`- ${link.firstView ? '★' : ''}${link.text} → ${href(link.href)}${link.buttonLike ? '［ボタン］' : ''}${link.internal ? '' : '（外部）'}`);
    }
    push();
  }
  const hidden = record.links.filter((/** @type {any} */ l) => !l.visible && l.text);
  if (hidden.length > 0) {
    push(`### 表示されていないリンク（開閉式のメニューの中など。${hidden.length} 件）`);
    push();
    for (const link of hidden) push(`- ${link.text} → ${href(link.href)}${link.internal ? '' : '（外部）'}`);
    push();
  }
  return `${lines.join('\n')}\n`;
}
