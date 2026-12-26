'use client'
import {
  createContext,
  useContext,
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from 'react'
import type { AssistantContext } from '@/lib/assistant'
import type { Space, Offer, Job, Selection } from '@/lib/work'
import { stateOf, isPort } from '@/lib/work'
import { X } from 'lucide-react'
export type Page =
  | 'home'
  | 'library'
  | 'edit'
  | 'campaigns'
  | 'new'
  | 'review'
  | 'execute'
  | 'studio'
  | 'sales'
  | 'ledger'
export type Nav = import('../lib/studio').StudioNav & {
  page: Page
  id?: string
  ids?: string[]
  job?: string
  index?: number
  tab?: number
  previous?: string
  example?: boolean
}
const initial: Space = {
  offers: [],
  jobs: [],
  mode: '读取中',
  vision: '',
  now: 0,
}
const pendingKey = (id: string) => 'tp-retire-' + id
function broadcast() {
  const c = new BroadcastChannel('tp-changes')
  c.postMessage(true)
  c.close()
}
export function useController() {
  const [pending, setPending] = useState<string[]>([])
  const [baseSpace, setSpace] = useState(initial),
    [nav, setNav] = useState<Nav>({ page: 'home' }),
    [group, choose] = useState(0),
    [aside, setAside] = useState(false)
  const [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [now, tick] = useState(0)
  const [override, chooseModels] = useState<Selection>()
  const models = baseSpace.models
  const selected = override ?? models?.selected
  const space =
    selected && models
      ? {
          ...baseSpace,
          models: { ...models, selected },
          mode: selected.text === 'local' ? '本地规则' : '文本模型',
          vision:
            selected.vision === 'local'
              ? models.vision.find((v) => v.id === 'local')?.label ===
                '系统文字识别'
                ? '系统文字识别'
                : '未配置'
              : '视觉模型',
        }
      : baseSpace
  const lock = useRef(false),
    offset = useRef(0)
  function update(v: Space) {
    const locked: string[] = []
    for (const o of v.offers) {
      if (o.status === '已替代') localStorage.removeItem(pendingKey(o.id))
      else if (localStorage.getItem(pendingKey(o.id))) {
        locked.push(o.id)
        o.status = '已替代'
      }
    }
    setPending(locked)
    setSpace(v)
    offset.current = v.now - Date.now()
    tick(v.now)
  }
  async function refresh() {
    try {
      const r = await fetch('/api/workspace', { cache: 'no-store' })
      if (!r.ok) throw Error()
      update(await r.json())
    } catch {
      setError('本机服务连接失败，请刷新后重试。')
    }
  }
  useEffect(() => {
    const saved = localStorage.getItem('tp-audience')
    if (saved === '1') choose(1)
    // History contains references only. Re-resolve versions in the current workspace.
    function restore() {
      const entry = window.history.state?.telepitch
      if (!entry) return
      choose(entry.audience)
      localStorage.setItem('tp-audience', String(entry.audience))
      setNav(entry.view)
      setAside(false)
      setReplacing(undefined)
      setError('')
      void refresh()
    }
    if (window.history.state?.telepitch) restore()
    else {
      void refresh()
      window.history.replaceState(
        {
          telepitch: {
            view: { page: 'home' },
            audience: saved === '1' ? 1 : 0,
          },
        },
        '',
      )
    }
    window.addEventListener('popstate', restore)
    const channel = new BroadcastChannel('tp-changes')
    channel.onmessage = refresh
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', refresh)
    const timer = setInterval(() => tick(Date.now() + offset.current), 1000)
    return () => {
      channel.close()
      window.removeEventListener('popstate', restore)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pageshow', refresh)
      clearInterval(timer)
    }
  }, [])
  function go(next: Nav, audience = group) {
    if (!next.id && (next.page === 'studio' || next.page === 'sales')) {
      const chosen =
        audience === group &&
        !next.job &&
        policies.find((o) => o.id === (nav.id ?? job?.plan?.main))
      const preferred =
        chosen ||
        policies.find((o) =>
          audience ? isPort(o.review.plan) : o.review.plan.kind === '校园卡',
        )
      next = { ...next, id: (preferred ?? policies[0])?.id }
    }
    if (JSON.stringify(next) !== JSON.stringify(nav) || audience !== group) {
      window.history.pushState(
        { telepitch: { view: next, audience } },
        '',
        next.page === 'home' ? window.location.pathname : '#' + next.page,
      )
    }
    setNav(next)
    setError('')
    setAside(false)
    window.scrollTo(0, 0)
  }
  function switchGroup(g: number) {
    if (g === group) return
    localStorage.setItem('tp-audience', String(g))
    choose(g)
    go(
      { page: nav.page === 'sales' ? 'sales' : 'home', tab: g === 1 ? 1 : 0 },
      g,
    )
  }
  async function run(label: string, fn: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    setError('')
    setBusy(label)
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败，请重试。')
    } finally {
      lock.current = false
      setBusy('')
    }
  }
  async function api<T = boolean>(
    op: string,
    data: object = {},
    selection = selected,
  ): Promise<T> {
    if (
      op !== 'retire' &&
      'id' in data &&
      typeof data.id === 'string' &&
      localStorage.getItem(pendingKey(data.id))
    )
      throw Error('旧政策已锁定，请重试停用。')
    const r = await fetch('/api/workspace', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        op,
        ...data,
        models: selection,
        online: space.mode === '文本模型',
      }),
    })
    if (!r.headers.get('content-type')?.includes('application/json'))
      throw Error('服务不可用，请重试。')
    const body = await r.json()
    if (!r.ok) {
      await refresh()
      throw Error(body.error)
    }
    if (body.space) {
      update(body.space)
      broadcast()
    }
    return body.value
  }
  const policies = space.offers.filter((o) => stateOf(o, now) === '已确认')
  const jobs = space.jobs.filter((j) => j.goal.group === group)
  const find = (id?: string) => space.offers.find((o) => o.id === id)
  const job = jobs.find((j) => j.id === nav.job)
  const open = (o: Offer) => go({ page: 'edit', id: o.id })
  const [replacing, setReplacing] = useState<Offer>()
  function retire(o: Offer) {
    setReplacing(o)
  }
  function acceptRetire() {
    const o = replacing
    if (!o) return
    setReplacing(undefined)
    localStorage.setItem(pendingKey(o.id), '1')
    setPending((v) => [...v, o.id])
    broadcast()
    setSpace((v) => ({
      ...v,
      offers: v.offers.map((x) =>
        x.id === o.id ? { ...x, status: '已替代' } : x,
      ),
    }))
    go({ page: 'edit', previous: o.id })
    retryRetire(o.id)
  }
  function retryRetire(id: string) {
    run('停用旧版', async () => {
      await api('retire', { id })
    })
  }
  function visit(j: Job, index: number) {
    const a = j.plan!.actions[index]
    go({
      page: a.asset === '素材' ? 'studio' : 'sales',
      tab: a.asset === '须知' ? 2 : 0,
      id: j.plan!.main,
      job: j.id,
      index,
    })
  }
  return {
    pending,
    retryRetire,
    replacing,
    setReplacing,
    acceptRetire,
    space,
    chooseModels,
    nav,
    go,
    group,
    switchGroup,
    aside,
    setAside,
    now,
    busy,
    error,
    setError,
    api,
    run,
    policies,
    jobs,
    find,
    job,
    visit,
    open,
    retire,
  }
}
export const Context = createContext<ReturnType<typeof useController> | null>(
  null,
)
export const useWork = () => useContext(Context)!
export function Heading({
  title,
  children,
  caption,
}: {
  title: string
  children?: ReactNode
  caption?: ReactNode
}) {
  return (
    <div className="spread head">
      <div>
        {caption && <div className="caption">{caption}</div>}
        <h1>{title}</h1>
      </div>
      <div className="row">{children}</div>
    </div>
  )
}
export function Tabs({
  values,
  value,
  onChange,
}: {
  values: string[]
  value: number
  onChange: (index: number) => void
}) {
  return (
    <div className="tabs">
      {values.map((s, i) => (
        <button key={s} aria-pressed={value === i} onClick={() => onChange(i)}>
          {s}
        </button>
      ))}
    </div>
  )
}

// Live, non-persistent page selection. Never publish raw policy text or ledger rows.
export type PageSelection = Pick<
  AssistantContext,
  'ids' | 'goal' | 'demo' | 'scope'
> & { id?: string }
export const AssistantBindings = createContext<{
  setSelection: (next: PageSelection) => void
  setHomeSlot: (element: HTMLDivElement | null) => void
  demo: boolean
  chooseDemo: (next: boolean) => void
} | null>(null)
export const useAssistantBindings = () => useContext(AssistantBindings)!
export function useAssistantPage({
  ids,
  id,
  scope,
  goal,
  demo,
}: PageSelection) {
  const setSelection = useContext(AssistantBindings)?.setSelection
  useLayoutEffect(() => {
    setSelection?.({ ids, id, scope, goal, demo })
  }, [setSelection, ids, id, scope, goal, demo])
}
