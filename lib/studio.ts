import type { Material } from './work'
import type { Theme } from './themes'
export const layouts = ['editorial', 'center', 'split', 'cover'] as const
export const styles = [
  '智能推荐',
  '真实摄影',
  '手绘插画',
  '国潮中国风',
  '潮流涂鸦',
  '极简高级',
  '3D 立体',
  '复古胶片',
  '节日促销',
] as const
export type Layout = (typeof layouts)[number]
export type Brief = {
  prompt: string
  style: (typeof styles)[number]
  color: string
  layout: 'auto' | Layout
}
export type Direction = {
  scene: string
  title: string
  sub: string
  intro: string
  layout: Layout
  accent: string
}
export const initialBrief: Brief = {
  prompt: '',
  style: '智能推荐',
  color: '',
  layout: 'auto',
}
export type Piece = Material & {
  offer: string
  brief?: Brief
  scene?: string
  task?: string
  index?: number
  channel: string
  created: number
}
export type Summary = Pick<
  Piece,
  | 'version'
  | 'offer'
  | 'title'
  | 'date'
  | 'theme'
  | 'design'
  | 'created'
  | 'imageModel'
>
export type Shelf = { works: Summary[]; favorites: string[] }
export type StudioView = 'gallery' | 'free' | 'template' | 'work' | 'reuse'
export type StudioNav = {
  creative?: string
  view?: StudioView
  piece?: string
  theme?: Theme
}
export type Board = { id: string; directions: Direction[]; textModel: string }
export const layoutNames = {
  auto: '智能匹配',
  editorial: '杂志左排',
  center: '居中聚焦',
  split: '竖题留白',
  cover: '动感封面',
} as const
export type CreativeDraft = {
  batchIssued?: boolean
  board: Board
  offer: string
  job?: string
  index?: number
  channel: string
  format: string
  brief: Brief
  theme: Theme
  copy: string
  expires: number
  revision: number
}
