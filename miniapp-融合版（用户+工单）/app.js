// 单小程序双角色入口：用户走微信登录，工单人员走后台创建的手机号/密码账号。
const API_BASE = 'https://yihu.nnrike.ink/api/v1'

App({
  globalData: {
    apiBase: API_BASE,
    token: '',
    currentRole: 'user',
    userInfo: null,
    escortInfo: null,
    icons: {}
  },

  onLaunch() {
    const role = wx.getStorageSync('active_role') === 'escort' ? 'escort' : 'user'
    this.globalData.currentRole = role
    this.globalData.userInfo = wx.getStorageSync('user_info') || null
    this.globalData.escortInfo = wx.getStorageSync('escort_info') || null
    this.globalData.token = this.getToken(role)
    this.loadIcons()
  },

  getToken(role = this.globalData.currentRole) {
    return wx.getStorageSync(role === 'escort' ? 'escort_token' : 'user_token') || ''
  },

  setRole(role) {
    if (role !== 'user' && role !== 'escort') return
    this.globalData.currentRole = role
    this.globalData.token = this.getToken(role)
    wx.setStorageSync('active_role', role)
    this.loadIcons()
  },

  async loadIcons() {
    const client = this.globalData.currentRole === 'escort' ? 'escort' : 'user'
    const cacheKey = client === 'escort' ? 'escort_icons' : 'user_icons'
    try {
      const icons = await this.request({ url: `/icons?client=${client}`, noAuth: true })
      this.globalData.icons = icons
      wx.setStorageSync(cacheKey, icons)
      const pages = getCurrentPages()
      const current = pages[pages.length - 1]
      if (current && current.getTabBar && current.getTabBar()) current.getTabBar().updateIcons()
    } catch (e) {
      this.globalData.icons = wx.getStorageSync(cacheKey) || {}
    }
  },

  request(options) {
    const { url, method = 'GET', data = {}, header = {}, noAuth = false } = options
    const role = this.globalData.currentRole
    const token = noAuth ? '' : this.getToken(role)
    this.globalData.token = token
    return new Promise((resolve, reject) => {
      wx.request({
        url: url.startsWith('http') ? url : `${API_BASE}${url}`,
        method,
        data,
        header: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...header
        },
        success: (res) => {
          if (res.statusCode === 401 && !noAuth) {
            this.clearToken(role)
            if (role === 'escort') wx.reLaunch({ url: '/pages/login/login' })
            else wx.switchTab({ url: '/pages/index/index' })
            reject(new Error('登录已过期'))
            return
          }
          if (res.data && res.data.code === 0) {
            resolve(res.data.data)
          } else {
            const msg = (res.data && res.data.message) || '请求失败'
            wx.showToast({ title: msg, icon: 'none' })
            reject(new Error(msg))
          }
        },
        fail: (err) => {
          wx.showToast({ title: '网络错误', icon: 'none' })
          reject(err)
        }
      })
    })
  },

  async wxLogin() {
    return new Promise((resolve, reject) => {
      wx.login({
        success: async (loginRes) => {
          if (!loginRes.code) return reject(new Error('微信登录失败'))
          try {
            const data = await this.request({
              url: '/auth/login',
              method: 'POST',
              data: { code: loginRes.code },
              noAuth: true
            })
            if (data.user) {
              this.globalData.userInfo = data.user
              wx.setStorageSync('user_info', data.user)
            }
            this.setToken(data.token, 'user')
            this.setRole('user')
            resolve(data)
          } catch (e) { reject(e) }
        },
        fail: reject
      })
    })
  },

  async ensureLogin() {
    if (this.globalData.currentRole !== 'user') return false
    if (this.isLoggedIn()) return true
    try { await this.wxLogin(); return true } catch (e) { return false }
  },

  setToken(token, role = this.globalData.currentRole) {
    const key = role === 'escort' ? 'escort_token' : 'user_token'
    wx.setStorageSync(key, token)
    if (this.globalData.currentRole === role) this.globalData.token = token
  },

  activateEscort(result) {
    if (result && result.escort) {
      this.globalData.escortInfo = result.escort
      wx.setStorageSync('escort_info', result.escort)
    }
    this.setToken(result.token, 'escort')
    this.setRole('escort')
  },

  clearToken(role = this.globalData.currentRole) {
    if (role === 'escort') {
      wx.removeStorageSync('escort_token')
      wx.removeStorageSync('escort_info')
      this.globalData.escortInfo = null
    } else {
      wx.removeStorageSync('user_token')
      wx.removeStorageSync('user_info')
      this.globalData.userInfo = null
    }
    if (this.globalData.currentRole === role) this.globalData.token = ''
  },

  isLoggedIn() {
    return !!this.getToken(this.globalData.currentRole)
  },

  isRole(role) {
    return this.globalData.currentRole === role
  },

  goLogin() {
    wx.navigateTo({ url: '/pages/login/login' })
  }
})
