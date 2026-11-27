// 描画済みのページから、診断に用いる事実を取り出す。ページの中で評価される。
// 取り出す形の唯一の出所であり、scripts/lib/page-facts.mjs がこの形を前提に記録と要約を作る。
// 判定はしない。何があるか・どこにあるかだけを返す。
(options) => {
  const limits = options.limits;
  const viewportHeight = window.innerHeight;
  const clean = (value) => (value ?? '').replace(/\s+/g, ' ').trim();
  const cut = (value, max) => (value.length > max ? `${value.slice(0, max)}…` : value);

  const isVisible = (element) => {
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return false;
    const style = getComputedStyle(element);
    return style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) !== 0;
  };
  // header と footer は、節（section / article など）の見出し部や脚部としても使われる。
  // ページ全体の帯として扱うのは、節の中に無いものと、役割を明示したものだけにする。
  const SECTIONING = 'main, article, section, aside, [role="main"]';
  const pageLevel = (element, tag, role) => {
    if (element.closest(`[role="${role}"]`)) return true;
    const found = element.closest(tag);
    return found !== null && found.parentElement?.closest(SECTIONING) == null;
  };
  const regionOf = (element) => {
    if (pageLevel(element, 'footer', 'contentinfo')) return 'footer';
    if (pageLevel(element, 'header', 'banner')) return 'header';
    if (element.closest('nav, [role="navigation"]')) return 'nav';
    if (element.closest('aside, [role="complementary"]')) return 'aside';
    return 'main';
  };
  const topOf = (element) => Math.round(element.getBoundingClientRect().top + window.scrollY);
  const inFirstView = (element) => isVisible(element) && topOf(element) < viewportHeight;
  const looksLikeButton = (element) => {
    const tag = element.tagName;
    if (tag === 'BUTTON' || tag === 'INPUT') return true;
    const style = getComputedStyle(element);
    const filled =
      (style.backgroundColor !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(style.backgroundColor)) ||
      style.backgroundImage !== 'none';
    const bordered = parseFloat(style.borderTopWidth) > 0 && style.borderTopStyle !== 'none';
    const padded = parseFloat(style.paddingLeft) >= 8 && parseFloat(style.paddingTop) >= 4;
    const named = /(^|[\s_-])(btn|button|cta)([\s_-]|$)/i.test(element.getAttribute('class') ?? '');
    return ((filled || bordered) && padded) || named;
  };
  const labelOf = (element) =>
    clean(
      element.innerText ||
        element.getAttribute('aria-label') ||
        element.getAttribute('title') ||
        element.querySelector('img[alt]')?.getAttribute('alt') ||
        element.getAttribute('value') ||
        '',
    );

  // 本文: 文字を持つブロックを文書順に並べる。div だけで組まれたページでも拾えるよう、
  // 見出し要素ではなく、文字の最も近いブロック表示の祖先を単位にする。
  const blocks = [];
  const byElement = new Map();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let textLength = 0;
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const text = clean(node.nodeValue);
    if (text.length === 0) continue;
    const parent = node.parentElement;
    if (parent === null || parent.closest('script, style, noscript, template, svg')) continue;
    let block = parent;
    while (block !== document.body && getComputedStyle(block).display.startsWith('inline')) {
      block = block.parentElement;
    }
    if (!byElement.has(block)) {
      if (!isVisible(block)) {
        byElement.set(block, null);
        continue;
      }
      const heading = block.closest('h1, h2, h3, h4, h5, h6');
      const entry = {
        kind: heading ? heading.tagName.toLowerCase() : 'text',
        region: regionOf(block),
        top: topOf(block),
        parts: [],
      };
      byElement.set(block, entry);
      blocks.push(entry);
    }
    const entry = byElement.get(block);
    if (entry && textLength < limits.textChars) {
      entry.parts.push(text);
      textLength += text.length;
    }
  }
  const outline = blocks
    .map((entry) => ({
      kind: entry.kind,
      region: entry.region,
      firstView: entry.top < viewportHeight,
      text: cut(entry.parts.join(' '), limits.blockChars),
    }))
    .filter((entry) => entry.text.length > 0);

  const headings = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((element) => ({
    level: Number(element.tagName.slice(1)),
    text: cut(labelOf(element), 200),
    visible: isVisible(element),
    firstView: inFirstView(element),
  }));

  const seenLinks = new Set();
  const links = [];
  for (const element of document.querySelectorAll('a[href]')) {
    const href = element.href;
    const text = cut(labelOf(element), 120);
    const key = `${href}\n${text}`;
    if (seenLinks.has(key)) continue;
    seenLinks.add(key);
    const visible = isVisible(element);
    links.push({
      text,
      href,
      region: regionOf(element),
      visible,
      firstView: visible && topOf(element) < viewportHeight,
      buttonLike: visible && looksLikeButton(element),
      newWindow: element.target === '_blank',
    });
    if (links.length >= limits.links) break;
  }

  const buttons = [...document.querySelectorAll('button, input[type="submit"], input[type="button"], [role="button"]')]
    .filter(isVisible)
    .slice(0, limits.buttons)
    .map((element) => ({
      text: cut(labelOf(element), 120),
      region: regionOf(element),
      firstView: inFirstView(element),
      inForm: element.closest('form') !== null,
    }));

  const fieldLabel = (field) => {
    const byFor = field.id ? document.querySelector(`label[for="${CSS.escape(field.id)}"]`) : null;
    return cut(
      clean(
        byFor?.innerText ||
          field.closest('label')?.innerText ||
          field.getAttribute('aria-label') ||
          field.getAttribute('placeholder') ||
          field.getAttribute('name') ||
          '',
      ),
      80,
    );
  };
  const forms = [...document.querySelectorAll('form')].map((form) => {
    const fields = [...form.querySelectorAll('input, select, textarea')]
      .filter((field) => !['hidden', 'submit', 'button', 'image', 'reset'].includes(field.type))
      .map((field) => ({
        type: field.tagName === 'INPUT' ? field.type : field.tagName.toLowerCase(),
        label: fieldLabel(field),
        required: field.required || field.getAttribute('aria-required') === 'true',
      }));
    const submit = form.querySelector('button[type="submit"], input[type="submit"], button:not([type])');
    return {
      action: form.action,
      method: (form.method || 'get').toLowerCase(),
      visible: isVisible(form),
      firstView: inFirstView(form),
      fields,
      submitText: submit ? cut(labelOf(submit), 80) : '',
    };
  });

  const iframes = [...document.querySelectorAll('iframe')].slice(0, limits.iframes).map((frame) => ({
    src: frame.src,
    title: frame.title,
    visible: isVisible(frame),
  }));

  const navigation = performance.getEntriesByType('navigation')[0];

  return {
    url: location.href,
    status: navigation?.responseStatus ?? null,
    lang: document.documentElement.lang || null,
    title: document.title,
    description: document.querySelector('meta[name="description"]')?.getAttribute('content') ?? null,
    headings,
    outline,
    links,
    buttons,
    forms,
    iframes,
    layout: {
      viewportWidth: window.innerWidth,
      viewportHeight,
      documentHeight: document.documentElement.scrollHeight,
      documentWidth: document.documentElement.scrollWidth,
    },
  };
}
