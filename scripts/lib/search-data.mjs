/**
 * 検索の API の返り値を、検索の段の主体が読む形に整える。副作用を持たない。
 */

/**
 * @param {string} url
 * @returns {string}
 */
function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/**
 * 結果の行き先が診断対象のサイトか。www の有無と、サイトの下の階層のホスト（lp.example.co.jp など）は同じサイトとみなす。
 * 同じ組織の別のサイト（グループ会社・本社のサイト）は含めない。それは isSameOrganization で別に示す。
 * @param {string} url
 * @param {string} siteHost
 * @returns {boolean}
 */
export function isSiteResult(url, siteHost) {
  const host = hostOf(url);
  const site = siteHost.replace(/^www\./, '');
  if (host === '' || site === '') return false;
  return host === site || host.endsWith(`.${site}`);
}

/**
 * 登録ドメインが同じか（kintone.cybozu.co.jp と office.cybozu.co.jp）。co.jp のような 2 段の区分も 3 段で比べる。
 * @param {string} url
 * @param {string} siteHost
 * @returns {boolean}
 */
export function isSameOrganization(url, siteHost) {
  const host = hostOf(url);
  const site = siteHost.replace(/^www\./, '');
  if (host === '' || site === '') return false;
  const labels = (/** @type {string} */ h) => (/\.(co|ne|or|ac|go|ed|gr|lg)\.jp$/.test(h) ? 3 : 2);
  const registrable = (/** @type {string} */ h) => h.split('.').slice(-labels(h)).join('.');
  return registrable(host) === registrable(site);
}

/**
 * 結果の行き先。Google が行き先を暗号化した転送の URL（google.com/goto?url=...）で返すことがあり、その場合は本当の行き先が
 * 表示の階層（breadcrumb: 「https://example.co.jp › service › price」）にしか無い。階層の区切りを URL の区切りに戻して行き先を推定し、
 * 推定であることを approximate で示す。転送の URL を Google に問い合わせて解決することはしない（Google を自動で取得しない）。
 * @param {any} item
 * @returns {{ url: string, domain: string, approximate: boolean }}
 */
export function resolveListingUrl(item) {
  const raw = String(item.url ?? '');
  const wrapped = /^https?:\/\/(www\.)?google\.[a-z.]+\/goto\?/.test(raw);
  if (!wrapped) return { url: raw, domain: item.domain ?? hostOf(raw), approximate: false };
  const [origin = '', ...segments] = String(item.breadcrumb ?? '').split('›').map((part) => part.trim());
  if (!/^https?:\/\//.test(origin)) return { url: raw, domain: item.domain ?? hostOf(raw), approximate: true };
  const path = [];
  for (const segment of segments) {
    // 省略（…）や、URL の区切りでなく見出しで表された階層からは、それ以上たどれない
    if (!/^[A-Za-z0-9._~%-]+$/.test(segment) || /^\.+$/.test(segment)) break;
    path.push(segment);
  }
  const url = `${origin.replace(/\/$/, '')}/${path.join('/')}`;
  return { url, domain: hostOf(url), approximate: true };
}

const AI_OVERVIEW_EXCERPT = 800;
const AI_ANSWER_LIMIT = 6000;

/**
 * 出典の 1 件を、診断対象のサイトか・同じ組織かの印つきにする。
 * @param {any} ref
 * @param {string} siteHost
 */
function normalizeReference(ref, siteHost) {
  return {
    url: ref.url,
    domain: ref.domain ?? hostOf(ref.url),
    title: ref.title ?? '',
    isSite: isSiteResult(ref.url, siteHost),
    sameOrganization: !isSiteResult(ref.url, siteHost) && isSameOrganization(ref.url, siteHost),
  };
}

/**
 * AI の回答（LLM Scraper の 1 件）を、本文と出典に絞る。出典は回答全体と、本文の各段落の両方に付きうる。
 * @param {any} result
 * @param {string} siteHost
 * @param {string} platform
 */
export function normalizeAiAnswer(result, siteHost, platform) {
  const items = Array.isArray(result?.items) ? result.items : [];
  /** @type {Map<string, ReturnType<typeof normalizeReference>>} */
  const sources = new Map();
  for (const ref of [...(result?.sources ?? []), ...items.flatMap((/** @type {any} */ item) => item.sources ?? [])]) {
    if (typeof ref?.url === 'string' && !sources.has(ref.url)) sources.set(ref.url, normalizeReference(ref, siteHost));
  }
  const text = String(result?.markdown ?? items.map((/** @type {any} */ item) => item.markdown ?? '').join('\n')).trim();
  return {
    platform,
    prompt: result?.keyword ?? '',
    model: result?.model ?? null,
    checkedAt: result?.datetime ?? null,
    text: text.length > AI_ANSWER_LIMIT ? `${text.slice(0, AI_ANSWER_LIMIT)}…` : text,
    sources: [...sources.values()],
  };
}

/**
 * @param {ReturnType<typeof normalizeAiAnswer>} answer
 * @returns {string}
 */
export function renderAiAnswerDigest(answer) {
  const lines = [`# AI の回答: ${answer.platform}（${answer.model ?? 'モデル不明'}・${answer.checkedAt ?? '時点不明'}）`, ''];
  lines.push(`問い: ${answer.prompt}`, '');
  lines.push('★ は診断対象のサイト、☆ は同じ組織の別のサイト。', '');
  lines.push(`出典 ${answer.sources.length} 件:`);
  for (const ref of answer.sources) lines.push(`- ${ref.isSite ? '★' : ref.sameOrganization ? '☆' : ''}${ref.domain} ${ref.title} ${ref.url}`);
  lines.push('', '## 回答の本文', '', answer.text, '');
  return `${lines.join('\n')}\n`;
}

/**
 * AI による概要の要素から、本文の抜粋と出典を取り出す。出典は要素の直下と、その中の各段落の両方に付きうる。
 * @param {any} item
 * @param {string} siteHost
 */
function normalizeAiOverview(item, siteHost) {
  const parts = Array.isArray(item.items) ? item.items : [];
  const text = String(item.markdown ?? item.text ?? parts.map((/** @type {any} */ p) => p.markdown ?? p.text ?? '').join('\n')).trim();
  /** @type {Map<string, any>} */
  const references = new Map();
  for (const ref of [...(item.references ?? []), ...parts.flatMap((/** @type {any} */ p) => p.references ?? [])]) {
    if (typeof ref?.url !== 'string' || references.has(ref.url)) continue;
    references.set(ref.url, normalizeReference(ref, siteHost));
  }
  const list = [...references.values()];
  return { text, references: list, siteCited: list.some((r) => r.isSite) };
}

/**
 * Google の検索結果（organic/live/advanced）の 1 件を、読む量を抑えた形にする。
 * @param {any} result
 * @param {string} siteHost
 */
export function normalizeSerp(result, siteHost) {
  const items = Array.isArray(result?.items) ? result.items : [];
  /** @type {any[]} */
  const listings = [];
  /** @type {string[]} */
  const questions = [];
  /** @type {string[]} */
  const related = [];
  /** @type {string[]} */
  const features = [];
  /** @type {{ rank: number | null, label: string | null, listingIndex: number | null }[]} */
  const order = [];
  /** @type {ReturnType<typeof normalizeAiOverview> | null} */
  let aiOverview = null;
  for (const item of items) {
    if (!['organic', 'paid', 'featured_snippet'].includes(item.type)) {
      order.push({ rank: item.rank_absolute ?? null, label: String(item.type), listingIndex: null });
    }
    switch (item.type) {
      case 'organic':
      case 'paid':
      case 'featured_snippet': {
        const { url, domain, approximate } = resolveListingUrl(item);
        listings.push({
          type: item.type,
          rank: item.rank_absolute ?? null,
          domain,
          url,
          approximate,
          title: item.title ?? '',
          description: item.description ?? '',
          isSite: isSiteResult(url, siteHost),
          sameOrganization: !isSiteResult(url, siteHost) && isSameOrganization(url, siteHost),
        });
        order.push({ rank: item.rank_absolute ?? null, label: null, listingIndex: listings.length - 1 });
        break;
      }
      case 'people_also_ask':
        for (const question of item.items ?? []) if (question.title) questions.push(question.title);
        break;
      case 'related_searches':
        for (const query of item.items ?? []) if (typeof query === 'string') related.push(query);
        break;
      case 'ai_overview':
        aiOverview = normalizeAiOverview(item, siteHost);
        if (!features.includes(item.type)) features.push(item.type);
        break;
      default:
        if (typeof item.type === 'string' && !features.includes(item.type)) features.push(item.type);
    }
  }
  return {
    keyword: result?.keyword ?? '',
    device: result?.device ?? null,
    checkedAt: result?.datetime ?? null,
    totalResults: result?.se_results_count ?? null,
    listings,
    order,
    questions,
    related,
    features,
    aiOverview,
  };
}

/**
 * @param {ReturnType<typeof normalizeSerp>} serp
 * @returns {string}
 */
export function renderSerpDigest(serp) {
  const lines = [`# 検索結果: 「${serp.keyword}」（${serp.device ?? '不明'}・${serp.checkedAt ?? '時点不明'}）`, ''];
  lines.push('上から順。番号は検索結果の画面での順位で、広告や AI による概要などの要素も 1 つと数える。');
  lines.push('★ は診断対象のサイト、☆ は同じ組織の別のサイト。広告は表示されたときだけ現れ、時刻や検索者で変わる。', '');
  for (const entry of serp.order) {
    if (entry.listingIndex === null) {
      lines.push(`${entry.rank ?? '-'}. ［${ELEMENT_LABEL[entry.label ?? ''] ?? entry.label}］`);
      continue;
    }
    const listing = serp.listings[entry.listingIndex];
    const label = listing.type === 'paid' ? '広告' : listing.type === 'featured_snippet' ? '強調スニペット' : '自然検索';
    const mark = listing.isSite ? '★' : listing.sameOrganization ? '☆' : '';
    lines.push(`${listing.rank ?? '-'}. ${mark}［${label}］${listing.title}`);
    lines.push(`   - ${listing.domain} ${listing.url}${listing.approximate ? '（行き先は表示の階層からの推定。開くと別のページに着くことがある）' : ''}`);
    if (listing.description) lines.push(`   - ${listing.description}`);
  }
  lines.push('');
  if (serp.aiOverview !== null) {
    const { text, references, siteCited } = serp.aiOverview;
    const excerpt = text.length > AI_OVERVIEW_EXCERPT ? `${text.slice(0, AI_OVERVIEW_EXCERPT)}…` : text;
    lines.push(`AI による概要: 出典 ${references.length} 件${siteCited ? '（★ 診断対象のサイトが出典に含まれる）' : '（診断対象のサイトは出典に無い）'}`);
    for (const ref of references) {
      lines.push(`   - ${ref.isSite ? '★' : ref.sameOrganization ? '☆' : ''}${ref.domain} ${ref.title} ${ref.url}`);
    }
    if (excerpt) lines.push(`   - 本文の抜粋: ${excerpt.replace(/\s+/g, ' ')}`);
    lines.push('');
  }
  lines.push(`他の人はこちらも質問: ${serp.questions.join(' / ') || '（なし）'}`);
  lines.push(`関連する検索: ${serp.related.join(' / ') || '（なし）'}`);
  return `${lines.join('\n')}\n`;
}

const ELEMENT_LABEL = /** @type {Record<string, string>} */ ({
  ai_overview: 'AI による概要',
  people_also_ask: '他の人はこちらも質問',
  related_searches: '関連する検索',
  local_pack: '地図と店舗',
  images: '画像',
  video: '動画',
  top_stories: 'トップニュース',
  knowledge_graph: 'ナレッジパネル',
  shopping: 'ショッピング',
});

/**
 * @param {any[]} result autocomplete/live/advanced の result
 * @returns {string[]}
 */
export function normalizeSuggestions(result) {
  return (result?.[0]?.items ?? []).map((/** @type {any} */ item) => item.suggestion).filter((/** @type {unknown} */ s) => typeof s === 'string');
}

/**
 * @param {any[]} result keywords_data/google_ads/search_volume/live の result
 */
export function normalizeVolumes(result) {
  return (result ?? []).map((/** @type {any} */ row) => ({
    keyword: row.keyword,
    searchVolume: row.search_volume ?? null,
    competition: row.competition ?? null,
    cpc: row.cpc ?? null,
  }));
}

/**
 * @param {any[]} result dataforseo_labs/google/ranked_keywords/live の result
 */
export function normalizeRankedKeywords(result) {
  return (result?.[0]?.items ?? []).map((/** @type {any} */ item) => ({
    keyword: item.keyword_data?.keyword ?? null,
    searchVolume: item.keyword_data?.keyword_info?.search_volume ?? null,
    type: item.ranked_serp_element?.serp_item?.type ?? null,
    rank: item.ranked_serp_element?.serp_item?.rank_absolute ?? null,
    url: item.ranked_serp_element?.serp_item?.url ?? null,
  }));
}

/**
 * Google 広告の透明性センター（ads_search）の結果。広告文そのものは返らず、広告主・形式・表示の期間・画像の所在が返る。
 * @param {any[]} result
 */
export function normalizeAdsTransparency(result) {
  const items = result?.[0]?.items ?? [];
  return {
    total: result?.[0]?.items_count ?? items.length,
    ads: items.slice(0, 40).map((/** @type {any} */ item) => ({
      advertiser: item.title ?? null,
      advertiserId: item.advertiser_id ?? null,
      verified: item.verified ?? null,
      format: item.format ?? null,
      firstShown: item.first_shown ?? null,
      lastShown: item.last_shown ?? null,
      previewImage: item.preview_image?.url ?? null,
      transparencyUrl: item.url ?? null,
    })),
  };
}
