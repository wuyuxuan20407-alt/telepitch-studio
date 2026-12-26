// A scene describes one still frame. Check explicit hand use per subject,
// including across commas. A recipient ("向朋友挥手") is not a new subject.
const nextSubject =
  /(?<![向朝对给跟和])另(?:外)?一(?:位|名|个(?!手)|人)|[,。;、](?:而|旁边的|身后的|远处的|一旁的)?(?:一个|一位|一名)?(?:男生|女生|男孩|女孩|同学|朋友|学生|同伴|老师|队友|路人|青年|小伙|姑娘|左侧的人|右侧的人)/
const bothHands =
  /(?:双手|两只手|两手|双臂)(?:在胸前|在头顶|一起|同时|轻轻|高高|向前|向上|紧紧|自然)*(?:做出?心形|[比摆捧托抱握拿持提拉撑举挥抬张伸搭垂插交合拍捏扶抓端环放])|合十|鼓掌|拍手|拥抱|抱臂|十指交扣|环抱|(?<![左右单]手|一只手)比(?:出|了个)?爱?心/g
const handAction =
  /挥[挥动]?[左右小单]?手|招招?手|摆手|挥舞|敬礼|点赞|竖起?大?拇指|比(?:耶|[vV]|剪刀手)|[拿捧提握举抱]着|手[持拿握捧举]|手提(?!包)|一只手|[左右单]手|[举抬]起手/

export function checkPose(scene: string, slot?: number) {
  const text = scene.normalize('NFKC').replace(/[\s\p{Cf}]/gu, '')
  for (const actor of text.split(nextSubject)) {
    // Count a two-handed gesture once. Don't count its verb again.
    const gestures = actor.replace(
      /(?:不要|避免|禁止|不可|无需)[^,。;、]*/g,
      '',
    )
    const busy = gestures.match(bothHands)?.length ?? 0
    const rest = gestures.replace(bothHands, '')
    const thirdHand =
      /第[三3]只手|[三3](?:条胳膊|条手臂|只手)/.test(gestures) ||
      (rest.includes('左手') &&
        rest.includes('右手') &&
        rest.includes('另一只手'))
    if (thirdHand || busy > 1 || (busy && handAction.test(rest))) {
      const where =
        slot === undefined ? '画面描述' : '第' + (slot + 1) + '个方向'
      throw Error(
        where +
          '的手部动作冲突。请给同一个人只安排一个手势，修改描述后重新构思。本次未发起生图。',
      )
    }
  }
}

// Classify the original scene only. An unknown subject is not evidence that
// a shot is empty. In particular, devices and art styles don't imply hands.
const emptyShot =
  /空镜|纯(?:风景|建筑|景物|静物)|无人(?!机)|没有人|不画人|不出现人|不要人/
const person =
  /一[名位]|单人|人物|人像|人群|行人|旅人|年轻人|通勤[者族]|上班族|职员|白领|青年|少年|少女|新生(?!群|季|周|墙|入学季)|学生(?!宿舍|公寓|食堂|证|群|会|卡)|男生|女生|同学|同事|朋友(?!圈)|老师|男孩|女孩|男士|女士|运动员|背影|人站|人坐|看手机|拖着行李|手臂|胳膊|比心/

export function sceneSubject(scene: string) {
  if (emptyShot.test(scene)) return 'empty'
  if (person.test(scene) || handAction.test(scene)) return 'person'
  if (
    /^(?:手绘插画|蓝天|白云|现代大学校园|校园|大学|操场|看台|跑道|与|和|的|下|[，。、\s])+$/.test(
      scene,
    ) &&
    /操场|看台|跑道/.test(scene)
  )
    return 'empty'
  return 'unknown'
}

export function poseGuidance(scene: string, campus = false) {
  switch (sceneSubject(scene)) {
    case 'person':
      return (
        (campus ? '出镜者为成年大学生，穿现代简约日常休闲便服。' : '') +
        '单人中远景，优先背影，定格单一静态自然姿态。左右手臂各一条，从肩到手腕自然连接，手指结构自然。保持原姿势，不添加手势或道具，遮挡的部分保持遮挡。'
      )
    case 'empty':
      return '纯建筑、景物或静物空镜，画面干净通透。'
    case 'unknown':
      return '保持原有主体与构图，画面干净通透。'
  }
}
