const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const source = readFileSync(resolve(__dirname, '../pages/index/index.js'), 'utf8');
const markup = readFileSync(resolve(__dirname, '../pages/index/index.wxml'), 'utf8');

function start(options = {}) {
  let page;
  const messages = [];
  const drawn = [];
  const jobs = [];
  const photos = [];
  const dialogs = [];
  const privacy = [];
  const ctx = {
    scale() { if (options.drawFails) throw new Error('canvas failure'); },
    fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, arcTo() {}, closePath() {}, fill() {}, stroke() {},
    createLinearGradient: () => ({ addColorStop() {} }),
    measureText: value => ({ width: String(value).length * 30 }),
    fillText: value => drawn.push(value)
  };
  const canvas = { getContext: () => ctx };
  const wx = {
    showLoading: () => messages.push('loading'),
    hideLoading: () => messages.push('hide'),
    showToast: x => messages.push(x.title),
    showModal: x => {
      dialogs.push(x);
      if (x.showCancel !== false) { messages.push('permission'); x.success({ confirm: true }); }
      else messages.push(x.title);
    },
    openSetting: x => x.success({ authSetting: { 'scope.writePhotosAlbum': true } }),
    canvasToTempFilePath(x) {
      if (options.exportFails) x.fail({});
      else x.success({ tempFilePath: '/mock.png' });
    },
    saveImageToPhotosAlbum(x) {
      photos.push(x.filePath);
      if (options.albumError) {
        x.fail(options.albumError);
      } else if (options.albumAlwaysDenies || (options.albumDeniesOnce && photos.length === 1)) {
        x.fail({ errMsg: 'saveImageToPhotosAlbum:fail auth deny' });
      } else x.success();
    }
  };
  if (options.privacy) wx.requirePrivacyAuthorize = x => privacy.push(x);
  if (options.osAlbum) wx.getAppAuthorizeSetting = () => ({ albumAuthorized: options.osAlbum });
  const context = vm.createContext({ Page: props => { page = props; }, wx });
  vm.runInContext(source, context);
  page.setData = (x, fn) => { Object.assign(page.data, x); if (fn) fn(); };
  page.createSelectorQuery = () => ({
    select() { return this; },
    fields() { return this; },
    exec(fn) {
      const job = () => fn(options.noCanvas ? undefined : [{ node: canvas }]);
      if (options.deferCanvas) jobs.push(job);
      else job();
    }
  });
  const input = (field, value) => page.onInput({ currentTarget: { dataset: { field } }, detail: { value: String(value) } });
  const dimensions = (w, h, s = 0, e = 0) => {
    for (const [key, val] of Object.entries({ dieWidth: w, dieHeight: h, scribeLine: s, edgeClearance: e })) input(key, val);
  };
  page.onLoad();
  return { page, input, dimensions, messages, drawn, photos, dialogs, privacy, jobs, canvas, countWholeDies: vm.runInContext('countWholeDies', context) };
}

test('recalculates on load, on edit, and when changing wafer', () => {
  const { page, input } = start();
  const initial = Number(page.data.netDie.replaceAll(',', ''));
  assert(initial > 0);
  page.onWaferSizeChange({ detail: { value: '5' } });
  assert(Number(page.data.netDie.replaceAll(',', '')) > initial);
  input('dieWidth', '1.2oops');
  assert.equal(page.data.errors.dieWidth, true);
  input('dieWidth', '1');
  assert.equal(Object.keys(page.data.errors).length, 0);
});

test('invalid inputs hide all results, while valid inputs can still report zero', () => {
  const { page, input, dimensions } = start();
  input('dieWidth', '');
  assert.equal(page.data.errors.dieWidth, true);
  assert.deepEqual([page.data.netDie, page.data.grossDie, page.data.utilization],
    ['—', '—', '—']);

  dimensions(142, 142);
  assert.equal(Object.keys(page.data.errors).length, 0);
  assert.deepEqual([page.data.netDie, page.data.grossDie, page.data.utilization],
    ['0', '1', '0.00%']);
});

test('reports one whole die when it fits and none when it does not', () => {
  const { page, dimensions } = start();
  dimensions(140, 140);
  assert.equal(page.data.netDie, '1');
  dimensions(142, 142);
  assert.equal(page.data.netDie, '0');
  dimensions(140, 140, 0, 2);
  assert.equal(page.data.netDie, '0');
  dimensions(140, 140, 0, 100);
  assert.equal(page.data.errors.edgeClearance, true);
  dimensions(0.000000001, 0.000000001);
  assert.equal(page.data.errors.dieWidth, true);
});

test('row counting agrees with a brute-force count of the four documented grids', () => {
  const { countWholeDies } = start();
  function brute(r, w, h) {
    return Math.max(...[0, 0.5].flatMap(dx => [0, 0.5].map(dy => {
      let count = 0;
      for (let i = -Math.ceil(r / w); i <= Math.ceil(r / w); ++i) {
        for (let j = -Math.ceil(r / h); j <= Math.ceil(r / h); ++j) {
          const x = (Math.abs(i + dx) + 0.5) * w;
          const y = (Math.abs(j + dy) + 0.5) * h;
          if (x * x + y * y <= r * r + 1e-10) ++count;
        }
      }
      return count;
    })));
  }
  for (const r of [10, 20, 50]) {
    for (const w of [2, 5, 13, 40]) {
      for (const h of [3, 7, 16, 55]) {
        assert.equal(countWholeDies(r, w, h), brute(r, w, h), [r, w, h].join(','));
      }
    }
  }
});

test('formula control opens and closes without toggling unexpectedly', () => {
  const { page } = start();
  assert.match(markup, /bindtap="openFormula"/);
  assert.match(markup, /catchtap="closeFormula"/);
  page.openFormula();
  page.openFormula();
  assert.equal(page.data.showFormula, true);
  page.stopBubble();
  assert.equal(page.data.showFormula, true);
  page.closeFormula();
  page.closeFormula();
  assert.equal(page.data.showFormula, false);
});

test('image export blocks invalid input and saves valid results', () => {
  const t = start();
  assert.match(markup, /bindtap="onSaveImage"/);
  t.input('dieWidth', '');
  t.page.onSaveImage();
  assert.equal(t.photos.length, 0);
  assert.deepEqual(t.messages, ['请先修正输入错误']);
  t.dimensions(140, 140);
  t.page.onSaveImage();
  assert.deepEqual(t.photos, ['/mock.png']);
  assert(t.drawn.includes('Net Die (预估可切割)'));
  assert(t.drawn.includes('1'));
  assert.equal(t.canvas.width, 1500);
  assert.equal(t.canvas.height, 2400);
  assert.equal(t.page.savingImage, false);
});

test('rapid double-taps generate one image and preserve the tap-time result', () => {
  const t = start({ deferCanvas: true });
  t.dimensions(140, 140);
  t.page.onSaveImage();
  t.page.onSaveImage();
  assert.equal(t.jobs.length, 1);
  t.dimensions(142, 142);
  t.jobs.shift()();
  assert(t.drawn.includes('140'));
  assert(!t.drawn.includes('142'));
  assert.equal(t.photos.length, 1);
});

test('recovers from canvas and export errors without leaving a spinner', () => {
  for (const options of [{ noCanvas: true }, { exportFails: true }, { drawFails: true }]) {
    const t = start(options);
    t.page.onSaveImage();
    assert.equal(t.page.savingImage, false);
    assert.equal(t.messages[1], 'hide');
    assert.equal(t.photos.length, 0);
  }
});

test('retries once after the user grants album permission and avoids a retry loop', () => {
  for (const options of [{ albumDeniesOnce: true }, { albumAlwaysDenies: true }]) {
    const t = start(options);
    t.page.onSaveImage();
    assert.equal(t.photos.length, 2);
    assert.equal(t.messages.filter(x => x === 'permission').length, 1);
    assert.equal(t.page.savingImage, false);
    assert.equal(t.messages.at(-1), options.albumAlwaysDenies ? '保存到相册失败' : '已完美保存到相册');
  }
});

test('the invalid Net Die placeholder uses compact styling without a count unit', () => {
  const styles = readFileSync(resolve(__dirname, '../pages/index/index.wxss'), 'utf8');
  assert(markup.includes("netDie === '—' ? 'result-main-val-container--placeholder' : ''"));
  assert(markup.includes("wx:if=\"{{netDie !== '—'}}\">个"));
  assert.match(styles, /\.result-main-val-container--placeholder\s*\{[^}]*align-items:\s*center/);
  assert.match(styles, /\.result-main-val-container--placeholder \.result-main-value\s*\{[^}]*font-size:\s*36rpx/);
});

test('the tablet formula sheet spans the screen, stays single-column, and scrolls', () => {
  const css = readFileSync(resolve(__dirname, '../pages/index/index.wxss'), 'utf8');
  const tablet = css.slice(css.indexOf('@media (min-width: 600px)'));
  assert.match(tablet, /\.modal-content\s*\{[^}]*\bwidth:\s*100%;[^}]*max-width:\s*none/);
  assert.match(tablet, /\.modal-body\s*\{[^}]*overflow-y:\s*auto/);
  assert.match(tablet, /\.formula-item\s*\{[^}]*width:\s*100%/);
  assert.doesNotMatch(tablet, /width:\s*48%/);
});

test('privacy consent is requested once and no file is generated until it succeeds', () => {
  const t = start({ privacy: true });
  t.input('dieWidth', '');
  t.page.onSaveImage();
  assert.equal(t.privacy.length, 0);
  t.input('dieWidth', '1');
  t.page.onSaveImage();
  t.page.onSaveImage();
  assert.equal(t.privacy.length, 1);
  assert.equal(t.drawn.length, 0);
  assert.equal(t.photos.length, 0);
  t.privacy[0].success();
  assert.equal(t.photos.length, 1);
  assert.equal(t.page.checkingSavePrivacy, false);
});

test('privacy refusal stops the save and does not open album settings', () => {
  const t = start({ privacy: true });
  t.page.onSaveImage();
  t.privacy[0].fail({ errCode: 31, errMsg: 'requirePrivacyAuthorize:fail privacy denied' });
  assert.equal(t.photos.length, 0);
  assert.equal(t.page.checkingSavePrivacy, false);
  assert.equal(t.dialogs.length, 1);
  assert.equal(t.dialogs[0].showCancel, false);
  assert.match(t.dialogs[0].content, /PRIVACY \/ 31/);
  t.page.onSaveImage();
  assert.equal(t.privacy.length, 2);
});

test('an unrecognized album save error shows the native code without a file path', () => {
  const t = start({ albumError: { errCode: 12345, errMsg: 'saveImageToPhotosAlbum:fail broken image wxfile://tmp/private.png' } });
  t.page.onSaveImage();
  assert.match(t.dialogs[0].content, /ALBUM_SAVE \/ 12345/);
  assert.match(t.dialogs[0].content, /broken image/);
  assert.doesNotMatch(t.dialogs[0].content, /tmp\/private/);
  assert.equal(t.page.savingImage, false);
});

test('album privacy failure and OS photo denial get different guidance', () => {
  const privacy = start({ albumError: { errno: 77, errMsg: 'saveImageToPhotosAlbum:fail privacy permission denied' } });
  privacy.page.onSaveImage();
  assert.match(privacy.dialogs[0].content, /ALBUM_PRIVACY \/ 77/);
  assert.equal(privacy.dialogs[0].showCancel, false);

  const os = start({ osAlbum: 'denied', albumError: { errMsg: 'saveImageToPhotosAlbum:fail' } });
  os.page.onSaveImage();
  assert.match(os.dialogs[0].content, /SYSTEM_ALBUM/);
  assert.equal(os.dialogs[0].showCancel, false);
});
