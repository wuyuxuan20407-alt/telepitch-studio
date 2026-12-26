'use client'
import { useEffect, useRef, useState, type RefObject } from 'react'
import {
  Check,
  Expand,
  Image as ImageIcon,
  Minus,
  Plus,
  Scan,
  X,
  PanelsTopLeft,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import { themes, themeKeys, type Theme } from '@/lib/themes'

type Props = {
  theme: Theme
  picture: string
  draft?: string
  busy: string
  old: boolean
  onChange: (theme: Theme) => void
  stage: RefObject<HTMLDivElement | null>
}

function Artwork({ theme, picture }: { theme: Theme; picture: string }) {
  const selected = themes[theme]
  if (picture)
    return <img className="art" src={picture} alt={selected.name + '海报'} />
  return (
    <>
      <img className="art" src={selected.asset} alt={selected.name + '底图'} />
      <div className={'coverletter ' + theme}>
        <span>{selected.tag}</span>
        <strong>{selected.name}</strong>
        <small>{selected.caption}</small>
      </div>
    </>
  )
}

export default function Preview({
  theme,
  picture,
  draft,
  busy,
  old,
  onChange,
  stage,
}: Props) {
  const [zoom, setZoom] = useState(1)
  const [full, setFull] = useState(false)
  const [fitWidth, setFitWidth] = useState(0)
  const view = useRef<HTMLDivElement>(null)
  const modal = useRef<HTMLDialogElement>(null)
  const selected = themes[theme]
  const go = (offset: number) =>
    onChange(
      themeKeys[
        (themeKeys.indexOf(theme) + offset + themeKeys.length) %
          themeKeys.length
      ],
    )
  useEffect(() => {
    const el = view.current!
    const obs = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setFitWidth(Math.floor(Math.min(width - 44, ((height - 28) * 9) / 16)))
    })
    obs.observe(el)
    return () => obs.disconnect()
  }, [full])
  useEffect(() => {
    const node = view.current!
    node.scrollLeft = (node.scrollWidth - node.clientWidth) / 2
    node.scrollTop = 0
  }, [zoom, fitWidth, full])
  useEffect(() => {
    if (!full) return
    const dialog = modal.current!
    dialog.showModal()
    return () => dialog.close()
  }, [full])
  const controls = (
    <div className="zoomtools" role="group" aria-label="缩放工具">
      <button
        aria-label="缩小"
        title="缩小"
        disabled={zoom <= 0.75}
        onClick={() => setZoom(zoom - 0.25)}
      >
        <Minus />
      </button>
      <button
        className="ratio"
        title="恢复适合画布"
        aria-label="恢复适合画布"
        onClick={() => setZoom(1)}
      >
        {Math.round(zoom * 100)}%
      </button>
      <button
        aria-label="放大"
        title="放大"
        disabled={zoom >= 3}
        onClick={() => setZoom(zoom + 0.25)}
      >
        <Plus />
      </button>
      <span />
      <button aria-label="适合画布" title="适合画布" onClick={() => setZoom(1)}>
        <Scan />
      </button>
    </div>
  )
  const content = (
    <div className="viewport" ref={view} tabIndex={0} aria-label="海报画布">
      <div className="canvas-size">
        <button
          className="print"
          style={{ width: fitWidth ? fitWidth * zoom : undefined }}
          aria-label={full ? '切换放大比例' : '放大预览'}
          title={full ? '切换放大比例' : '放大预览'}
          disabled={old}
          onClick={() => {
            if (full) setZoom(zoom === 1 ? 1.75 : 1)
            else {
              setZoom(1)
              setFull(true)
            }
          }}
        >
          <Artwork theme={theme} picture={picture || draft || ''} />
          {!picture && draft && <span className="draftStamp">排版预览</span>}
        </button>
      </div>
    </div>
  )
  return (
    <>
      <div className="stage" ref={stage}>
        <div className="toolbar">
          <h2>
            <ImageIcon />
            {picture ? '海报预览' : draft ? '排版预览' : '模板预览'}
          </h2>
          <span className="resolution">1080 × 1920 px</span>
          <button
            className="expand"
            aria-label="全屏预览"
            title="全屏预览"
            disabled={old}
            onClick={() => {
              setZoom(1)
              setFull(true)
            }}
          >
            <Expand />
          </button>
        </div>
        {full ? <div /> : content}
        <div className="canvas-controls">{!full && controls}</div>
      </div>
      <aside aria-label="模板选择">
        <h2>
          <PanelsTopLeft />
          海报风格
        </h2>
        <div className="switcher" role="group" aria-label="海报模板">
          {themeKeys.map((key) => (
            <button
              key={key}
              aria-pressed={theme === key}
              disabled={!!busy || old}
              onClick={() => onChange(key)}
            >
              <span className="thumb">
                <img alt="" src={themes[key].asset} />
                {theme === key && (
                  <i>
                    <Check />
                  </i>
                )}
              </span>
              {themes[key].name}
            </button>
          ))}
        </div>
      </aside>
      {full && (
        <dialog
          className="full"
          aria-label="全屏预览"
          ref={modal}
          onCancel={() => {
            setZoom(1)
            setFull(false)
          }}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
            e.preventDefault()
            go(e.key === 'ArrowLeft' ? -1 : 1)
          }}
        >
          <div className="fullbar">
            <span>
              {selected.name} · {picture ? '海报预览' : '模板预览'}
            </span>
            <button
              aria-label="关闭预览"
              onClick={() => {
                setZoom(1)
                setFull(false)
              }}
            >
              <X />
            </button>
          </div>
          {content}
          <div className="canvas-controls">
            <button
              disabled={!!busy || old}
              className="round"
              aria-label="上一款"
              onClick={() => go(-1)}
            >
              <ChevronLeft />
            </button>
            {controls}
            <button
              disabled={!!busy || old}
              className="round"
              aria-label="下一款"
              onClick={() => go(1)}
            >
              <ChevronRight />
            </button>
          </div>
        </dialog>
      )}
    </>
  )
}
