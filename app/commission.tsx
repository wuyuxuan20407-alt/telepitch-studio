'use client'
import { useState } from 'react'
import {
  activity,
  tiers,
  yuan,
  cents,
  type Scope,
  type Order,
  type summarize,
} from '@/lib/ledger'
import { useWork } from './workspace'

type Props = {
  scope: Scope
  summary: ReturnType<typeof summarize>
  activityMode: boolean
  choose: (o: Order) => void
}
function Numeric({
  name,
  value,
  update,
  integer = false,
  max = 100000,
  min = 0,
}: {
  name: string
  value: string
  update: (v: string) => void
  integer?: boolean
  max?: number
  min?: number
}) {
  return (
    <label>
      {name}
      <input
        type="number"
        min={min}
        max={max}
        step={integer ? 1 : 0.01}
        value={value}
        onChange={(e) => update(e.target.value)}
      />
    </label>
  )
}
const correct = (v: string, min = 0, max = 100000, integer = false) =>
  !!v &&
  Number(v) >= min &&
  Number(v) <= max &&
  (integer ? Number.isInteger(+v) : cents(+v) / 100 === +v)
function Calculator() {
  const [base, B] = useState('50'),
    [old, O] = useState('20'),
    [n, N] = useState('25'),
    [cost, C] = useState('10'),
    [percent, P] = useState('100'),
    [fixed, F] = useState('0')
  const original = cents(+base) * +old
  const ok =
    [base, cost, fixed].every((s) => correct(s)) &&
    [old, n].every((s) => correct(s, 0, 100000, true)) &&
    correct(percent, 0, 100, true)
  const r = ok
    ? activity(
        +n,
        cents(+base),
        +percent,
        cents(+cost),
        cents(+fixed),
        original,
      )
    : null
  return (
    <div className="calc">
      <h3>代理自付活动测算</h3>
      <small>
        以下为内部试算，按原计划全额结算作基准。每个有效单均发生成本，未到账也需承担，测算不入账。
      </small>
      <div className="calcFields">
        <Numeric name="单张结算收益（元）" value={base} update={B} />
        <Numeric name="原有效单量" value={old} update={O} integer />
        <Numeric name="活动有效单量" value={n} update={N} integer />
        <Numeric name="每单新增成本（元）" value={cost} update={C} />
        <Numeric
          name="预计结算比例（%）"
          value={percent}
          update={P}
          max={100}
          integer
        />
        <Numeric name="固定投入（元）" value={fixed} update={F} />
      </div>
      {r ? (
        <>
          <div className="bookStats">
            <div>
              每单预期贡献<b>{yuan(r.contribution)}</b>
            </div>
            <div>
              总投入<b>{yuan(r.investment)}</b>
            </div>
            <div>
              预计收益<b>{yuan(r.profit)}</b>
            </div>
            <div>
              原收益目标<b>{yuan(original)}</b>
            </div>
          </div>
          {r.maintain === null ? (
            <div className="warn">
              单笔贡献不为正，增加销量无法提高收益。请降低活动成本或协商加佣。
            </div>
          ) : (
            <div className="hint">
              保本需要 {r.breakEven} 单，维持原收益需要 {r.maintain}{' '}
              单，较原计划需多完成 {Math.max(0, r.maintain - Number(old))} 单。
            </div>
          )}
        </>
      ) : (
        <p className="warn">
          请填写非负金额和整数单量，结算比例为 0 至 100 的整数。
        </p>
      )}
    </div>
  )
}
export function Analysis({ scope, summary: s, activityMode, choose }: Props) {
  const { space, api, run } = useWork()
  const [target, T] = useState('50'),
    [expected, N] = useState('60'),
    [bonus, D] = useState('10')
  const [proposal, show] = useState<{
    text: string
    mode: string
    stamp: string
  }>()
  if (activityMode) return <Calculator />
  const o = s.orders[0]
  if (!o) return <p className="quiet">当前没有报单，请先登记或调整日期。</p>
  if (scope.job || !scope.offer || !scope.vendor)
    return (
      <div className="calc">
        <h3>选择一个上游及政策版本</h3>
        <small>按所选日期统计该版本全部任务的有效单，不跨上游合并。</small>
        {Array.from(new Map(s.orders.map((x) => [x.offer, x])).values()).map(
          (x) => (
            <button key={x.offer} className="outline" onClick={() => choose(x)}>
              {x.vendor} · {x.product} V{x.revision} ·{' '}
              {x.offer.startsWith('sample-') ? '演示' : x.offer.slice(0, 5)} ·{' '}
              {x.rate === null ? '佣金待补' : yuan(x.rate) + '/单'}
            </button>
          ),
        )}
      </div>
    )
  const rate = o.rate
  if (rate === null || s.orders.some((x) => x.rate !== rate))
    return <p className="warn">佣金待补或约定不一致，无法据此报价。</p>
  const ok =
    correct(target, 1, 100000, true) &&
    correct(expected, 1, 100000, true) &&
    correct(bonus, 0.01)
  const args = {
    ...scope,
    target: +target,
    expected: +expected,
    bonus: cents(+bonus),
  }
  const stamp = JSON.stringify([args, s.valid, s.settled, s.reversed, rate])
  return (
    <div className="calc">
      <h3>
        {o.vendor} · {o.product} V{o.revision}
      </h3>
      <small>
        按报单日 · 当前有效 {s.valid} 单，已结佣 {s.settled} 单，已扣回{' '}
        {s.reversed} 单。原每单 {yuan(rate)}。试算不修改实际收支。
      </small>
      <div className="calcFields">
        <Numeric
          name="目标门槛（有效单）"
          value={target}
          min={1}
          integer
          update={T}
        />
        <Numeric
          name="预计有效单量"
          value={expected}
          min={1}
          integer
          update={N}
        />
        <Numeric
          name="上游每单加佣（元）"
          value={bonus}
          min={0.01}
          update={D}
        />
      </div>
      {ok ? (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>试算单量</th>
                <th>普通</th>
                <th>达标全量</th>
                <th>仅超额部分</th>
              </tr>
            </thead>
            <tbody>
              {Array.from(new Set([+target - 1, +target, +expected])).map(
                (n) => {
                  const r = tiers(n, +target, rate, cents(+bonus))
                  return (
                    <tr key={n} className={n === +expected ? 'selected' : ''}>
                      <td>
                        {n} 单 {n === +expected ? '· 预计' : ''}
                      </td>
                      <td>{yuan(r.ordinary)}</td>
                      <td>{yuan(r.all)}</td>
                      <td>{yuan(r.extra)}</td>
                    </tr>
                  )
                },
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="warn">请检查门槛、预计单量及加佣金额，均须大于零。</p>
      )}
      <div className="spread">
        <small>{space.mode} · 仅供内部谈佣，按有效单提案，未谈妥不入账。</small>
        <button
          className="primary"
          disabled={!ok || !s.valid}
          onClick={() =>
            run('准备议价依据', async () => {
              show(undefined)
              const result = await api<{ text: string; mode: string }>(
                'negotiate',
                args,
              )
              show({ ...result, stamp })
            })
          }
        >
          生成议价提案
        </button>
      </div>
      {!s.valid && <small>请先核验有效单。</small>}
      {proposal?.stamp === stamp && (
        <div className="copy">
          <small>{proposal.mode} · 待双方核实</small>
          <br />
          {proposal.text}
        </div>
      )}
    </div>
  )
}
