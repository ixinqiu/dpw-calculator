const WAFER_PRESETS = [
  { label: '1 寸 (25.4mm)', value: 25.4 },
  { label: '2 寸 (50.8mm)', value: 50.8 },
  { label: '4 寸 (100mm)', value: 100 },
  { label: '6 寸 (150mm)', value: 150 },
  { label: '8 寸 (200mm)', value: 200 },
  { label: '12 寸 (300mm)', value: 300 },
  { label: '18 寸 (450mm)', value: 450 }
];

// Check the four symmetric grid alignments, with the wafer center on a
// die center or between dies on each axis. A full pitch cell must fit.
function countWholeDies(radius, pitchX, pitchY) {
  // Iterate along the coarser axis and count the other axis analytically.
  if (pitchX > pitchY) [pitchX, pitchY] = [pitchY, pitchX];
  const halfX = pitchX / 2;
  const halfY = pitchY / 2;
  const radiusSquared = radius * radius;
  const tolerance = Number.EPSILON * radiusSquared * 16;
  if (halfX * halfX + halfY * halfY > radiusSquared + tolerance) return 0;

  let best = 0;
  for (const phaseY of [0, 0.5]) {
    let centered = 0;
    let shifted = 0;
    for (let row = 0; ; row++) {
      const y = (row + phaseY) * pitchY + halfY;
      const xSquared = radiusSquared - y * y + tolerance;
      if (xSquared < halfX * halfX) break;
      const maxCenterX = Math.sqrt(xSquared) - halfX;
      const copies = row === 0 && phaseY === 0 ? 1 : 2;
      centered += copies * (1 + 2 * Math.floor(maxCenterX / pitchX));
      shifted += copies * (2 * Math.floor(maxCenterX / pitchX + 0.5));
    }
    best = Math.max(best, centered, shifted);
  }
  return best;
}

function parseDecimal(raw) {
  const value = String(raw).trim();
  return /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) ? Number(value) : NaN;
}

Page({
  data: {
    waferOptions: WAFER_PRESETS,
    waferIndex: 4, // 默认 8 寸 (200mm)
    
    dieWidth: '1',
    dieHeight: '1',
    scribeLine: '60',
    edgeClearance: '3.5',
    
    netDie: '0',
    grossDie: '0',
    utilization: '0.00%',
    
    showFormula: false,
    errors: {}
  },

  onLoad() {
    this.calculate();
  },

  onWaferSizeChange(e) {
    this.setData({ waferIndex: e.detail.value }, () => {
      this.calculate();
    });
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    const allowedFields = ['dieWidth', 'dieHeight', 'scribeLine', 'edgeClearance'];
    if (!allowedFields.includes(field)) return;
    
    this.setData({
      [field]: e.detail.value
    }, () => {
      this.calculate();
    });
  },

  onSaveImage() {
    if (this.savingImage || this.checkingSavePrivacy || this.openingAlbumSettings) return;
    if (!this.hasValidSaveInputs()) return;

    // The Mini Program privacy agreement and the device's Photos permission
    // are separate checks. Ask WeChat to handle privacy consent first.
    if (typeof wx.requirePrivacyAuthorize !== 'function') {
      this.saveImage(false);
      return;
    }
    this.checkingSavePrivacy = true;
    let settled = false;
    const done = (allowed, err) => {
      if (settled) return;
      settled = true;
      this.checkingSavePrivacy = false;
      if (allowed) {
        this.saveImage(false);
      } else {
        this.showSaveIssue('未完成隐私授权', '请同意小程序隐私保护指引后重试。', 'PRIVACY', err);
      }
    };
    try {
      wx.requirePrivacyAuthorize({
        success: () => done(true),
        fail: err => done(false, err)
      });
    } catch (err) {
      done(false, err);
    }
  },

  hasValidSaveInputs() {
    if (!Object.keys(this.data.errors).length) return true;
    wx.showToast({ title: '请先修正输入错误', icon: 'none' });
    return false;
  },

  showSaveIssue(title, hint, stage, err) {
    const error = err || {};
    const rawCode = error.errCode == null ? error.errno : error.errCode;
    const code = /^-?\d+$/.test(String(rawCode)) ? ' / ' + rawCode : '';
    // Show diagnostic details locally. Do not include photo paths or input
    // values, and do not upload logs.
    const detail = String(error.errMsg || error.message || '')
      .replace(/(?:[a-z][a-z0-9+.-]*:\/\/|[a-z]:\\|\/)[^\s"'<>]*/gi, '[路径]')
      .replace(/[\r\n\t]+/g, ' ').slice(0, 160);
    wx.showModal({
      title,
      content: hint + '\n错误：' + stage + code + (detail ? '\n' + detail : ''),
      showCancel: false
    });
  },

  saveImage(permissionRetried) {
    if (this.savingImage || !this.hasValidSaveInputs()) return;

    const data = { ...this.data };
    this.savingImage = true;
    wx.showLoading({ title: '生成超清截图中' });

    const finish = (title, icon = 'none') => {
      this.savingImage = false;
      wx.hideLoading();
      if (title) wx.showToast({ title, icon });
    };
    const generationFailed = () => finish('生成图片失败');
    const albumFailed = err => {
      const message = (err && err.errMsg) || '';
      if (/privacy|隐私/i.test(message)) {
        finish();
        this.showSaveIssue('微信隐私授权失败', '请确认已同意正式版的小程序隐私保护指引。', 'ALBUM_PRIVACY', err);
        return;
      }
      if (/\bcancel(?:led|ed)?\b|取消/i.test(message)) {
        finish('已取消保存');
        return;
      }

      let systemAlbumDenied = false;
      try {
        systemAlbumDenied = typeof wx.getAppAuthorizeSetting === 'function' &&
          wx.getAppAuthorizeSetting().albumAuthorized === 'denied';
      } catch (_) {
        // Not every WeChat client exposes the system permission.
      }
      if (systemAlbumDenied || /system (?:deny|denied)|系统.{0,8}(?:权限|拒绝)/i.test(message)) {
        finish();
        this.showSaveIssue('系统未允许保存照片', '请在设备系统设置中允许微信添加照片，再试一次。', 'SYSTEM_ALBUM', err);
        return;
      }

      if (permissionRetried || !/auth deny|auth denied|authorize|album permission|scope\.writePhotosAlbum/i.test(message)) {
        finish();
        this.showSaveIssue('保存到相册失败', '可将下方错误信息截图反馈。', 'ALBUM_SAVE', err);
        return;
      }
      finish();
      this.openingAlbumSettings = true;
      const settingsFailed = error => {
        this.openingAlbumSettings = false;
        this.showSaveIssue('无法打开权限设置', '请在小程序设置中允许保存到相册，再试一次。', 'ALBUM_SETTINGS', error);
      };
      wx.showModal({
        title: '提示',
        content: '需要相册权限，去开启？',
        success: modal => {
          if (!modal.confirm) {
            this.openingAlbumSettings = false;
            return;
          }
          try {
            wx.openSetting({
              success: result => {
                this.openingAlbumSettings = false;
                if (result.authSetting && result.authSetting['scope.writePhotosAlbum']) {
                  this.saveImage(true);
                }
              },
              fail: settingsFailed
            });
          } catch (error) {
            settingsFailed(error);
          }
        },
        fail: settingsFailed
      });
    };

    try {
      this.createSelectorQuery().select('#shareCanvas')
        .fields({ node: true, size: true })
        .exec(result => {
          const canvas = result && result[0] && result[0].node;
          if (!canvas) {
            finish('绘图组件未就绪');
            return;
          }
          try {
            // Bound the bitmap to 1500×2400, even on high-DPI phones.
            const width = 750;
            const height = 1200;
            canvas.width = width * 2;
            canvas.height = height * 2;
            const ctx = canvas.getContext('2d');
            ctx.scale(2, 2);
            this.drawShareImage(ctx, width, height, data);
            wx.canvasToTempFilePath({
              canvas,
              fileType: 'png',
              success: image => {
                try {
                  if (!image || !image.tempFilePath) {
                    generationFailed();
                    return;
                  }
                  wx.saveImageToPhotosAlbum({
                    filePath: image.tempFilePath,
                    success: () => finish('已完美保存到相册', 'success'),
                    fail: albumFailed
                  });
                } catch (err) {
                  albumFailed(err);
                }
              },
              fail: generationFailed
            });
          } catch (err) {
            generationFailed();
          }
        });
    } catch (err) {
      generationFailed();
    }
  },

  drawShareImage(ctx, width, height, data) {
    // --- 画图模块开始 ---

    // 1. 全局背景
    ctx.fillStyle = '#F5F5F5';
    ctx.fillRect(0, 0, width, height);

    // 2. 顶部导航栏
    ctx.fillStyle = '#1890FF';
    ctx.fillRect(0, 0, width, 160);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 36px sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText('DPW Calculator', width / 2, 90);

    // 辅助函数：绘制圆角矩形
    const drawRoundRect = (x, y, w, h, radius, fillBg, strokeColor) => {
      ctx.beginPath();
      ctx.moveTo(x + radius, y);
      ctx.lineTo(x + w - radius, y);
      ctx.arcTo(x + w, y, x + w, y + radius, radius);
      ctx.lineTo(x + w, y + h - radius);
      ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
      ctx.lineTo(x + radius, y + h);
      ctx.arcTo(x, y + h, x, y + h - radius, radius);
      ctx.lineTo(x, y + radius);
      ctx.arcTo(x, y, x + radius, y, radius);
      ctx.closePath();
      if (fillBg) {
        ctx.fillStyle = fillBg;
        ctx.fill();
      }
      if (strokeColor) {
        ctx.lineWidth = 2;
        ctx.strokeStyle = strokeColor;
        ctx.stroke();
      }
    };

    // 3. 基础参数卡片 (白底)
    ctx.shadowColor = 'rgba(0, 0, 0, 0.05)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 4;
    drawRoundRect(48, 200, 654, 540, 24, '#FFFFFF', null);

    // 清除阴影，准备写字
    ctx.shadowColor = 'transparent';

    const drawLabel = (text, x, y) => {
       ctx.fillStyle = '#333333';
       ctx.font = '500 28px sans-serif';
       ctx.textAlign = 'left';
       ctx.textBaseline = 'middle';
       ctx.fillText(text, x, y);
    };
    const drawInputBox = (text, x, y, w, h) => {
       drawRoundRect(x, y, w, h, 12, '#FAFAFA', '#E8E8E8');
       ctx.fillStyle = '#333333';
       ctx.font = '28px sans-serif';
       ctx.textAlign = 'left';
       ctx.textBaseline = 'middle';
       ctx.fillText(text || '0', x + 24, y + h / 2);
    };

    // 第一行：晶圆尺寸
    drawLabel('晶圆尺寸', 80, 250);
    const waferName = data.waferOptions[data.waferIndex].label;
    drawInputBox(waferName, 80, 280, 590, 88);
    ctx.fillStyle = '#999999';
    ctx.textAlign = 'right';
    ctx.font = '24px sans-serif';
    ctx.fillText('▼', 640, 324); // 下拉图标

    const truncate = (str, maxLen) => {
       if (!str) return '0';
       const s = String(str);
       return s.length > maxLen ? s.substring(0, maxLen) + '...' : s;
    };

    // 第二行：晶粒尺寸
    drawLabel('晶粒宽度 (mm)', 80, 410);
    drawLabel('晶粒高度 (mm)', 390, 410);
    drawInputBox(truncate(data.dieWidth, 12), 80, 440, 280, 88);
    drawInputBox(truncate(data.dieHeight, 12), 390, 440, 280, 88);

    // 第三行：高级参数
    drawLabel('划片道宽度 (μm)', 80, 570);
    drawLabel('边沿去除 (mm)', 390, 570);
    drawInputBox(truncate(data.scribeLine, 12), 80, 600, 280, 88);
    drawInputBox(truncate(data.edgeClearance, 12), 390, 600, 280, 88);

    // 4. 计算结果卡片 (渐变底)
    ctx.shadowColor = 'rgba(102, 126, 234, 0.3)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    const grad = ctx.createLinearGradient(0, 780, 750, 1100);
    grad.addColorStop(0, '#667eea');
    grad.addColorStop(1, '#764ba2');
    drawRoundRect(48, 780, 654, 320, 24, grad, null);

    ctx.shadowColor = 'transparent';

    // 主结果：Net Die
    ctx.fillStyle = '#FFFFFF';
    ctx.globalAlpha = 0.9;
    ctx.font = '28px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Net Die (预估可切割)', width / 2, 840);

    ctx.globalAlpha = 1.0;
    ctx.font = 'bold 88px sans-serif';
    const netDieText = data.netDie;
    ctx.fillText(netDieText, width / 2, 920);

    // 测算 88px 字体下的巨大文字宽度，避免后续加上"个"字时重叠
    const metrics = ctx.measureText ? ctx.measureText(netDieText) : {width: 200};

    ctx.font = '28px sans-serif';
    ctx.globalAlpha = 0.8;
    ctx.fillText('个', width / 2 + metrics.width / 2 + 30, 920);

    // 分割线
    ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.fillRect(80, 980, 590, 2);

    // 次结果：Gross & 利用率
    ctx.fillStyle = '#FFFFFF';
    ctx.globalAlpha = 0.9;
    ctx.font = '26px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Gross Die', 240, 1020);
    ctx.fillText('利用率', 510, 1020);

    ctx.globalAlpha = 1.0;
    ctx.font = 'bold 36px sans-serif';
    ctx.fillText(data.grossDie, 240, 1060);
    ctx.fillText(data.utilization, 510, 1060);

    // 5. 底部水印
    ctx.fillStyle = '#999999';
    ctx.font = '24px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Generated by DPW Calculator', width / 2, 1150);
  },

  openFormula() {
    this.setData({ showFormula: true });
  },

  closeFormula() {
    this.setData({ showFormula: false });
  },

  stopBubble() {
    // 防止点击模态框内容区时关闭
  },

  calculate() {
    const waferDiameter = this.data.waferOptions[this.data.waferIndex].value;
    const dieWidth = parseDecimal(this.data.dieWidth);
    const dieHeight = parseDecimal(this.data.dieHeight);
    const scribeLine = parseDecimal(this.data.scribeLine) / 1000;
    const edgeClearance = parseDecimal(this.data.edgeClearance);
    const errors = {};
    if (!Number.isFinite(dieWidth) || dieWidth <= 0 || dieWidth >= waferDiameter) errors.dieWidth = true;
    if (!Number.isFinite(dieHeight) || dieHeight <= 0 || dieHeight >= waferDiameter) errors.dieHeight = true;
    if (!Number.isFinite(scribeLine) || scribeLine < 0 || scribeLine >= waferDiameter) errors.scribeLine = true;
    if (!Number.isFinite(edgeClearance) || edgeClearance < 0 || edgeClearance >= waferDiameter / 2) errors.edgeClearance = true;

    const pitchX = dieWidth + scribeLine;
    const pitchY = dieHeight + scribeLine;
    const dieArea = pitchX * pitchY;
    const waferArea = Math.PI * (waferDiameter / 2) ** 2;
    const radius = waferDiameter / 2 - edgeClearance;
    const grossDPW = Math.floor(waferArea / dieArea);
    if (!Object.keys(errors).length &&
        (!Number.isSafeInteger(grossDPW) || radius / Math.max(pitchX, pitchY) > 100000)) {
      // Prevent pathological tiny inputs from blocking the page or showing
      // rounded integer counts beyond JavaScript's safe range.
      errors.dieWidth = true;
      errors.dieHeight = true;
    }
    if (Object.keys(errors).length) {
      this.setData({ errors, netDie: '—', grossDie: '—', utilization: '—' });
      return;
    }

    const netDPW = countWholeDies(radius, pitchX, pitchY);
    const utilization = 100 * netDPW * dieArea / waferArea;
    const formatNumber = num => num.toString().replace(/(\d)(?=(?:\d{3})+$)/g, '$1,');
    this.setData({
      errors,
      netDie: formatNumber(netDPW),
      grossDie: formatNumber(grossDPW),
      utilization: utilization.toFixed(2) + '%'
    });
  },

  /**
   * 用户点击右上角分享
   */
  onShareAppMessage() {
    return {
      title: 'DPW Calculator - 晶圆晶粒智能计算',
      path: '/pages/index/index'
    };
  },

  /**
   * 用户点击右上角分享到朋友圈
   */
  onShareTimeline() {
    return {
      title: 'DPW Calculator - 晶圆晶粒智能计算'
    };
  }
});
