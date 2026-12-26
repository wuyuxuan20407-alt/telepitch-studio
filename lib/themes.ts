import type { Creative, Plan } from './shared'

export const themes = {
  campus: {
    name: '校园青春',
    asset: '/interview-demo/backgrounds/campus.jpg',
    tag: 'CAMPUS',
    caption: '夏日校园 · 手绘插画',
    title: '青春正当时',
    sub: '与新风景相遇，和老朋友保持联系',
    intro: '新学期，和好朋友保持联系。',
  },
  business: {
    name: '简约商务',
    asset: '/interview-demo/backgrounds/business.jpg',
    tag: 'BUSINESS',
    caption: '都市光影 · 建筑摄影',
    title: '连接每一程',
    sub: '从办公桌到家门口，保持联系',
    intro: '把日常联络需要的资费和权益整理好了。',
  },
  tech: {
    name: '科技活力',
    asset: '/interview-demo/backgrounds/tech.jpg',
    tag: 'TECH',
    caption: '光轨跃动 · 未来科技',
    title: '灵感来电',
    sub: '从此刻出发，探索数字新世界',
    intro: '分享灵感，也分享今天的套餐清单。',
  },
} as const
export type Theme = keyof typeof themes
export const themeKeys = Object.keys(themes) as Theme[]
export function isTheme(x: unknown): x is Theme {
  return typeof x === 'string' && Object.hasOwn(themes, x)
}
export function localWords(key: Theme, plan: Plan) {
  const { title, sub, intro } = themes[key]
  if (key === 'business' && plan.kind === '政企卡')
    return {
      title,
      sub: '从办公室到旅途，保持联系',
      intro: '合作单位的同事可以先核对办理资格和资费。',
    }
  if (key === 'campus' && plan.kind !== '校园卡')
    return { title: '出发正当时', sub, intro: '与老朋友保持联系。' }
  if (key === 'business' && plan.kind === '校园卡')
    return {
      title,
      sub: '从教室到实习路上，保持联系',
      intro: '整理了这份校园卡的资费和办理条件，供同学们参考。',
    }
  return { title, sub, intro }
}
// Only the original template owns the model-generated artwork and copy treatment.
export function forTheme(source: Creative, key: Theme, plan: Plan): Creative {
  if ((source.theme ?? 'campus') === key) return source
  const { title, sub } = localWords(key, plan)
  return { ...source, title, sub, bg: '', theme: key }
}
