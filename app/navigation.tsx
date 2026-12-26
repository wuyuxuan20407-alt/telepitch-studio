'use client'
import { useEffect, useState } from 'react'
import {
  PanelLeft,
  PanelRight,
  Search,
  GraduationCap,
  Users,
  Plus,
  FolderOpen,
  ArrowUpRight,
  LayoutDashboard,
  Layers3,
  CalendarDays,
  Images,
  MessagesSquare,
  ChartNoAxesColumn,
  CircleHelp,
  HardDrive,
  SlidersHorizontal,
  ChevronDown,
  Menu,
  Megaphone,
  Command,
} from 'lucide-react'
import { useWork, type Nav, type Page } from './workspace'
import { audiences, offerName, stateOf } from '@/lib/work'
import { priceText } from '@/lib/shared'
import { jobLink, Sim } from './dashboard'
import { Modal } from './modal'

const menus = [
  { name: '营销工作台', icon: LayoutDashboard, page: 'home' },
  { name: '政策库', icon: Layers3, page: 'library' },
  { name: '营销策划', icon: CalendarDays, page: 'campaigns' },
  { name: '创意工坊', icon: Images, page: 'studio' },
  { name: '售前助手', icon: MessagesSquare, page: 'sales' },
  { name: '销量与佣金', icon: ChartNoAxesColumn, page: 'ledger' },
] as const
function SearchBox({ close }: { close: () => void }) {
  const { jobs, space, now, go } = useWork()
  const [q, set] = useState('')
  const term = q.trim().toLowerCase()
  const match = (s: string) => s.toLowerCase().includes(term)
  const offers = space.offers.filter(
    (o) =>
      stateOf(o, now) === '已确认' &&
      match(offerName(o) + o.vendor + priceText(o.review.plan)),
  )
  const results = jobs.filter((j) =>
    match(j.goal.name + j.goal.channels.join('') + j.goal.city),
  )
  function jump(v: Nav) {
    close()
    go(v)
  }
  return (
    <Modal title="搜索工作区" close={close}>
      <div className="row findInput">
        <Search />
        <input
          autoFocus
          value={q}
          placeholder="搜索套餐、上游、任务或渠道"
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              if (results.length) jump(jobLink(results[0]))
              else if (offers.length) jump({ page: 'edit', id: offers[0].id })
            }
          }}
        />
      </div>
      <div className="hits">
        {results.length > 0 && <small>当前客群的任务</small>}
        {results.map((j) => (
          <button key={j.id} onClick={() => jump(jobLink(j))}>
            <Megaphone />
            {j.goal.name || '未命名任务'}
            <small>{j.goal.start}</small>
            <ArrowUpRight />
          </button>
        ))}
        {offers.length > 0 && <small>可用政策</small>}
        {offers.map((o) => (
          <button key={o.id} onClick={() => jump({ page: 'edit', id: o.id })}>
            <Sim offer={o} />
            {offerName(o)}
            <small>
              {o.vendor} · V{o.revision}
            </small>
            <ArrowUpRight />
          </button>
        ))}
        {!results.length && !offers.length && (
          <div className="quiet">
            <FolderOpen />
            {term
              ? '没有匹配的记录，换个关键词试试'
              : '工作区还没有可用政策或推广任务'}
          </div>
        )}
      </div>
    </Modal>
  )
}
function Help({ close }: { close: () => void }) {
  const { group, go, space } = useWork()
  return (
    <Modal title="工作区指南" close={close}>
      <div className="guide">
        <b>01　核对政策</b>
        <p>
          把群通知或电话要点粘贴到政策库，也可以上传一张政策截图。每次最多五款，补齐信息后逐款确认。
        </p>
        <b>02　安排推广</b>
        <p>
          在政策库勾选套餐，创建 3 天或 7
          天任务。客群只影响当前视图与建议，你可以随时切换。
        </p>
        <b>03　准备物料与答疑</b>
        <p>
          从日程进入创意工坊，选用模板或用 AI
          自由创作生成四张候选海报。放大核对后保存喜欢的作品。更新政策后可以保留背景，改用新套餐重新制作。
        </p>
        <small>
          <HardDrive /> 政策与任务保存在本机。当前使用{space.mode}，截图识别
          {space.vision === '未配置' ? '未配置' : '使用' + space.vision}。
        </small>
      </div>
      <div className="foot end">
        <button
          className="outline"
          onClick={() => {
            close()
            go({ page: 'edit', example: true })
          }}
        >
          试用{group ? '携转' : '电话'}示例
        </button>
        <button
          className="primary"
          onClick={() => {
            close()
            go({ page: 'edit' })
          }}
        >
          录入政策
        </button>
      </div>
    </Modal>
  )
}
function ModelSettings({ close }: { close: () => void }) {
  const { space, chooseModels } = useWork()
  const options = space.models!
  const [draft, setDraft] = useState(options.selected)
  const rows = [
    ['text', '政策解析、营销助手、策划、文案、议价与计划调整'],
    ['vision', '政策截图识别'],
    ['image', '海报底图'],
  ] as const
  return (
    <Modal title="模型设置" close={close}>
      <div className="modelSettings">
        {rows.map(([field, label]) => (
          <label key={field}>
            {label}
            <select
              value={draft[field]}
              onChange={(e) => setDraft({ ...draft, [field]: e.target.value })}
            >
              {options[field].map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        ))}
        <small>
          在线助手会发送你的问题和必要的业务信息，请勿输入个人信息。在线解析会发送政策原文，在线识别会发送截图。议价会发送汇总单量与目标，调整计划会发送反馈原文与关联单量，请先脱敏。生图只发送场景描述，个人微信码始终留在本机。
        </small>
        <small>
          仅本页生效，刷新恢复服务端配置。切换不扣费，提交后按所选服务计费。模板生图失败会改用预设。自由创作在页面内选择在线生图模型，失败只提示重试。
        </small>
      </div>
      <div className="foot end">
        <button
          className="outline"
          onClick={() => {
            chooseModels(undefined)
            close()
          }}
        >
          恢复默认
        </button>
        <button
          className="primary"
          disabled={rows.some(
            ([k]) => !options[k].some((v) => v.id === draft[k]),
          )}
          onClick={() => {
            chooseModels(draft)
            close()
          }}
        >
          应用设置
        </button>
      </div>
    </Modal>
  )
}
export function NavBar({
  active,
  compact,
  collapse,
}: {
  active: Page
  compact: boolean
  collapse: (v: boolean) => void
}) {
  const {
    group,
    go,
    nav,
    switchGroup,
    aside,
    setAside,
    jobs,
    space,
    now,
    busy,
  } = useWork()
  const [popup, show] = useState<
    'search' | 'help' | 'menu' | 'profile' | 'models'
  >()
  const [name, setName] = useState('小林')
  const [draft, type] = useState(name)
  const close = () => show(undefined)
  const pending = space.offers.filter((o) =>
    ['待核对', '需复核'].includes(stateOf(o, now)),
  ).length
  useEffect(() => {
    const profile = localStorage.getItem('tp-display')
    if (profile) setName(profile)
  }, [])
  useEffect(() => {
    close()
  }, [nav])
  useEffect(() => {
    document.title =
      (menus.find((m) => m.page === active)?.name || '营销工作台') +
      ' · 通销智绘'
  }, [active])
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (busy || document.querySelector('dialog[open]')) return
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        show('search')
      }
      if (e.key === 'Escape' && aside) setAside(false)
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [busy, aside, setAside])
  const profile = (
    <button
      className="profile"
      onClick={() => {
        type(name)
        show('profile')
      }}
      title="个人工作区"
    >
      <strong>{Array.from(name).at(-1)}</strong>
      <span>
        {name}
        <small>个人工作区</small>
      </span>
      <ChevronDown />
    </button>
  )
  const logo = (
    <button
      className="brand"
      aria-label="通销智绘"
      onClick={() => go({ page: 'home' })}
    >
      <svg viewBox="0 0 40 40" aria-hidden>
        <path
          fill="#4777ff"
          d="M3 12 13 2h19q6 0 6 6v24q0 6-6 6H8q-6 0-6-6V15z"
        />
        <path d="M3 12 13 2v7q0 4-4 4H3" fill="#a8ccff" />
        <path d="M10 29v-7h4v7zm8 0V17h4v12zm8 0V11h4v18z" fill="white" />
      </svg>
      <span>通销智绘</span>
    </button>
  )
  const links = (
    <div className="links">
      {menus.map(({ page, icon: Icon, name }) => (
        <button
          title={name}
          key={page}
          aria-label={name}
          aria-current={active === page ? 'page' : undefined}
          onClick={() => go({ page })}
        >
          <Icon />
          <span>{name}</span>
          {page === 'library' && !!pending && <em>{pending}</em>}
        </button>
      ))}
    </div>
  )
  const help = (
    <>
      <button
        className="guideLink"
        disabled={!!busy || !space.models}
        title="模型设置"
        onClick={() => show('models')}
      >
        <SlidersHorizontal />
        <span>模型设置</span>
      </button>
      <button
        className="guideLink"
        title="使用帮助"
        onClick={() => show('help')}
      >
        <CircleHelp />
        <span>使用帮助</span>
      </button>
    </>
  )
  return (
    <>
      <nav className="rail">
        {logo}
        {links}
        <div className="recents">
          <small>最近任务</small>
          {jobs.slice(0, 4).map((j) => (
            <button
              className={nav.job === j.id ? 'chosen' : ''}
              key={j.id}
              onClick={() => go(jobLink(j))}
            >
              <i className={j.active ? 'live' : ''} />
              <span>{j.goal.name || '未命名任务'}</span>
            </button>
          ))}
          {!jobs.length && (
            <button onClick={() => go({ page: 'new' })}>
              <Plus />
              新建营销任务
            </button>
          )}
        </div>
        <div className="railFoot">
          {help}
          {profile}
        </div>
      </nav>
      <header className="topbar">
        <div className="row">
          <button
            className="collapse"
            aria-label={compact ? '展开导航' : '收起导航'}
            onClick={() => collapse(!compact)}
          >
            <PanelLeft />
          </button>
          <button
            className="mobileMenu"
            aria-label="打开导航"
            onClick={() => show('menu')}
          >
            <Menu />
          </button>
          <div className="seg">
            {audiences.map((s, i) => (
              <button
                key={i}
                aria-pressed={group === i}
                onClick={() => switchGroup(i)}
              >
                {i ? <Users /> : <GraduationCap />}
                {s}
              </button>
            ))}
          </div>
        </div>
        <div className="row">
          <button
            className="finder"
            aria-label="搜索工作区"
            onClick={() => show('search')}
          >
            <Search />
            <span>搜索政策、任务</span>
            <kbd>
              <Command /> K
            </kbd>
          </button>
          <button
            className="assistantToggle"
            aria-label="侧栏助手"
            aria-expanded={aside}
            onClick={() => setAside(!aside)}
          >
            <PanelRight />
            <span>侧栏助手</span>
          </button>
        </div>
      </header>
      {popup === 'menu' && (
        <Modal title="通销智绘" close={close}>
          <div className="mobileNav">
            {links}
            {help}
            {profile}
          </div>
        </Modal>
      )}
      {popup === 'models' && space.models && <ModelSettings close={close} />}
      {popup === 'search' && <SearchBox close={close} />}
      {popup === 'help' && <Help close={close} />}
      {popup === 'profile' && (
        <Modal title="个人工作区" close={close}>
          <label>
            显示名称
            <input
              maxLength={16}
              value={draft}
              onChange={(e) => type(e.target.value)}
            />
          </label>
          <small>仅保存在当前浏览器，切换推广客群不会改变身份。</small>
          <div className="foot end">
            <button className="outline" onClick={close}>
              取消
            </button>
            <button
              className="primary"
              disabled={!draft.trim()}
              onClick={() => {
                localStorage.setItem('tp-display', draft.trim())
                setName(draft.trim())
                close()
              }}
            >
              保存
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
