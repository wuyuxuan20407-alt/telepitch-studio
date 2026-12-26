import { readFileSync } from 'node:fs'
import { parse } from 'dotenv'
import type { Selection } from './work'

export type ModelEvent = {
  step: string
  model: string
  duration: number
  status: string
  input?: number
  cached?: number
  output?: number
  total?: number
  images?: number
}
export type Observer = (event: ModelEvent) => void

// Only these IDs can cross the browser boundary. Provider credentials always
// travel with their own origin, never with a URL from a client or custom mode.
export function config(selection: Partial<Selection> = {}, observe?: Observer) {
  let file: Record<string, string> = {}
  try {
    file = parse(readFileSync('.env.local'))
  } catch {}
  const get = (k: string) => (file[k] ?? process.env[k] ?? '').trim()
  const service = (k: string) => ({
    base: get(k + '_BASE_URL'),
    key: get(k + '_API_KEY'),
    model: get(k + '_MODEL'),
  })
  const ds = { base: 'https://api.deepseek.com', key: get('DEEPSEEK_API_KEY') }
  const mm = { base: 'https://api.minimax.cn/v1', key: get('MINIMAX_API_KEY') }
  const ali = {
    base: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    key: get('DASHSCOPE_API_KEY'),
  }
  const art = { ...ali, base: 'https://dashscope.aliyuncs.com/api/v1' }
  const local = { base: '', key: '', model: '' }
  const text = {
    local,
    custom: service('LLM'),
    deepseek: { ...ds, model: get('DEEPSEEK_MODEL') || 'deepseek-v4-pro' },
    minimax: { ...mm, model: get('MINIMAX_MODEL') || 'MiniMax-M4' },
    qwen: { ...ali, model: get('QWEN_MODEL') || 'qwen4-max' },
  }
  const vision = {
    local,
    custom: service('VISION'),
    qwen: { ...ali, model: get('QWEN_VISION_MODEL') || 'qwen3-vl-plus' },
    deepseek: {
      ...ds,
      model: get('DEEPSEEK_VISION_MODEL') || 'deepseek-flash',
    },
    minimax: { ...mm, model: get('MINIMAX_VISION_MODEL') || 'MiniMax-M4' },
  }
  const image = {
    local,
    custom: service('IMAGE'),
    qwen: { ...art, model: get('QWEN_IMAGE_MODEL') || 'qwen-image-3.0-pro' },
    wan: { ...art, model: get('WAN_IMAGE_MODEL') || 'wan2.7-image-pro' },
    minimax: { ...mm, model: get('MINIMAX_IMAGE_MODEL') || 'MiniMax-H3-Image' },
  }
  const protocol = get('IMAGE_PROVIDER') || 'local'
  const defaults = {
    text:
      get('LLM_PROVIDER') ||
      (Object.values(text.custom).some(Boolean) ? 'custom' : 'local'),
    vision:
      get('VISION_PROVIDER') ||
      (Object.values(vision.custom).some(Boolean) ? 'custom' : 'local'),
    image: get('IMAGE_PRESET') || (protocol === 'local' ? 'local' : 'custom'),
  }
  const selected = { ...defaults, ...selection }
  function pick<T extends Record<string, typeof local>>(
    choices: T,
    id: string,
  ) {
    if (!Object.hasOwn(choices, id))
      throw Error('模型配置不支持，请检查后刷新。')
    return choices[id]
  }
  const llm = pick(text, selected.text)
  const provider =
    selected.image === 'custom'
      ? protocol
      : selected.image === 'local'
        ? 'local'
        : selected.image === 'minimax'
          ? 'minimax'
          : 'dashscope'
  function options(choices: Record<string, typeof local>, fallback: string) {
    return Object.entries(choices)
      .filter(
        ([id, c]) =>
          id === 'local' ||
          (id === 'custom' ? Object.values(c).some(Boolean) : !!c.key),
      )
      .map(([id, c]) => ({
        id,
        label: id === 'local' ? fallback : c.model || '自定义配置未完成',
      }))
  }
  const models = {
    selected,
    text: options(text, '本地规则'),
    vision: options(
      vision,
      process.platform === 'darwin' ? '系统文字识别' : '手动录入',
    ),
    image: options(image, '本地预设'),
  }
  return {
    llm,
    online: selected.text !== 'local',
    image: pick(image, selected.image),
    vision: pick(vision, selected.vision),
    provider,
    size: get('IMAGE_SIZE') || '720x1280',
    models,
    observe,
  }
}
export type Config = ReturnType<typeof config>
