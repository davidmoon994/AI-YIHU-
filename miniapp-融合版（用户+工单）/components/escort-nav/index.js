Component({
  properties: { current: { type: String, value: '' } },
  data: { isEscort: false },
  lifetimes: {
    attached() { this.setData({ isEscort: getApp().globalData.currentRole === 'escort' }) }
  },
  methods: {
    go(e) {
      const page = e.currentTarget.dataset.page
      if (page === this.data.current) return
      if (page === 'home') {
        wx.switchTab({ url: '/pages/home/home' })
        return
      }
      const url = `/pages/${page}/${page}`
      const stack = getCurrentPages()
      if (stack.length >= 10) wx.redirectTo({ url })
      else wx.navigateTo({ url })
    }
  }
})
