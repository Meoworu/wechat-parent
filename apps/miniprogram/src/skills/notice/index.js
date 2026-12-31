const draftNotice = require('./apis/draftNotice')
const skill = wx.modelContext.createSkill('skills/notice')
skill.registerAPI('draftNotice', draftNotice)
