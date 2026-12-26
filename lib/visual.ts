import { checkPose, sceneSubject } from './pose'

// Only copy known visual details from a conversation into a scene. Never
// splice the entire message (or the policy, caption, etc.) into image input.
const place =
  /校园操场|大学操场|操场|篮球场|田径场|图书馆|教学楼|宿舍|写字楼|办公楼|海边|海岸线|林荫道|梧桐树|樱花|草坪|石阶|跑道|看台/g
const subject =
  /(?:一[名位])?(?:新生(?!群|季|周|墙)|大学生|学生|上班族|通勤者|白领|男生|女生|青年|同学)(?!群|宿舍|公寓|卡)|背影|拖着行李箱|走向宿舍|走进写字楼|坐在台阶上看手机|树荫下散步|行李箱|自行车|纸飞机/g
const weather = /蓝天|白云|落日|晚霞|雪景|冬日|秋日|开学季|迎新季/g

function positive(text: string) {
  return text
    .normalize('NFKC')
    .replace(
      /(?:不要|避免|禁止|去掉|不画|不需要|不出现)[^,。;、！!？?\n]*/g,
      '',
    )
}

export function visualTerms(text: string) {
  const source = positive(text)
  const terms = [
    ...(source.match(weather) ?? []),
    ...(source.match(subject) ?? []),
    ...(source.match(place) ?? []),
  ]
  if (sceneSubject(text) === 'empty') terms.push('空镜')
  return [...new Set(terms)].filter(
    (s) => !terms.some((t) => t !== s && t.includes(s)),
  )
}

// A missing detail can be restored. An incompatible subject, location or
// time of day requires a fresh preview before any image can be billed.
export function checkedScene(scene: string, prompt: string, slot?: number) {
  checkPose(scene, slot)
  const source = positive(scene)
  const terms = visualTerms(prompt)
  const requested = sceneSubject(prompt)
  const actual = sceneSubject(scene)
  const where = slot === undefined ? '画面' : '第' + (slot + 1) + '个方向'
  if (
    /比(?:出|了个)?爱?心|双手做出?心形|挥[挥动]?[左右小单]?手|多人|一群(?:人|学生|同学)|[两三几多][位名个]?(?:人|学生|同学|男生|女生|青年)|校服|红领巾/.test(
      source.replace(/[\s\p{Cf}]/gu, ''),
    )
  )
    throw Error(where + '请改用空镜或单人便服静态画面，未开始生图。')
  if (
    (actual === 'empty' &&
      sceneSubject(
        source.replace(
          /空镜|纯(?:风景|建筑|景物|静物)|无人(?:物|出镜)?|没有人/g,
          '',
        ),
      ) === 'person') ||
    (requested === 'person' && actual === 'empty') ||
    (requested === 'empty' && actual === 'person') ||
    (terms.includes('蓝天') &&
      /夜晚|夜空|夜幕|深夜|暮色|晚霞|乌云密布/.test(source)) ||
    (terms.some((t) => t.endsWith('操场')) &&
      !/操场|跑道|田径场|看台/.test(source) &&
      /图书馆|写字楼|林荫道|小径|篮球场|宿舍/.test(source))
  )
    throw Error(where + '与指定的场景不一致，请重新构思，未开始生图。')
  const missing = terms.filter((t) => !source.includes(t))
  if (!missing.length) return scene
  return '画面须保留' + missing.join('与') + '。' + scene
}
