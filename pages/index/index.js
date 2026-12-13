const WAFER_PRESETS = [
  { label: '1 寸 (25.4mm)', value: 25.4 },
  { label: '2 寸 (50.8mm)', value: 50.8 },
  { label: '4 寸 (100mm)', value: 100 },
  { label: '6 寸 (150mm)', value: 150 },
  { label: '8 寸 (200mm)', value: 200 },
  { label: '12 寸 (300mm)', value: 300 },
  { label: '18 寸 (450mm)', value: 450 }
];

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
    wx.showLoading({ title: '生成超清截图中' });
    const query = this.createSelectorQuery();
    query.select('#shareCanvas')
      .fields({ node: true, size: true })
      .exec((res) => {
        if (!res[0] || !res[0].node) {
          wx.hideLoading();
          wx.showToast({ title: '绘图组件未就绪', icon: 'none' });
          return;
        }
        const canvas = res[0].node;
        const ctx = canvas.getContext('2d');
        const width = 750;
        const height = 1200;
        
        try {
          let dpr = 2;
          if (wx.getWindowInfo) {
            dpr = wx.getWindowInfo().pixelRatio;
          } else if (wx.getSystemInfoSync) {
            dpr = wx.getSystemInfoSync().pixelRatio;
          }
          dpr = dpr || 2;
          canvas.width = width * dpr;
          canvas.height = height * dpr;
          ctx.scale(dpr, dpr);
        } catch(e) {
          canvas.width = width * 2;
          canvas.height = height * 2;
          ctx.scale(2, 2);
        }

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
        const waferName = this.data.waferOptions[this.data.waferIndex].label;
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
        drawInputBox(truncate(this.data.dieWidth, 12), 80, 440, 280, 88);
        drawInputBox(truncate(this.data.dieHeight, 12), 390, 440, 280, 88);

        // 第三行：高级参数
        drawLabel('划片道宽度 (μm)', 80, 570);
        drawLabel('边沿去除 (mm)', 390, 570);
        drawInputBox(truncate(this.data.scribeLine, 12), 80, 600, 280, 88);
        drawInputBox(truncate(this.data.edgeClearance, 12), 390, 600, 280, 88);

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
        ctx.fillText('Net Die (实际可切割)', width / 2, 840);

        ctx.globalAlpha = 1.0;
        ctx.font = 'bold 88px sans-serif';
        const netDieText = this.data.netDie;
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
        ctx.fillText(this.data.grossDie, 240, 1060);
        ctx.fillText(this.data.utilization, 510, 1060);

        // 5. 底部水印
        ctx.fillStyle = '#999999';
        ctx.font = '24px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Generated by DPW Calculator', width / 2, 1150);

        // --- 画图模块结束 ---

        // 保存逻辑
        setTimeout(() => {
          wx.canvasToTempFilePath({
            canvas: canvas,
            success: (imgRes) => {
              wx.saveImageToPhotosAlbum({
                filePath: imgRes.tempFilePath,
                success: () => {
                  wx.hideLoading();
                  wx.showToast({ title: '已完美保存到相册', icon: 'success' });
                },
                fail: (err) => {
                  wx.hideLoading();
                  if (err.errMsg.includes('auth deny') || err.errMsg.includes('auth denied')) {
                     wx.showModal({ title: '提示', content: '需要相册权限，去开启？', success: (m) => { if(m.confirm) wx.openSetting(); }});
                  } else {
                     wx.showToast({ title: '保存取消或失败', icon: 'none' });
                  }
                }
              });
            },
            fail: () => {
              wx.hideLoading();
              wx.showToast({ title: '生成图片失败', icon: 'none' });
            }
          });
        }, 150);
      });
  },

  toggleFormula() {
    this.setData({
      showFormula: !this.data.showFormula
    });
  },

  stopBubble() {
    // 防止点击模态框内容区时关闭
  },

  calculate() {
    const waferDiameter = this.data.waferOptions[this.data.waferIndex].value;
    const rawDieWidth = this.data.dieWidth;
    const rawDieHeight = this.data.dieHeight;
    const rawScribeLine = this.data.scribeLine;
    const rawEdgeClearance = this.data.edgeClearance;

    const dieWidth = parseFloat(rawDieWidth);
    const dieHeight = parseFloat(rawDieHeight);
    const scribeLineUm = parseFloat(rawScribeLine);
    const edgeClearance = parseFloat(rawEdgeClearance);

    let errors = {};
    let hasError = false;

    // 晶粒宽度：>0 且 <直径
    if (isNaN(dieWidth) || dieWidth <= 0 || dieWidth >= waferDiameter) {
      errors.dieWidth = true;
      hasError = true;
    }
    
    // 晶粒高度：>0 且 <直径
    if (isNaN(dieHeight) || dieHeight <= 0 || dieHeight >= waferDiameter) {
      errors.dieHeight = true;
      hasError = true;
    }
    
    // 划片道宽度：>=0 且换算后 <直径
    if (isNaN(scribeLineUm) || scribeLineUm < 0 || (scribeLineUm / 1000) >= waferDiameter) {
      errors.scribeLine = true;
      hasError = true;
    }
    
    // 边沿去除：>=0 且 <直径
    if (isNaN(edgeClearance) || edgeClearance < 0 || edgeClearance >= waferDiameter) {
      errors.edgeClearance = true;
      hasError = true;
    }

    if (hasError) {
      this.setData({ errors, netDie: '0', grossDie: '0', utilization: '0.00%' });
      return;
    } else {
      this.setData({ errors: {} });
    }

    const scribeLine = scribeLineUm / 1000;
    const pi = Math.PI;
    
    // 实际芯片大小（含划片道）
    const dieArea = (dieWidth + scribeLine) * (dieHeight + scribeLine);
    if (dieArea <= 0) {
      this.setData({ netDie: '0', grossDie: '0', utilization: '0.00%' });
      return;
    }
    const waferArea = pi * Math.pow(waferDiameter / 2, 2);

    const grossDPW = Math.floor(waferArea / dieArea);

    // 计算有效切割区的直径
    const effectiveDiameter = Math.max(0, waferDiameter - 2 * edgeClearance);
    const effectiveWaferArea = pi * Math.pow(effectiveDiameter / 2, 2);

    // 标准工业算法：直接在有效区域内进行几何推演
    // Net DPW = π * (Deff/2)² / S - π * Deff / √(2*S)
    const term1 = effectiveWaferArea / dieArea;
    const term2 = (pi * effectiveDiameter) / Math.sqrt(2 * dieArea);
    
    let netDPW = Math.floor(term1 - term2);
    netDPW = Math.max(0, netDPW);

    // 如果有效直径连一个晶粒对角线都放不下，则为0
    if (effectiveDiameter < Math.sqrt(Math.pow(dieWidth+scribeLine, 2) + Math.pow(dieHeight+scribeLine, 2))) {
      netDPW = 0;
    }

    const utilization = netDPW > 0 ? (netDPW * dieArea / waferArea) * 100 : 0;

    const formatNumber = num => num.toString().replace(/(\d)(?=(?:\d{3})+$)/g, '$1,');

    this.setData({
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
