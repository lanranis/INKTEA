const app = getApp();

Page({
  data: {
    ticket: '',
    loading: false,
    status: 'idle',
    error: ''
  },

  onLoad(options) {
    // 微信扫小程序码进入时，ticket 位于 options.scene（需 decodeURIComponent）
    const rawScene = options && options.scene ? decodeURIComponent(options.scene) : '';
    const ticket = rawScene || (options && options.ticket ? String(options.ticket) : '');
    this.setData({ ticket });
  },

  handleConfirm() {
    if (!this.data.ticket || this.data.loading) return;
    this.setData({ loading: true, error: '' });

    wx.login({
      success: (loginRes) => {
        if (!loginRes.code) {
          this.setData({ loading: false, error: '获取微信登录凭证失败，请重试' });
          return;
        }
        const apiBase = app.globalData.apiBase.replace(/\/+$/, '');
        wx.request({
          url: `${apiBase}/api/auth/qr/${encodeURIComponent(this.data.ticket)}/confirm`,
          method: 'POST',
          header: { 'Content-Type': 'application/json' },
          data: { code: loginRes.code },
          success: (resp) => {
            if (resp.statusCode >= 200 && resp.statusCode < 300) {
              this.setData({ loading: false, status: 'done' });
            } else {
              const msg = (resp.data && resp.data.error) || '授权失败，请刷新网页端二维码后重试';
              this.setData({ loading: false, error: msg });
            }
          },
          fail: () => {
            this.setData({
              loading: false,
              error: '无法连接服务端，请检查 app.js 中的 apiBase 地址'
            });
          }
        });
      },
      fail: () => {
        this.setData({ loading: false, error: '调用 wx.login 失败，请重试' });
      }
    });
  }
});
