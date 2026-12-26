'use client'
import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Expand,
  Images,
  LoaderCircle,
  RefreshCw,
  Save,
  Sparkles,
  WandSparkles,
} from 'lucide-react'
import { compose } from '@/lib/draw'
import { renderTile, type Tile } from '@/lib/studio-client'
import {
  initialBrief,
  layoutNames,
  layouts,
  styles,
  type Board,
  type Brief,
  type Piece,
} from '@/lib/studio'
import { formatOf, formats, offerName, type Offer } from '@/lib/work'
import { ArtDialog, Back, PieceView } from './piece'
import {
  Directions,
  DraftTime,
  type CreativeSource,
} from './assistant-creative'
import { themes } from '@/lib/themes'
import { Modal } from './modal'
import { Heading, useWork } from './workspace'

const colors = [
  ['自动', ''],
  ['宝蓝', '#2454C5'],
  ['青绿', '#007D6C'],
  ['橙红', '#E1532B'],
  ['朱红', '#BB2436'],
  ['暖金', '#BE8832'],
  ['紫罗兰', '#7352BC'],
  ['墨黑', '#20293D'],
]
const blankTiles = (): Tile[] => layouts.map(() => ({ status: 'queued' }))
const message = (e: unknown) =>
  e instanceof Error ? e.message : '未收到结果，请重试。'
const number = (i: number) => String(i + 1).padStart(2, '0')

type ArtRequest = { model: string; label: string; slot?: number }

export function FreeStudio({
  o,
  source,
}: {
  o: Offer
  source?: CreativeSource
}) {
  const { space, api, policies, nav, job, go, group, retire } = useWork()
  const models = space.models!
  const providers = models.image.filter((v) => v.id !== 'local')
  const [provider, pick] = useState('')
  const model =
    (providers.some((v) => v.id === provider) && provider) ||
    (models.selected.image !== 'local'
      ? models.selected.image
      : providers[0]?.id)
  const image = providers.find((v) => v.id === model)
  const draft = source?.draft
  const [brief, set] = useState<Brief>(draft?.brief ?? initialBrief)
  const [channel, choose] = useState(
    formatOf(job?.plan?.actions[nav.index ?? 0]?.channel || '朋友圈'),
  )
  const [tiles, update] = useState<Tile[]>(blankTiles)
  // A reload can recover the brief, never an unspent ticket or a paid image.
  const [board, place] = useState<Board | undefined>(
    draft?.batchIssued ? draft.board : undefined,
  )
  const [ideas, suggest] = useState<Board>()
  const [selected, select] = useState<number>()
  const [modal, preview] = useState<number>()
  const [error, report] = useState('')
  const [status, progress] = useState('')
  const [request, ask] = useState<ArtRequest>()
  const [seed, loading] = useState(!draft && !!nav.piece)
  const lock = useRef(false),
    live = useRef(false)
  const editor = useRef<HTMLTextAreaElement>(null)
  const sheet = useRef<HTMLElement>(null)
  const id = o.id
  const busy = !!status || seed
  const ready = tiles.filter((t) => t.piece).length
  const issued = !!draft && !!board
  const restored = issued && !status && tiles.some((t) => t.status === 'queued')
  const active = selected === undefined ? undefined : tiles[selected]
  const current = modal === undefined ? undefined : tiles[modal]
  const currentText = models.text.find(
    (t) => t.id === models.selected.text,
  )?.label
  useEffect(() => {
    live.current = true
    let cancel = false
    if (!draft && nav.piece)
      api<Brief>('seed', { version: nav.piece })
        .then((b) => {
          if (!cancel) set(b)
        })
        .catch((e) => {
          if (!cancel) report(message(e))
        })
        .finally(() => {
          if (!cancel) loading(false)
        })
    return () => {
      live.current = false
      cancel = true
    }
  }, [nav.piece, draft])
  function edit(patch: Partial<Brief>) {
    set((b) => ({ ...b, ...patch }))
    report('')
  }
  const plan = () =>
    api<Board>('artPlan', {
      id,
      job: job?.id,
      index: nav.index,
      channel: formats[channel],
      group,
      brief,
    })
  async function act(label: string, fn: () => Promise<void>) {
    if (lock.current || seed) return
    report('')
    lock.current = true
    progress(label)
    try {
      await fn()
    } catch (e) {
      report(message(e))
    } finally {
      lock.current = false
      progress('')
    }
  }
  function setTile(i: number, tile: Tile) {
    update((prev) => prev.map((v, n) => (i === n ? tile : v)))
  }
  async function render(b: Board, i: number, previous?: Tile, ticket?: string) {
    setTile(i, { ...previous, status: 'loading', error: '' })
    const tile = await renderTile(
      previous,
      () => {
        if (draft && !ticket) throw Error('请重新确认本次生图。')
        return api<Piece>(
          'artRender',
          { id, board: b.id, slot: i, ticket },
          { ...models.selected, image: model },
        )
      },
      (piece) => {
        if (!live.current) throw Error('已离开创意工坊。')
        return compose(o.review.plan, piece)
      },
      async () => {
        if (live.current) await api('verify', { id })
      },
    )
    if (live.current) setTile(i, tile)
  }
  function confirmArt(slot?: number) {
    if (slot === undefined && issued) return
    if (image && !busy) ask({ model: image.id, label: image.label, slot })
  }
  const changedModel =
    request && (image?.id !== request.model || image.label !== request.label)
  function generate() {
    if (!request || !image || changedModel || busy) return
    const { slot } = request
    const slots = slot === undefined ? [0, 1, 2, 3] : [slot]
    ask(undefined)
    sheet.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    void act(
      draft
        ? '正在核对授权'
        : slot === undefined
          ? '正在构思四种画面'
          : '正在重绘',
      async () => {
        const b = draft?.board ?? (slot === undefined ? await plan() : board)
        if (!b || !live.current) return
        let ticket: string | undefined
        if (source) {
          try {
            ticket = await api<string>(
              'authorizeArt',
              {
                id,
                board: b.id,
                slots,
                confirmed: true,
                model: image.label,
              },
              { ...models.selected, image: model },
            )
          } catch (e) {
            // Another tab or a lost response may already have spent the batch.
            // Read its state, but do not request another authorization.
            if (live.current && (await source.verify()).batchIssued) place(b)
            throw e
          }
        }
        if (!live.current) return
        if (slot !== undefined) {
          progress('单张重绘 · ' + number(slot))
          await render(b, slot, tiles[slot], ticket)
          return
        }
        place(b)
        select(undefined)
        update(blankTiles())
        progress('正在生成')
        // Two slots at a time. An unsuccessful slot never discards its neighbours.
        let next = 0
        const worker = async () => {
          while (live.current && next < slots.length) {
            const i = slots[next++]
            await render(b, i, undefined, ticket)
          }
        }
        await Promise.all([worker(), worker()])
      },
    )
  }
  function remix(piece: Piece) {
    preview(undefined)
    edit({ ...piece.brief, prompt: piece.scene?.slice(0, 300) || '' })
    editor.current?.focus()
  }
  return (
    <>
      <Heading title="AI 自由创作" caption={<Back />}>
        {job && (
          <button
            className="link"
            onClick={() => go({ page: 'execute', job: job.id })}
          >
            <ArrowLeft />
            返回计划
          </button>
        )}
        <button
          className="outline"
          onClick={() => go({ page: 'studio', view: 'gallery', tab: 1 })}
        >
          <Images />
          我的作品
        </button>
      </Heading>
      <div className="freeStudio">
        <section className="panel artForm">
          {draft ? (
            <div className="briefSummary">
              <div className="spread">
                <b>助手简报 · {draft.channel}</b>
                <button
                  className="link"
                  disabled={busy}
                  onClick={() =>
                    go({
                      page: 'studio',
                      view: 'free',
                      id,
                      job: draft.job,
                      index: draft.index,
                    })
                  }
                >
                  新建手动创作
                </button>
              </div>
              <h3>
                {offerName(o)} · V{draft.revision}
                {o.demo && ' · 示例'}
              </h3>
              {job && (
                <small>
                  {job.goal.name} · 第 {(draft.index ?? 0) + 1} 项
                </small>
              )}
              {draft.brief.prompt && <p>{draft.brief.prompt}</p>}
              <Directions draft={draft} />
              <DraftTime draft={draft} />
              <button
                className="link"
                disabled={busy}
                onClick={() => go({ ...nav, view: 'template' })}
              >
                改用「{themes[draft.theme].name}」本地预设
              </button>
            </div>
          ) : (
            <>
              <label>
                关联政策
                <select
                  disabled={!!job || busy}
                  value={id}
                  onChange={(e) => go({ ...nav, id: e.target.value })}
                >
                  {policies.map((p) => (
                    <option value={p.id} key={p.id}>
                      {offerName(p)} · {p.vendor} · V{p.revision}
                      {p.demo ? ' · 示例' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <div className="spread artBrief">
                <label htmlFor="creative-brief">创意描述</label>
                <button
                  className="link"
                  title={currentText + ' 构思四个方向，不调用生图'}
                  disabled={busy}
                  onClick={() =>
                    act('构思画面', async () => {
                      suggest(await plan())
                    })
                  }
                >
                  <WandSparkles />
                  帮我想创意
                </button>
              </div>
              <textarea
                id="creative-brief"
                ref={editor}
                maxLength={300}
                disabled={busy}
                placeholder="例如，迎新季的大学校门，学生拉着行李箱，午后暖阳，像一本旅行杂志。"
                rows={4}
                value={brief.prompt}
                onChange={(e) => edit({ prompt: e.target.value })}
              />
              <div className="spread artHint">
                <span>只写画面，不填个人信息或资费</span>
                <span>{brief.prompt.length}/300</span>
              </div>
              <h3>视觉风格</h3>
              <div className="artStyles">
                {styles.map((s) => (
                  <button
                    disabled={busy}
                    key={s}
                    aria-pressed={s === brief.style}
                    onClick={() => edit({ style: s })}
                  >
                    {s}
                  </button>
                ))}
              </div>
              <h3>主色调</h3>
              <div className="swatches">
                {colors.map(([name, color]) => (
                  <button
                    key={name}
                    disabled={busy}
                    style={{ backgroundColor: color || 'white' }}
                    title={name}
                    aria-label={name}
                    aria-pressed={color === brief.color}
                    onClick={() => edit({ color })}
                  >
                    {!color ? '自动' : brief.color === color ? <Check /> : null}
                  </button>
                ))}
                <label
                  title="自定义颜色"
                  style={{
                    backgroundColor: colors.some(([, c]) => c === brief.color)
                      ? 'white'
                      : brief.color,
                  }}
                >
                  <input
                    type="color"
                    disabled={busy}
                    aria-label="自定义主色"
                    value={brief.color || '#2148be'}
                    onChange={(e) => edit({ color: e.target.value })}
                  />
                  {brief.color && !colors.some(([, c]) => c === brief.color) ? (
                    <Check />
                  ) : (
                    '+'
                  )}
                </label>
              </div>
              <div className="artOptions">
                <label>
                  排版方式
                  <select
                    value={brief.layout}
                    disabled={busy}
                    onChange={(e) =>
                      edit({ layout: e.target.value as Brief['layout'] })
                    }
                  >
                    {Object.entries(layoutNames).map(([val, name]) => (
                      <option value={val} key={val}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  投放渠道
                  <select
                    value={channel}
                    disabled={busy || !!job}
                    onChange={(e) => choose(+e.target.value)}
                  >
                    {formats.map((s, i) => (
                      <option value={i} key={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </>
          )}
          <label>
            生图模型
            <select
              value={model || ''}
              disabled={busy || !providers.length}
              onChange={(e) => pick(e.target.value)}
            >
              {!providers.length && <option value="">未配置生图服务</option>}
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          {!image && (
            <div className="warn">
              自由创作需要在线生图，请在服务端配置生图 Key
              并刷新。也可以返回工坊使用精品模板。
            </div>
          )}
          <button
            className="primary wide"
            disabled={busy || !image || issued}
            onClick={() => confirmArt()}
          >
            {busy ? <LoaderCircle className="spin" /> : <Sparkles />}
            {status ||
              (seed
                ? '读取创意'
                : issued
                  ? '本组已提交，可单张重绘'
                  : board
                    ? '重新生成一组'
                    : '生成 4 张海报')}
          </button>
          <small>
            {draft ? '沿用简报中的四个方向。' : currentText + ' 负责构思。'}
            每组请求 4 张，单张重绘只请求 1
            张。重试排版或核验不会重新生图。在线服务按实际调用计费。
            {board && !draft && '离开前请先保存喜欢的作品。'}
          </small>
          <button className="link updateOffer" onClick={() => retire(o)}>
            更新政策
          </button>
        </section>
        <section className="artBoard panel" ref={sheet}>
          <div className="spread sheetTitle">
            <h2>
              海报方案 <small>9:16 · 1080 × 1920</small>
            </h2>
            <span role="status">
              {status ? status + ' · ' : ''}
              {board ? '已生成 ' + ready + ' / 4 张' : '一次生成 4 张'}
            </span>
          </div>
          {error && (
            <div role="alert" className="warn">
              {error}
            </div>
          )}
          {restored && (
            <div role="status" className="hint">
              这份简报已提交过整组生图。未保存的图片无法恢复，请到「我的作品」查看已保存版本，或单张重绘。
            </div>
          )}
          <div className="artTiles">
            {tiles.map((tile, i) => {
              const dir = (board ?? draft?.board)?.directions[i]
              const { piece, url, resume } = tile
              const retry = resume
                ? resume.url
                  ? '重试核验'
                  : '重试排版'
                : '单张重绘'
              const saved =
                piece &&
                space.shelf?.works.some((w) => w.version === piece.version)
              const layout =
                dir?.layout ||
                (brief.layout === 'auto' ? layouts[i] : brief.layout)
              return (
                <article
                  className="tileCard"
                  key={i}
                  data-picked={i === selected}
                >
                  <div className="tileFrame">
                    {url ? (
                      <button
                        className="tileImage"
                        aria-label={'选中方案 ' + number(i)}
                        aria-pressed={i === selected}
                        onClick={() => select(i)}
                      >
                        <img src={url} alt={piece?.title} />
                      </button>
                    ) : (
                      <div className="artEmpty">
                        {tile.status === 'failed' ? (
                          <>
                            <AlertCircle />
                            {resume && <b>底图已保留</b>}
                            <span>{tile.error}</span>
                          </>
                        ) : (board || status) &&
                          !(issued && tile.status === 'queued' && !status) ? (
                          <>
                            {tile.status === 'loading' && (
                              <LoaderCircle className="spin" />
                            )}
                            <b>
                              {tile.status === 'loading'
                                ? resume
                                  ? resume.url
                                    ? '核验中'
                                    : '排版中'
                                  : '生成中'
                                : board
                                  ? '等待生成'
                                  : '构思中'}
                            </b>
                            <span>{dir?.title}</span>
                          </>
                        ) : (
                          <>
                            <div className={'artWire ' + layout}>
                              <span style={{ backgroundColor: dir?.accent }} />
                              <span />
                              <span />
                              <span />
                            </div>
                            {dir && <b>{dir.title}</b>}
                            <span>{layoutNames[layout]}</span>
                          </>
                        )}
                      </div>
                    )}
                    <span className="tileNumber">
                      {selected === i ? <Check /> : number(i)}
                    </span>
                    {url && (
                      <button
                        className="zoomTile"
                        aria-label={'放大方案 ' + number(i)}
                        disabled={tile.status === 'loading'}
                        onClick={() => {
                          select(i)
                          preview(i)
                        }}
                      >
                        <Expand />
                      </button>
                    )}
                  </div>
                  {url && tile.error && (
                    <small role="alert" className="warn">
                      {resume
                        ? '新底图已保留，当前显示原图。'
                        : '重绘失败，保留原图。'}
                      {tile.error}
                    </small>
                  )}
                  {board && (
                    <div className="spread tileBar">
                      <span>
                        {saved ? '已保存 · ' : ''}
                        {piece?.title || dir?.title || number(i)}
                      </span>
                      <button
                        className="link"
                        disabled={busy || (!resume && !image)}
                        onClick={() =>
                          resume
                            ? act(retry + ' · ' + number(i), () =>
                                render(board, i, tile),
                              )
                            : confirmArt(i)
                        }
                      >
                        <RefreshCw />
                        {tile.status === 'loading' ? '处理中' : retry}
                      </button>
                    </div>
                  )}
                </article>
              )
            })}
          </div>
          <div className="spread sheetFoot">
            <small>
              {active?.piece
                ? '已选 ' + number(selected!) + ' · ' + active.piece.imageModel
                : ready
                  ? '请放大核对手臂、手指和持物姿势。异常图片可跳过或单张重绘。'
                  : '选中一张后可放大核对、加微信码或保存'}
            </small>
            <button
              className="primary"
              disabled={!active?.url || active.status === 'loading'}
              onClick={() => preview(selected)}
            >
              <Save />
              预览并保存选中作品
            </button>
          </div>
        </section>
      </div>
      {ideas && (
        <Modal title="选择一个创意方向" close={() => suggest(undefined)}>
          <small>
            {ideas.textModel} · 点击填入描述，可继续修改。此步没有调用生图模型。
          </small>
          {ideas.directions.map((d, i) => (
            <button
              key={i}
              className="ideaCard"
              onClick={() => {
                edit({ prompt: d.scene.slice(0, 300) })
                suggest(undefined)
                editor.current?.focus()
              }}
            >
              <span style={{ background: d.accent }} />
              <div>
                <b>{d.title}</b>
                <small>{d.scene}</small>
              </div>
            </button>
          ))}
        </Modal>
      )}
      {request && (
        <Modal
          title={
            request.slot === undefined
              ? '确认付费生成 4 张？'
              : '确认付费重绘方案 ' + number(request.slot) + '？'
          }
          close={() => ask(undefined)}
        >
          <h3>
            {request.label} · {request.slot === undefined ? 4 : 1} 张
          </h3>
          <p>
            {draft && draft.channel + ' · '}
            {offerName(o)} · V{o.revision}
          </p>
          <p>
            在线生图按服务商实际调用计费。
            {board &&
              (request.slot === undefined
                ? '新一组会替换当前候选图，已保存的作品不受影响。'
                : '本次只重绘这一张，其余方案保留。')}
          </p>
          {changedModel && (
            <p role="alert" className="warn">
              模型已变化，请取消后重新确认。
            </p>
          )}
          <div className="row end">
            <button className="outline" onClick={() => ask(undefined)}>
              取消
            </button>
            <button
              className="primary"
              onClick={generate}
              disabled={busy || !!changedModel}
            >
              {request.slot === undefined ? '确认生成 4 张' : '确认重绘 1 张'}
            </button>
          </div>
        </Modal>
      )}
      {current?.piece && current.url && (
        <ArtDialog
          title={'方案 ' + number(modal!) + ' · 预览与保存'}
          close={() => preview(undefined)}
        >
          <PieceView
            key={current.piece.version}
            piece={current.piece}
            initial={current.url}
            o={o}
            source={source}
            continueWith={draft ? undefined : () => remix(current.piece!)}
          />
        </ArtDialog>
      )}
    </>
  )
}
