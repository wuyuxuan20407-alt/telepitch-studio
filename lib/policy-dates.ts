type Window = { start: number | null; expiry: number | null; period: string }

// Interpret wall-clock time as Beijing time. A date-only cutoff includes
// the whole final day. Never supply the year for an incomplete second date.
export function activityWindow(
  text: string,
  issues: string[],
  proof: Record<string, string>,
): Window {
  const window: Window = { start: null, expiry: null, period: '' }
  const dates = [
    ...text.matchAll(
      /(20\d\d)[年./-](\d{1,2})[月./-](\d{1,2})[日号]?(?:[T ]?(凌晨|上午|中午|下午|晚上)?(\d{1,2})(?::(\d\d)|[点时](?:(半)|(?:整|钟)|(\d{1,2})分?)?))?/g,
    ),
  ]
  proof['活动有效期'] = dates.map((m) => m[0]).join(' 至 ')
  const trailing = text.replace(/20\d\d[年./-]\d{1,2}[月./-]\d{1,2}日?/g, '')
  // A later supplement may resolve a missing year, but only if it names
  // that exact calendar day. Never supply it from today or an unrelated date.
  const partial = [
    ...trailing.matchAll(/(\d{1,2})月(\d{1,2})(?:日|号)?(?!\d|元)/g),
  ]
  const incomplete =
    partial.some(
      (m) =>
        !dates.some(
          (d) => Number(d[2]) === Number(m[1]) && Number(d[3]) === Number(m[2]),
        ),
    ) ||
    /(?:至|到|截止|截至|有效至|[-~])\d{1,2}(?:日|号|[./-]\d{1,2})/.test(
      trailing,
    )
  const marker =
    /截止|截至|月底|有效期|办理时间|活动期间|有效至|办理至|活动至|活动时间|活动结束|起办/
  if (incomplete || (!dates.length && marker.test(text))) {
    issues.push('请补充明确的活动起止日期或截止日，含年份。')
    return window
  }
  const remaining = dates.reduce((s, m) => s.replace(m[0], ''), text)
  if (
    dates.length &&
    /[\d一二两三四五六七八九十]+(?:点|时(?!长))|\d:\d/.test(remaining)
  ) {
    issues.push('请将活动时刻写在完整日期之后，例如 2026年12月31日18:00。')
    return window
  }
  const dt = dates.map((m) => {
    const label = [m[1], m[2].padStart(2, '0'), m[3].padStart(2, '0')].join('-')
    const meridiem = m[4]
    let hours = Number(m[5] || 0)
    const minutes = Number(m[6] || m[8] || (m[7] ? '30' : '0'))
    if (meridiem && hours > 12) issues.push('请核对活动时刻，使用24小时制。')
    if (/中午|下午|晚上/.test(meridiem) && hours < 12) hours += 12
    if (/凌晨|上午/.test(meridiem) && hours === 12) hours = 0
    const time = m[5]
      ? String(hours).padStart(2, '0') + ':' + String(minutes).padStart(2, '0')
      : ''
    const t = Date.parse(label + 'T' + (time || '00:00') + ':00+08:00')
    if (
      !Number.isFinite(t) ||
      new Date(t + 28800000).toISOString().slice(0, 10) !== label ||
      /^(?:\d|:|点|时|分|下午|晚上|上午)/.test(
        text.slice(m.index! + m[0].length),
      )
    )
      issues.push('请核对活动日期和时刻。')
    return {
      t,
      label: label + (time ? ' ' + time : ''),
      end: t + (time ? 0 : 86400000),
    }
  })
  if (dt.length >= 2) {
    window.start = dt[0].t
    window.expiry = dt[1].end
    window.period = dt[0].label + ' 至 ' + dt[1].label
    if (window.start >= window.expiry || dt.length > 2)
      issues.push('活动时间冲突，请核对起止日期。')
  } else if (dt.length === 1) {
    if (/截止|截至|结束|停止|有效至|到期日|办理至|活动至/.test(text)) {
      window.expiry = dt[0].end
      window.period = '截至 ' + dt[0].label
    } else if (/开始|起办|开启/.test(text.replace(/激活后开始/g, ''))) {
      window.start = dt[0].t
      window.period = dt[0].label + ' 起'
    } else issues.push('请明确日期是办理开始日还是截止日。')
  }
  return window
}
