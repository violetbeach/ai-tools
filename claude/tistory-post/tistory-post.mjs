#!/usr/bin/env node
/**
 * Tistory 블로그 포스팅 스크립트 (Playwright + Stealth)
 *
 * 사용법:
 *   node tistory-post.mjs <파일경로> [--title "제목"] [--category "카테고리"] [--public]
 *
 * 포스팅 흐름:
 *   1. 기본모드 → 마크다운 모드 (#editor-mode-markdown)
 *   2. CodeMirror API로 raw 마크다운 주입
 *   3. HTML 모드 (#editor-mode-html) → Tistory가 변환
 *   4. HTML을 <div class="markdown-body">로 감싸기
 *   5. 기본모드 복귀
 *   6. 카테고리 설정 (--category 옵션)
 *   7. 발행
 */

import fs from 'fs';
import path from 'path';
import os from 'os';
import { chromium } from 'playwright';
import { PlaywrightExtra } from 'playwright-extra';
import StealthPlugin from 'puppeteer-extra-plugin-stealth';

const SESSION_FILE = path.join(os.homedir(), '.tistory_session.json');

// ── CLI 파싱 ─────────────────────────────────────────────────
const args = process.argv.slice(2);
if (!args[0]) {
  console.error('사용법: node tistory-post.mjs <파일경로> --blog <블로그명> [--title "제목"] [--category "카테고리"] [--public]');
  process.exit(1);
}

const filePath = path.resolve(args[0]);
if (!fs.existsSync(filePath)) { console.error(`파일 없음: ${filePath}`); process.exit(1); }

const get = (flag) => { const i = args.indexOf(flag); return i !== -1 ? args[i + 1] : null; };
const BLOG_NAME      = get('--blog') || process.env.TISTORY_BLOG;
if (!BLOG_NAME) {
  console.error('블로그명 필요: --blog <블로그명> 또는 환경변수 TISTORY_BLOG 설정');
  process.exit(1);
}
const customTitle    = get('--title');
const categoryName   = get('--category');
const isPublic       = args.includes('--public');
const title          = customTitle || path.basename(filePath, path.extname(filePath));

// ── 모달/다이얼로그 수락 ──────────────────────────────────────
async function acceptConfirmDialogs(page) {
  const selectors = [
    'button:has-text("확인")', 'button:has-text("OK")',
    '.modal button:has-text("확인")', '[role="dialog"] button:has-text("확인")',
  ];
  for (const sel of selectors) {
    try {
      const btn = page.locator(sel).filter({ visible: true }).first();
      if (await btn.count() > 0) { await btn.click(); return true; }
    } catch { /**/ }
  }
  return false;
}

// ── 에디터 모드 전환 ─────────────────────────────────────────
// Tistory 에디터 모드 메뉴 아이템 ID (실제 확인된 값):
//   마크다운: #editor-mode-markdown
//   HTML:     #editor-mode-html
//   기본모드: 텍스트 "기본"으로 찾기
async function switchEditorMode(page, targetMode) {
  // 트리거 버튼 클릭 (JS evaluate로 hidden 버튼도 처리)
  await page.evaluate(() => {
    const btn = document.getElementById('editor-mode-layer-btn-open');
    if (btn) { btn.click(); return; }
    // 보이는 버튼에서 기본모드/마크다운/HTML 텍스트를 포함한 것 클릭
    const btns = Array.from(document.querySelectorAll('button'))
      .filter(b => /기본모드|마크다운|HTML/.test(b.textContent));
    if (btns.length > 0) btns[btns.length - 1].click();
  });
  await page.waitForTimeout(400);

  // 모드 아이템 클릭 (ID 또는 텍스트 기반)
  const modeItemIds = {
    '마크다운': 'editor-mode-markdown',
    'HTML':     'editor-mode-html',
  };
  const targetId = modeItemIds[targetMode];

  let switched = false;
  if (targetId) {
    const item = page.locator(`#${targetId}`);
    try {
      await item.waitFor({ state: 'visible', timeout: 2000 });
      await item.click();
      switched = true;
    } catch { /**/ }
  }

  // 텍스트 기반 fallback (기본모드 등 ID 모를 때)
  if (!switched) {
    switched = await page.evaluate((text) => {
      const items = document.querySelectorAll('.mce-tistory-mode-item, [id^="editor-mode-"]');
      for (const el of items) {
        if (el.textContent.includes(text)) { el.click(); return true; }
      }
      return false;
    }, targetMode === '기본모드' ? '기본' : targetMode);
  }

  if (!switched) {
    console.log(`모드 전환 실패: ${targetMode}`);
    await page.keyboard.press('Escape');
    return false;
  }

  // 모드 전환 확인 다이얼로그 처리
  await page.waitForTimeout(300);
  await acceptConfirmDialogs(page);
  await page.waitForTimeout(800);
  console.log(`모드 전환 완료: ${targetMode}`);
  return true;
}

// ── 마크다운 주입 (CodeMirror API) ───────────────────────────
async function injectMarkdown(page, markdown) {
  await page.waitForTimeout(300);
  const len = await page.evaluate((md) => {
    // 보이는 CodeMirror 에디터에 직접 주입
    const allCM = document.querySelectorAll('.CodeMirror');
    for (const el of allCM) {
      if (!el.CodeMirror || getComputedStyle(el).display === 'none') continue;
      el.CodeMirror.setValue(md);
      el.CodeMirror.refresh();
      return el.CodeMirror.getValue().length;
    }
    // fallback: 보이는 textarea
    const ta = Array.from(document.querySelectorAll('textarea'))
      .find(t => t.id !== 'post-title-inp' && getComputedStyle(t).display !== 'none');
    if (ta) {
      const set = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
      set.call(ta, md);
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      ta.dispatchEvent(new Event('change', { bubbles: true }));
      return ta.value.length;
    }
    return 0;
  }, markdown);

  if (len > 0) { console.log(`마크다운 주입 완료: ${len}자`); return true; }

  const info = await page.evaluate(() => ({
    cms: Array.from(document.querySelectorAll('.CodeMirror')).map(e => getComputedStyle(e).display),
    tas: Array.from(document.querySelectorAll('textarea')).map(t => `${t.id}:${getComputedStyle(t).display}`),
  }));
  console.log('[inject 실패] CM display:', info.cms, '| textarea:', info.tas);
  return false;
}

// ── HTML 감싸기 ───────────────────────────────────────────────
async function wrapHtmlContent(page) {
  await page.waitForTimeout(500);
  const result = await page.evaluate(() => {
    // HTML 모드: CodeMirror 또는 #editor-tistory textarea
    const cmEl = document.querySelector('.CodeMirror');
    if (cmEl && cmEl.CodeMirror) {
      const val = cmEl.CodeMirror.getValue().trim();
      if (val) {
        cmEl.CodeMirror.setValue(`<div class="markdown-body">\n${val}\n</div>`);
        return `CodeMirror(${val.length}자)`;
      }
    }
    const ta = document.querySelector('#editor-tistory');
    if (ta && ta.value.trim()) {
      const val = ta.value.trim();
      const set = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
      set.call(ta, `<div class="markdown-body">\n${val}\n</div>`);
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      ta.dispatchEvent(new Event('change', { bubbles: true }));
      return `#editor-tistory(${val.length}자)`;
    }
    return null;
  });
  console.log('HTML 감싸기:', result || '실패');
  return !!result;
}

// ── 카테고리 선택 ─────────────────────────────────────────────
async function selectCategory(page, category) {
  if (!category) return;
  try {
    // 카테고리 드롭다운 열기
    const dropdown = page.locator('.category_list, select[name="categoryId"], #category-selector, button:has-text("카테고리")').first();
    await dropdown.click({ timeout: 3000 });
    await page.waitForTimeout(300);
    // 카테고리명으로 항목 선택
    const option = page.locator(`li:has-text("${category}"), option:has-text("${category}")`).first();
    await option.waitFor({ state: 'visible', timeout: 3000 });
    await option.click();
    await page.waitForTimeout(300);
    console.log(`카테고리 설정: ${category}`);
  } catch (e) {
    console.log(`카테고리 설정 실패: ${e.message.slice(0, 60)}`);
  }
}

// ── 메인 ─────────────────────────────────────────────────────
(async () => {
  const markdown = fs.readFileSync(filePath, 'utf-8');

  console.log(`\n파일: ${filePath}`);
  console.log(`제목: ${title}`);
  console.log(`카테고리: ${categoryName || '(미설정)'}`);
  console.log(`공개: ${isPublic ? '예' : '아니오'}`);

  const playwright = new PlaywrightExtra(chromium);
  playwright.use(StealthPlugin());
  const browser = await playwright.launch({ headless: false });
  const context = await browser.newContext();

  // 세션 복원
  if (fs.existsSync(SESSION_FILE)) {
    try {
      const raw = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf-8'));
      const cookies = Array.isArray(raw) ? raw : raw.cookies;
      if (cookies?.length) { await context.addCookies(cookies); console.log('세션 복원'); }
    } catch { fs.unlinkSync(SESSION_FILE); }
  }

  const page = await context.newPage();
  // 네이티브 dialog 자동 수락
  page.on('dialog', async (d) => { console.log(`[dialog] ${d.type()}: ${d.message().slice(0, 60)}`); await d.accept(); });

  await page.goto(`https://${BLOG_NAME}.tistory.com/manage/newpost/`, { waitUntil: 'networkidle' });

  if (!page.url().includes('/manage/')) {
    console.log('로그인 필요 → 브라우저에서 로그인하세요...');
    await page.waitForURL(`**/${BLOG_NAME}.tistory.com/manage/**`, { timeout: 120_000 });
    await page.goto(`https://${BLOG_NAME}.tistory.com/manage/newpost/`, { waitUntil: 'networkidle' });
    fs.writeFileSync(SESSION_FILE, JSON.stringify({ cookies: await context.cookies() }, null, 2));
    console.log('세션 저장');
  }

  // 제목 입력
  await page.waitForSelector('#post-title-inp', { timeout: 15_000 });
  await page.fill('#post-title-inp', title);
  await page.waitForTimeout(600);

  // 1. 마크다운 모드
  await switchEditorMode(page, '마크다운');

  // 2. 마크다운 주입 (CodeMirror API)
  await injectMarkdown(page, markdown);
  await page.waitForTimeout(500);

  // 3. HTML 모드 (Tistory 변환)
  await switchEditorMode(page, 'HTML');
  await page.waitForTimeout(800);

  // 4. markdown-body 감싸기
  await wrapHtmlContent(page);
  await page.waitForTimeout(500);

  // 5. 기본모드 복귀
  await switchEditorMode(page, '기본모드');
  await page.waitForTimeout(600);

  // 6. 카테고리 설정
  await selectCategory(page, categoryName);

  // 7. 발행
  for (const sel of ['button.btn_publish', '#publish-btn', 'button:has-text("완료")', 'button:has-text("발행")']) {
    try {
      const btn = await page.waitForSelector(sel, { timeout: 2000 });
      if (btn) { await btn.click(); await page.waitForTimeout(2000); console.log(`발행 완료 (${sel})`); break; }
    } catch { /**/ }
  }

  // 세션 갱신
  fs.writeFileSync(SESSION_FILE, JSON.stringify({ cookies: await context.cookies() }, null, 2));
  console.log('\nEnter를 누르면 브라우저를 닫습니다...');
  process.stdin.once('data', async () => { await browser.close(); process.exit(0); });
})();
