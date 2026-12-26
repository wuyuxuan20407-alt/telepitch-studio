'use client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  Heart,
  QrCode,
  Save,
  X,
  ZoomIn,
} from 'lucide-react'
import { Heading, Tabs, useWork, useAssistantPage } from './workspace'
import type { CreativeSource } from './assistant-creative'
import { formats, offerName, type Offer } from '@/lib/work'
import { layoutNames, type Piece } from '@/lib/studio'
import { themes } from '@/lib/themes'
import { reminder } from '@/lib/shared'
import { compose } from '@/lib/draw'
import { replaceCode, type PersonalOverlay } from '@/lib/studio-client'

export function ArtDialog({
  title,
  children,
  close,
}: {
  title: string
  children: ReactNode
  close: () => void
}) {
  const modal = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = modal.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      className="artDialog"
      ref={modal}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === modal.current) close()
      }}
      aria-label={title}
    >
      <div>
        <div className="spread artDialogTitle">
          <h2>{title}</h2>
          <button aria-label="关闭预览" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Back({ works = false }: { works?: boolean }) {
  const { go, nav } = useWork()
  return (
    <button
      className="link"
      onClick={() =>
        go({
          page: 'studio',
          view: 'gallery',
          tab: works ? 1 : 0,
          id: nav.id,
          job: nav.job,
          index: nav.index,
        })
      }
    >
      <ArrowLeft />
      {works ? '我的作品' : '创意工坊'}
    </button>
  )
}
export function PieceView({
  piece: m,
  o,
  initial = '',
  continueWith,
  source,
}: {
  piece: Piece
  o: Offer
  initial?: string
  continueWith?: () => void
  source?: CreativeSource
}) {
  const { api, space, go } = useWork()
  const [clean, showClean] = useState(initial),
    [zoom, enlarge] = useState(false)
  const [note, say] = useState(''),
    [err, fail] = useState(''),
    [busy, wait] = useState('')
  const [channel, choose] = useState(Math.max(0, formats.indexOf(m.channel)))
  const [overlay, setOverlay] = useState<PersonalOverlay>()
  const pending = overlay?.pending
  const src = overlay?.png ?? clean
  const file = useRef<HTMLInputElement>(null),
    locker = useRef(false)
  const saved = !!space.shelf?.works.some((w) => w.version === m.version)
  const liked = space.shelf?.favorites.includes(m.version)
  const [approved, check] = useState(!m.bg || saved)
  const id = o.id,
    version = m.version
  const verify = source?.verify ?? (() => api('verify', { id }))
  useEffect(() => {
    if (initial) return
    let stop = false
    compose(o.review.plan, m)
      .then((url) => {
        if (!stop) showClean(url)
      })
      .catch((e) => {
        if (!stop) fail(e.message)
      })
    return () => {
      stop = true
    }
  }, [m, initial])
  async function perform(label: string, fn: () => Promise<void>) {
    if (locker.current) return
    locker.current = true
    wait(label)
    say('')
    fail('')
    try {
      await fn()
    } catch (e) {
      fail(e instanceof Error ? e.message : '操作失败，请重试。')
    } finally {
      locker.current = false
      wait('')
    }
  }
  const blocked = !!busy || !src || !!pending || !approved
  return (
    <div className="pieceView">
      <div className={'pieceImage' + (zoom ? ' isZoomed' : '')}>
        {src ? (
          <button
            onClick={() => enlarge(!zoom)}
            aria-label={zoom ? '缩小海报' : '放大海报'}
          >
            <img alt={m.title + '海报'} src={src} />
            <span>
              <ZoomIn />
              {zoom ? '适合画面' : '放大查看'}
            </span>
          </button>
        ) : (
          <p>正在排版…</p>
        )}
      </div>
      <div className="pieceInfo">
        <div className="spread">
          <h2>{m.title}</h2>
          {saved && (
            <button
              disabled={!!busy}
              onClick={() =>
                perform('更新收藏', async () => {
                  await api('favorite', { target: version, liked: !liked })
                })
              }
            >
              <Heart fill={liked ? 'currentColor' : 'none'} />
              {liked ? '已收藏' : '收藏'}
            </button>
          )}
        </div>
        <p>
          {offerName(o)} · V{o.revision}
          {o.demo ? ' · 示例' : ''}
        </p>
        <small>
          {m.design
            ? layoutNames[m.design.layout]
            : themes[m.theme || 'campus'].name}{' '}
          · {m.imageModel} · {m.date}
        </small>
        {m.scene && (
          <details>
            <summary>查看画面描述</summary>
            <p>{m.scene}</p>
          </details>
        )}
        {!saved && m.bg && (
          <label className="artCheckBox">
            <input
              type="checkbox"
              checked={approved}
              disabled={!!busy}
              onChange={(e) => check(e.target.checked)}
            />
            已核对底图无字、无遮挡，人物手臂和手指自然，资费和条件正确
          </label>
        )}
        <div className="row pieceActions">
          {!saved ? (
            <button
              className="primary"
              disabled={blocked}
              onClick={() =>
                perform('正在保存', async () => {
                  if (source) await source.verify()
                  await api('saveWork', {
                    id,
                    version,
                    approved,
                    board: source?.draft.board.id,
                  })
                  say(
                    m.task
                      ? '已保存至「我的作品」并关联任务，未保存个人码。'
                      : '已保存至「我的作品」，未保存个人码。',
                  )
                })
              }
            >
              <Save />
              保存作品
            </button>
          ) : (
            <span className="savedTag">
              <Check />
              已保存
            </span>
          )}
          <button
            disabled={blocked}
            className={saved ? 'primary' : 'outline'}
            onClick={() =>
              perform('校验政策', async () => {
                await verify()
                const link = document.createElement('a')
                link.href = src
                link.download = m.title + '-' + m.date + '.png'
                link.click()
                say('已发起下载。' + reminder)
              })
            }
          >
            <Download />
            下载 PNG
          </button>
          {continueWith ? (
            <button className="link" onClick={continueWith}>
              基于此方案再创作
            </button>
          ) : (
            saved &&
            !source && (
              <button
                className="link"
                onClick={() =>
                  go({ page: 'studio', view: 'free', piece: version, id })
                }
              >
                再次创作
              </button>
            )
          )}
        </div>
        {(busy || note || err) && (
          <div
            role={err ? 'alert' : 'status'}
            className={err ? 'warn' : 'hint'}
          >
            {busy || err || note}
          </div>
        )}
        <div className="pieceCode">
          <input
            type="file"
            hidden
            ref={file}
            accept="image/jpeg,image/png"
            onChange={(e) => {
              const f = e.currentTarget.files?.[0]
              e.currentTarget.value = ''
              if (f)
                void perform('检查个人码', () => replaceCode(f, setOverlay))
            }}
          />
          <div className="row">
            <button
              disabled={!!busy || !src}
              onClick={() => file.current?.click()}
            >
              <QrCode />
              {overlay ? '替换本人微信码' : '添加本人微信码'}
            </button>
            {overlay && (
              <button
                className="link"
                disabled={!!busy}
                onClick={() => {
                  setOverlay(undefined)
                  fail('')
                  say('已恢复无码海报。')
                }}
              >
                清除
              </button>
            )}
          </div>
          {pending && (
            <div className="row">
              <img width={86} src={pending.toDataURL()} alt="待确认的个人码" />
              <button
                disabled={!!busy}
                className="link"
                onClick={() =>
                  perform('合成个人码', async () => {
                    setOverlay({
                      png: await compose(o.review.plan, m, pending),
                    })
                  })
                }
              >
                确认是本人微信个人码并贴入
              </button>
            </div>
          )}
          <small>
            个人加好友码仅在浏览器内合成，保存作品不含码。导出后请用微信实扫核对。
          </small>
        </div>
        <div className="spread">
          <h3>渠道文案</h3>
          <button
            className="link"
            disabled={!!busy}
            onClick={() =>
              perform('核对政策', async () => {
                await verify()
                await navigator.clipboard.writeText(m.copies[channel])
                say('文案已复制。')
              })
            }
          >
            <Copy />
            复制文案
          </button>
        </div>
        <Tabs values={formats} value={channel} onChange={choose} />
        <div className="copy">{m.copies[channel]}</div>
        <small>{reminder}</small>
      </div>
    </div>
  )
}
export function SavedWork({ o }: { o: Offer }) {
  const { nav, api, go, space, policies, run, retire } = useWork()
  const version = nav.piece!
  const item = space.shelf?.works.find((x) => x.version === version)
  const reuse = nav.view === 'reuse'
  const [work, set] = useState<Piece>(),
    [err, fail] = useState('')
  const [id, pick] = useState(
    () => policies.find((p) => p.id !== item?.offer)?.id || o.id,
  )
  useAssistantPage({ id: reuse ? id : o.id })
  const target = policies.find((p) => p.id === id)
  useEffect(() => {
    if (reuse || !item) return
    let cancel = false
    api<Piece>('openWork', { version, id: o.id })
      .then((w) => {
        if (!cancel) set(w)
      })
      .catch((e) => {
        if (!cancel) fail(e.message)
      })
    return () => {
      cancel = true
    }
  }, [version, o.id, reuse])
  const active = work && policies.find((p) => p.id === work.offer)
  return (
    <>
      <Heading caption={<Back works />} title={reuse ? '更换套餐' : '作品详情'}>
        {!reuse && item && (
          <>
            <button
              className="outline"
              onClick={() =>
                go({ page: 'studio', view: 'reuse', piece: version })
              }
            >
              更换套餐
            </button>
            <button className="outline" onClick={() => retire(o)}>
              更新政策
            </button>
          </>
        )}
      </Heading>
      {!item ? (
        <p className="warn">找不到原作品。</p>
      ) : (
        reuse && (
          <div className="row selects">
            <span>沿用「{item.title}」的背景与排版</span>
            <select
              aria-label="更换套餐"
              value={target?.id || ''}
              onChange={(e) => {
                pick(e.target.value)
                set(undefined)
              }}
            >
              <option value="" disabled>
                请选择已确认政策
              </option>
              {policies.map((p) => (
                <option value={p.id} key={p.id}>
                  {offerName(p)} · {p.vendor} · V{p.revision}
                  {p.demo ? ' · 示例' : ''}
                </option>
              ))}
            </select>
            <button
              className="primary"
              disabled={!target}
              onClick={() =>
                run('重新绑定资费与文案', async () => {
                  const result = await api<Piece>('reuseWork', { id, version })
                  set(result)
                })
              }
            >
              生成新版
            </button>
            <small>{space.mode} · 不重新生图，保存为独立作品</small>
          </div>
        )
      )}
      {err && <p className="warn">{err}</p>}
      {work && active && (
        <PieceView key={work.version} piece={work} o={active} />
      )}
      {work && !active && <p className="warn">政策已失效，请选择可用套餐。</p>}
      {!work && item && !reuse && !err && <p>正在打开作品…</p>}
    </>
  )
}
