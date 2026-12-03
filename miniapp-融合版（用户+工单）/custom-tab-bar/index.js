const API_BASE = 'https://yihu.nnrike.ink'

const USER_TABS = [
  { pagePath: '/pages/index/index', text: '首页', iconKey: 'user-home', emoji: '🏠', tab: true },
  { pagePath: '/pages/ai/ai', text: 'AI问诊', iconKey: 'user-ai', emoji: '🤖', tab: true },
  { pagePath: '/pages/service/service', text: '服务', iconKey: 'user-service', emoji: '📋', tab: true },
  { pagePath: '/pages/mine/mine', text: '我的', iconKey: 'user-mine', emoji: '👤', tab: true }
]

const ESCORT_TABS = [
  { pagePath: '/pages/home/home', text: '工作台', iconKey: 'escort-home', emoji: '🏠', tab: true },
  { pagePath: '/pages/order/order', text: '接单', iconKey: 'escort-order', emoji: '📋' },
  { pagePath: '/pages/task/task', text: '任务', iconKey: 'escort-task', emoji: '✅' },
  { pagePath: '/pages/wallet/wallet', text: '收入', iconKey: 'escort-wallet', emoji: '💰' }
]

Component({
  data: { selected: 0, list: USER_TABS },

  lifetimes: {
    attached() { this.refreshForRole() }
  },

  pageLifetimes: {
    show() { this.refreshForRole() }
  },

  methods: {
    refreshForRole() {
      const app = getApp()
      const escort = app.globalData.currentRole === 'escort'
      const list = escort ? ESCORT_TABS : USER_TABS
      const pages = getCurrentPages()
      const route = pages.length ? `/${pages[pages.length - 1].route}` : ''
      this.setData({ list, selected: Math.max(0, list.findIndex(item => item.pagePath === route)) })
      this.updateIcons()
    },

    switchTab(e) {
      const item = this.data.list[e.currentTarget.dataset.idx]
      if (!item) return
      if (item.tab) wx.switchTab({ url: item.pagePath })
      else wx.navigateTo({ url: item.pagePath })
    },

    updateIcons() {
      const icons = getApp().globalData.icons || {}
      this.setData({
        list: this.data.list.map(item => ({
          ...item,
          iconNormal: icons[item.iconKey + '-normal'] ? API_BASE + icons[item.iconKey + '-normal'] : '',
          iconActive: icons[item.iconKey + '-active'] ? API_BASE + icons[item.iconKey + '-active'] : ''
        }))
      })
    }
  }
})
