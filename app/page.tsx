'use client'
import { useState } from 'react'
import { X, LoaderCircle } from 'lucide-react'
import { Context, useController, type Page } from './workspace'
import { offerName } from '@/lib/work'
import { NavBar } from './navigation'
import { Books } from './books'
import { Home } from './dashboard'
import { Modal } from './modal'
import { Library, Editor } from './policies'
import { Builder, Schedule, Brief } from './campaigns'
import { AssistantWorkspace } from './assistant'
import { Studio, Sales } from './materials'

const views: Record<Page, () => React.JSX.Element | null> = {
  home: Home,
  library: Library,
  edit: Editor,
  campaigns: Schedule,
  new: Builder,
  review: Brief,
  execute: Brief,
  studio: Studio,
  sales: Sales,
  ledger: Books,
}
export default function PageRoot() {
  const ctx = useController()
  const [compact, collapse] = useState(false)
  const { nav, space, busy, error, setError } = ctx
  const active =
    nav.page === 'edit'
      ? 'library'
      : ['new', 'review', 'execute'].includes(nav.page)
        ? 'campaigns'
        : nav.page
  const View = views[nav.page]
  return (
    <Context.Provider value={ctx}>
      <div className={'appShell' + (compact ? ' mini' : '')} inert={!!busy}>
        <NavBar active={active} compact={compact} collapse={collapse} />
        <div className="base">
          {ctx.pending.map((id) => (
            <div className="warn spread" key={id}>
              旧版已在本机锁定，待同步停用。
              <button className="outline" onClick={() => ctx.retryRetire(id)}>
                重试停用
              </button>
            </div>
          ))}
          {space.now ? (
            <AssistantWorkspace key={JSON.stringify([nav, ctx.group])}>
              <main data-page={nav.page}>
                <View />
              </main>
            </AssistantWorkspace>
          ) : (
            <p className="loading">正在打开本地工作区…</p>
          )}
        </div>
      </div>
      {ctx.replacing && (
        <Modal title="更新这款政策？" close={() => ctx.setReplacing(undefined)}>
          <p>
            「{offerName(ctx.replacing)}
            」的旧版将立即停用。相关推广会暂停，已下载的图片无法自动更新。
          </p>
          <div className="foot end">
            <button
              className="outline"
              onClick={() => ctx.setReplacing(undefined)}
            >
              取消
            </button>
            <button className="primary" onClick={ctx.acceptRetire}>
              停用并更新
            </button>
          </div>
        </Modal>
      )}
      {busy ? (
        <div className="toast" role="status">
          <LoaderCircle className="spin" />
          {busy}
        </div>
      ) : error ? (
        <div className="toast" role="alert">
          {error}
          <button aria-label="关闭提示" onClick={() => setError('')}>
            <X />
          </button>
        </div>
      ) : null}
    </Context.Provider>
  )
}
