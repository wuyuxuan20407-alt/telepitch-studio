'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import Image from 'next/image'
import {
  ArrowRight,
  Heart,
  ImageOff,
  Images,
  LockKeyhole,
  Sparkles,
} from 'lucide-react'
import { compose } from '@/lib/draw'
import { themes, themeKeys, type Theme } from '@/lib/themes'
import { offerName, type Offer } from '@/lib/work'
import type { Piece, Summary } from '@/lib/studio'
import { Heading, Tabs, useWork } from './workspace'
import { DemoLink } from './demo-link'

const posters: Record<Theme, string> = {
  campus: '01-unicom-campus.png',
  business: '02-telecom-enterprise.png',
  tech: '03-mobile-data.png',
}
const tabs = ['推荐模板', '我的作品', '我的收藏']

function Favorite({ target, name }: { target: string; name: string }) {
  const { space, api, run } = useWork()
  const liked = space.shelf?.favorites.includes(target) ?? false
  const label = liked ? '取消收藏' : '收藏'
  return (
    <button
      className="galleryHeart"
      aria-pressed={liked}
      aria-label={label + name}
      title={label}
      onClick={() =>
        run(label, async () => {
          await api('favorite', { target, liked: !liked })
        })
      }
    >
      <Heart fill={liked ? 'currentColor' : 'none'} />
    </button>
  )
}

function TemplateCard({ theme }: { theme: Theme }) {
  const { nav, go } = useWork()
  const { name, caption } = themes[theme]
  const open = () => go({ ...nav, view: 'template', theme })
  return (
    <article className="galleryCard">
      <button
        className="galleryArt"
        data-tone={theme}
        onClick={open}
        aria-label={'使用' + name + '模板'}
      >
        <Image
          src={'/interview-demo/posters/' + posters[theme]}
          alt={name + '示例海报'}
          width={1080}
          height={1920}
          sizes="(max-width: 630px) 125px, (max-width: 1100px) 18vw, 255px"
        />
      </button>
      <div className="galleryInfo">
        <div className="galleryRow">
          <h3>{name}</h3>
          <Favorite target={theme} name={name} />
        </div>
        <div className="galleryRow">
          <small>{caption}</small>
          <button className="link" onClick={open}>
            使用模板 <ArrowRight />
          </button>
        </div>
      </div>
    </article>
  )
}

// Render on demand from the checked policy and the clean background. Keep only
// small canvases in the gallery, never a personal code or a downloadable file.
function Thumbnail({ version, offer }: { version: string; offer: Offer }) {
  const { api } = useWork()
  const ref = useRef<HTMLCanvasElement>(null)
  const [state, set] = useState<'loading' | 'failed' | 'ready'>('loading')
  const draw = useEffectEvent(
    async (canvas: HTMLCanvasElement, signal: AbortSignal) => {
      const piece = await api<Piece>('openWork', { id: offer.id, version })
      if (signal.aborted) return
      const image = new window.Image()
      image.src = await compose(offer.review.plan, piece)
      await image.decode()
      if (signal.aborted) return
      const ctx = canvas.getContext('2d')!
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      set('ready')
    },
  )
  useEffect(() => {
    const el = ref.current!
    const ctrl = new AbortController()
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting || ctrl.signal.aborted) return
        observer.disconnect()
        draw(el, ctrl.signal).catch(() => {
          if (!ctrl.signal.aborted) set('failed')
        })
      },
      { rootMargin: '100px' },
    )
    observer.observe(el)
    return () => {
      ctrl.abort()
      observer.disconnect()
    }
  }, [version, offer.id])
  return (
    <>
      <canvas width="450" height="800" ref={ref} data-state={state} />
      {state !== 'ready' && (
        <span className="galleryStatus">
          {state === 'failed' ? (
            <>
              <ImageOff /> 缩略图不可用，点击查看作品
            </>
          ) : (
            '正在载入…'
          )}
        </span>
      )}
    </>
  )
}

function WorkCard({ work }: { work: Summary }) {
  const { go, policies } = useWork()
  const { title, version, date, theme } = work
  const offer = policies.find((o) => o.id === work.offer)
  const open = () =>
    go({ page: 'studio', view: 'work', id: work.offer, piece: version })
  const reuse = () => go({ page: 'studio', view: 'reuse', piece: version })
  return (
    <article className="galleryCard">
      {offer ? (
        <button
          className="galleryArt"
          data-tone={theme}
          onClick={open}
          aria-label={'打开作品' + title}
        >
          <Thumbnail version={version} offer={offer} />
        </button>
      ) : (
        <div className="galleryArt">
          <span className="galleryStatus">
            <LockKeyhole />
            原政策已停用或过期
            <br />
            可更换套餐，复用设计
          </span>
        </div>
      )}
      <div className="galleryInfo">
        <div className="galleryRow">
          <h3>{offer ? <button onClick={open}>{title}</button> : title}</h3>
          <Favorite target={version} name={title} />
        </div>
        <small>
          {date}
          {offer && ' · ' + offerName(offer)}
        </small>
        <div className="galleryRow galleryActions">
          <button onClick={reuse}>更换套餐</button>
          {offer && (
            <button
              className="link"
              onClick={() =>
                go({
                  page: 'studio',
                  view: 'free',
                  id: offer.id,
                  piece: version,
                })
              }
            >
              再次创作 <ArrowRight />
            </button>
          )}
        </div>
      </div>
    </article>
  )
}

export function Gallery() {
  const { nav, go, space, job } = useWork()
  const { works, favorites } = space.shelf ?? { works: [], favorites: [] }
  const tab = nav.tab ?? 0
  const show = (index: number) => go({ ...nav, view: 'gallery', tab: index })
  const create = () =>
    go({
      page: 'studio',
      view: 'free',
      id: nav.id,
      job: nav.job,
      index: nav.index,
    })
  const templates = themeKeys.filter(
    (t) => tab === 0 || (tab === 2 && favorites.includes(t)),
  )
  const saved =
    tab === 0
      ? works.slice(0, 3)
      : tab === 2
        ? works.filter((w) => favorites.includes(w.version))
        : works
  return (
    <div className="gallery">
      <Heading title="创意工坊" caption={job?.goal.name}>
        <DemoLink />
        <button className="primary" onClick={create}>
          <Sparkles /> AI 自由创作
        </button>
      </Heading>
      <div className="galleryBar">
        <Tabs values={tabs} value={tab} onChange={show} />
        {templates.length > 0 && (
          <small>模板展示示例资费，制作时使用已确认的政策</small>
        )}
      </div>
      {templates.length > 0 && (
        <section className="galleryGrid" aria-label="海报模板">
          {templates.map((t) => (
            <TemplateCard key={t} theme={t} />
          ))}
        </section>
      )}
      {(tab === 0 || (templates.length > 0 && saved.length > 0)) && (
        <div className="spread gallerySubhead">
          <h2>{tab === 0 ? '最近创作' : '收藏的作品'}</h2>
          {tab === 0 && saved.length > 0 && (
            <button className="link" onClick={() => show(1)}>
              查看全部 <ArrowRight />
            </button>
          )}
        </div>
      )}
      {saved.length > 0 ? (
        <section className="galleryGrid" aria-label="已保存作品">
          {saved.map((w) => (
            <WorkCard key={w.version} work={w} />
          ))}
        </section>
      ) : tab === 0 ? (
        <div className="galleryRecent">
          <Images /> 暂无作品，选中海报并保存后会显示在这里。
        </div>
      ) : (
        !templates.length && (
          <div className="galleryEmpty">
            {tab === 2 ? <Heart /> : <Images />}
            <h2>{tab === 2 ? '还没有收藏' : '还没有保存作品'}</h2>
            <p>
              {tab === 2
                ? '点击模板或作品旁的爱心，方便下次找到它。'
                : '用模板制作海报，或在自由创作中选一张保存。'}
            </p>
            <button className="outline" onClick={() => show(0)}>
              浏览模板
            </button>
          </div>
        )
      )}
    </div>
  )
}
