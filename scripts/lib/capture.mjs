/**
 * 1 ページを 1 つの表示幅で開き、事実の抽出と画面の撮影を行う。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';


const EXTRACT_SOURCE = readFileSync(fileURLToPath(new URL('../../assets/extract-page.js', import.meta.url)), 'utf8');

/**
 * @typedef {object} Viewport
 * @property {'desktop' | 'mobile'} name
 * @property {number} width
 * @property {number} height
 * @property {number} deviceScaleFactor
 * @property {boolean} mobile
 * @property {number} maxTiles 上から何画面分を撮るか
 */

/** @type {readonly Viewport[]} */
export const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900, deviceScaleFactor: 1, mobile: false, maxTiles: 4 },
  { name: 'mobile', width: 390, height: 844, deviceScaleFactor: 2, mobile: true, maxTiles: 3 },
];

export const EXTRACT_LIMITS = {
  textChars: 24_000,
  blockChars: 600,
  links: 400,
  buttons: 80,
  iframes: 20,
};

const LOAD_TIMEOUT_MS = 30_000;
const SETTLE_MS = 1_500;
const SCROLL_STEP_MS = 250;
const MAX_SCROLL_SCREENS = 15;
const TILE_SETTLE_MS = 400;

/** @param {number} ms */
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @typedef {object} CaptureResult
 * @property {'captured'} kind
 * @property {any} facts extract-page.js の返り値
 * @property {string[]} screenshots 撮影した画像の、記録の根からの相対パス（上から順）
 * @property {boolean} loadTimedOut 読み込み完了の通知を待ちきれずに抽出した
 */

/**
 * @param {object} input
 * @param {import('./browser.mjs').Browser} input.browser
 * @param {string} input.url
 * @param {Viewport} input.viewport
 * @param {string} input.userAgent
 * @param {string} input.runDir
 * @param {string} input.fileBase 画像の名前の前半（例: screens/p01-desktop）
 * @returns {Promise<CaptureResult | { kind: 'unreachable', reason: string }>}
 */
export async function capturePage({ browser, url, viewport, userAgent, runDir, fileBase }) {
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (/** @type {string} */ method, /** @type {object} */ params = {}) => browser.send(method, params, sessionId);

  try {
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', {
      width: viewport.width,
      height: viewport.height,
      deviceScaleFactor: viewport.deviceScaleFactor,
      mobile: viewport.mobile,
    });
    await send('Emulation.setUserAgentOverride', { userAgent });
    if (viewport.mobile) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });

    const loaded = browser.waitFor('Page.loadEventFired', sessionId, LOAD_TIMEOUT_MS);
    const navigation = await send('Page.navigate', { url });
    if (navigation.errorText) return { kind: 'unreachable', reason: navigation.errorText };
    const loadTimedOut = !(await loaded);
    await delay(SETTLE_MS);

    // 遅延読み込みの画像や、スクロールで現れる要素を出しておく
    await send('Runtime.evaluate', {
      expression: `(async () => {
        const step = window.innerHeight;
        const limit = Math.min(document.documentElement.scrollHeight, step * ${MAX_SCROLL_SCREENS});
        for (let y = 0; y < limit; y += step) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, ${SCROLL_STEP_MS})); }
        window.scrollTo(0, 0);
        await new Promise((r) => setTimeout(r, 600));
      })()`,
      awaitPromise: true,
    });

    const evaluation = await send('Runtime.evaluate', {
      expression: `(${EXTRACT_SOURCE})(${JSON.stringify({ limits: EXTRACT_LIMITS })})`,
      returnByValue: true,
    });
    if (evaluation.exceptionDetails) {
      return { kind: 'unreachable', reason: `ページの事実を取り出せなかった: ${evaluation.exceptionDetails.text}` };
    }
    const facts = evaluation.result.value;

    const tiles = Math.max(1, Math.min(viewport.maxTiles, Math.ceil(facts.layout.documentHeight / viewport.height)));
    /** @type {string[]} */
    const screenshots = [];
    for (let index = 0; index < tiles; index += 1) {
      await send('Runtime.evaluate', { expression: `window.scrollTo(0, ${index * viewport.height})` });
      await delay(TILE_SETTLE_MS);
      const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
      const relative = `${fileBase}-${index + 1}.jpg`;
      writeFileSync(join(runDir, relative), Buffer.from(data, 'base64'));
      screenshots.push(relative);
    }
    return { kind: 'captured', facts, screenshots, loadTimedOut };
  } finally {
    await browser.send('Target.closeTarget', { targetId }).catch(() => undefined);
  }
}

/**
 * 表示幅ごとの利用者エージェント。モバイルは Android の Chrome を名乗る。
 * @param {string} desktopUserAgent
 * @param {Viewport} viewport
 * @returns {string}
 */
export function userAgentFor(desktopUserAgent, viewport) {
  if (!viewport.mobile) return desktopUserAgent;
  const version = /Chrome\/([\d.]+)/.exec(desktopUserAgent)?.[1] ?? '130.0.0.0';
  return `Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version} Mobile Safari/537.36`;
}
