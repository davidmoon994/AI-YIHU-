const app = getApp()

Page({
  data: {
    activeTab: 'waiting',
    waitingOrders: [],
    currentOrders: [],
    loading: false
  },

  onShow() {
    if (!app.isRole('escort')) { wx.reLaunch({ url: '/pages/index/index' }); return }
    if (!app.isLoggedIn()) { wx.reLaunch({ url: '/pages/login/login' }); return }
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 1 })
    }
    if (app.isLoggedIn()) {
      this.loadOrders()
      this.startOrderPolling()
    }
    else app.goLogin()
  },

  onHide() { this.stopOrderPolling() },
  onUnload() { this.stopOrderPolling() },

  startOrderPolling() {
    this.stopOrderPolling()
    this._orderPollingTimer = setInterval(() => {
      if (app.isLoggedIn()) this.loadOrders()
      else this.stopOrderPolling()
    }, 15000)
  },

  stopOrderPolling() {
    if (this._orderPollingTimer) clearInterval(this._orderPollingTimer)
    this._orderPollingTimer = null
  },

  onPullDownRefresh() {
    this.loadOrders().then(() => wx.stopPullDownRefresh())
  },

  switchTab(e) {
    const tab = e.currentTarget.dataset.tab
    this.setData({ activeTab: tab })
  },

  async loadOrders() {
    if (!app.isLoggedIn() || this.data.loading) return
    this.setData({ loading: true })
    try {
      const [waiting, current] = await Promise.all([
        app.request({ url: '/escort/orders/waiting' }),
        app.request({ url: '/escort/orders/current' })
      ])

      const waitingWithDispatch = (waiting || []).map(order => ({
        ...order,
        dispatchRecordId: order.dispatch_record_id || order.dispatchRecordId || null,
        requirements: this.readRequirements(order.remark)
      }))

      this.setData({
        waitingOrders: waitingWithDispatch,
        currentOrders: current || []
      })
    } catch (e) {
      console.error('loadOrders error', e)
    } finally {
      this.setData({ loading: false })
    }
  },

  readRequirements(remark) {
    if (!remark) return []
    try {
      const detail = JSON.parse(remark)
      const values = detail.serviceDetails || {}
      const labels = {
        hospitalName: '医院', departmentName: '科室', serviceNeed: '需求', mobility: '行动情况',
        age: '年龄', careNeed: '照护需求', healthCondition: '身体情况', specialAttention: '注意事项',
        guardianInfo: '监护人', petType: '宠物', petAge: '宠物年龄', feedingHabit: '喂食与习性'
      }
      const requirements = Object.entries(values)
        .filter(([, value]) => value !== undefined && value !== null && String(value).trim())
        .map(([key, value]) => `${labels[key] || key}：${value}`)
      if (detail.userRemark) requirements.push(`补充说明：${detail.userRemark}`)
      return requirements
    } catch (e) {
      return []
    }
  },

  // 接单
  async acceptOrder(e) {
    if (app.isLoggedIn() == false) return
    const { id, recordid } = e.currentTarget.dataset
    if (!recordid) {
      wx.showToast({ title: '派单记录异常', icon: 'none' })
      return
    }

    wx.showModal({
      title: '确认接单',
      content: '确定接受此订单？',
      success: async (res) => {
        if (!res.confirm) return
        try {
          await app.request({
            url: '/escort/accept',
            method: 'POST',
            data: { dispatchRecordId: recordid }
          })
          wx.showToast({ title: '接单成功', icon: 'success' })
          this.loadOrders()
        } catch (e) {
          console.error('accept error', e)
        }
      }
    })
  },

  // 拒单
  async rejectOrder(e) {
    if (app.isLoggedIn() == false) return
    const { recordid } = e.currentTarget.dataset
    if (!recordid) return

    wx.showModal({
      title: '确认拒单',
      content: '拒绝后系统将重新派单给其他工单人员',
      success: async (res) => {
        if (!res.confirm) return
        try {
          await app.request({
            url: '/escort/reject',
            method: 'POST',
            data: { dispatchRecordId: recordid }
          })
          wx.showToast({ title: '已拒绝', icon: 'success' })
          this.loadOrders()
        } catch (e) {
          console.error('reject error', e)
        }
      }
    })
  },

  // 格式化服务类型
  formatServiceType(type) {
    const map = { medical_escort: '就医陪诊', elderly_care: '老人陪护', child_care: '儿童托管', childcare: '儿童托管', pet_care: '宠物托管', escort: '陪诊', register: '代挂号', pickup: '接送', planning: 'AI规划' }
    return map[type] || type
  }
})
