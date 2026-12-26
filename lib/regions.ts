// Keep the same place names and province relationship for intake, planning
// and Q&A. Unrecognised restrictions must be resolved during review.
const cities: Record<string, string> = {
  北京: '',
  上海: '',
  天津: '',
  重庆: '',
  香港: '',
  澳门: '',
  台湾: '',
  河北: '石家庄 唐山 秦皇岛 邯郸 邢台 保定 张家口 承德 沧州 廊坊 衡水 雄安',
  山西: '太原 大同 阳泉 长治 晋城 朔州 晋中 运城 忻州 临汾 吕梁',
  内蒙古:
    '呼和浩特 包头 乌海 赤峰 通辽 鄂尔多斯 呼伦贝尔 巴彦淖尔 乌兰察布 兴安盟 锡林郭勒盟 阿拉善盟',
  辽宁: '沈阳 大连 鞍山 抚顺 本溪 丹东 锦州 营口 阜新 辽阳 盘锦 铁岭 朝阳 葫芦岛',
  吉林: '长春 吉林市 四平 辽源 通化 白山 松原 白城 延边',
  黑龙江:
    '哈尔滨 齐齐哈尔 鸡西 鹤岗 双鸭山 大庆 伊春 佳木斯 七台河 牡丹江 黑河 绥化 大兴安岭',
  江苏: '南京 无锡 徐州 常州 苏州 南通 连云港 淮安 盐城 扬州 镇江 泰州 宿迁',
  浙江: '杭州 宁波 温州 嘉兴 湖州 绍兴 金华 衢州 舟山 台州 丽水 义乌',
  安徽: '合肥 芜湖 蚌埠 淮南 马鞍山 淮北 铜陵 安庆 黄山 滁州 阜阳 宿州 六安 亳州 池州 宣城',
  福建: '福州 厦门 莆田 三明 泉州 漳州 南平 龙岩 宁德',
  江西: '南昌 景德镇 萍乡 九江 新余 鹰潭 赣州 吉安 宜春 抚州 上饶',
  山东: '济南 青岛 淄博 枣庄 东营 烟台 潍坊 济宁 泰安 威海 日照 临沂 德州 聊城 滨州 菏泽',
  河南: '郑州 开封 洛阳 平顶山 安阳 鹤壁 新乡 焦作 濮阳 许昌 漯河 三门峡 南阳 商丘 信阳 周口 驻马店 济源',
  湖北: '武汉 黄石 十堰 宜昌 襄阳 鄂州 荆门 孝感 荆州 黄冈 咸宁 随州 恩施 仙桃 潜江 天门 神农架',
  湖南: '长沙 株洲 湘潭 衡阳 邵阳 岳阳 常德 张家界 益阳 郴州 永州 怀化 娄底 湘西',
  广东: '广州 韶关 深圳 珠海 汕头 佛山 江门 湛江 茂名 肇庆 惠州 梅州 汕尾 河源 阳江 清远 东莞 中山 潮州 揭阳 云浮',
  广西: '南宁 柳州 桂林 梧州 北海 防城港 钦州 贵港 玉林 百色 贺州 河池 来宾 崇左',
  海南: '海口 三亚 三沙 儋州',
  四川: '成都 自贡 攀枝花 泸州 德阳 绵阳 广元 遂宁 内江 乐山 南充 眉山 宜宾 广安 达州 雅安 巴中 资阳 阿坝 甘孜 凉山',
  贵州: '贵阳 六盘水 遵义 安顺 毕节 铜仁 黔西南 黔东南 黔南',
  云南: '昆明 曲靖 玉溪 保山 昭通 丽江 普洱 临沧 楚雄 红河 文山 西双版纳 大理 德宏 怒江 迪庆',
  西藏: '拉萨 日喀则 昌都 林芝 山南 那曲 阿里',
  陕西: '西安 铜川 宝鸡 咸阳 渭南 延安 汉中 榆林 安康 商洛',
  甘肃: '兰州 嘉峪关 金昌 白银 天水 武威 张掖 平凉 酒泉 庆阳 定西 陇南 临夏 甘南',
  青海: '西宁 海东 海北 黄南 果洛 玉树 海西',
  宁夏: '银川 石嘴山 吴忠 固原 中卫',
  新疆: '乌鲁木齐 克拉玛依 吐鲁番 哈密 昌吉 博尔塔拉 巴音郭楞 阿克苏 克孜勒苏 喀什 和田 伊犁 塔城 阿勒泰 石河子',
}
const province = new Map<string, string>()
for (const [name, list] of Object.entries(cities))
  for (const city of list.split(' ').filter(Boolean)) province.set(city, name)
export const area = new RegExp(
  [...Object.keys(cities), ...province.keys()]
    .sort((a, b) => b.length - a.length)
    .join('|'),
)

export function regionsIn(text: string) {
  const places =
    text.replace(/在京(?!津)/g, '在北京').match(new RegExp(area, 'g')) ?? []
  // “江苏省南京市” specifies only 南京, not every city in the province.
  return [
    ...new Set(
      places.filter((name, i) => province.get(places[i + 1]) !== name),
    ),
  ]
}

export function matchesRegion(restriction: string | undefined, actual: string) {
  if (!restriction || /^(全国|不限|全国不限)$/.test(restriction)) return true
  if (/非|以外|除.+外|未知|不清楚|待核|不确定|[？?]/.test(actual)) return false
  const allowed = regionsIn(restriction)
  const places = regionsIn(actual)
  return (
    places.length > 0 &&
    places.every(
      (place) =>
        allowed.includes(place) || allowed.includes(province.get(place) || ''),
    )
  )
}

const purpose = {
  region:
    /办理(?:地区|区域|地|城市|范围)|可在.*办理|(?:限|仅|须在|需在|只能在|只在).*?(?:办理|开卡|受理|可办)|受理地区|开卡地区|限.*(?:在校|高校|居民)/,
  activation: /激活(?:地区|地|区域|范围)|(?:在|仅限|限|只能|须|仅).{1,16}激活/,
  numberRegion: /本地网|归属地|限.*(?:号码|手机号)/,
}

export function policyRegions(conditions: string[], issues: string[]) {
  // Keep a list like “南京、苏州办理” together, but never treat two
  // different restrictions like “南京办理，上海激活” as interchangeable.
  const clauses = conditions.flatMap((c) => {
    if (regionsIn(c).length < 2) return [c]
    return c.split(
      /(?=办理地|激活地|(?:号码)?归属地)|(?<=办理|开卡|受理|激活|号码|手机号|本地网)(?!地|区|城|范)(?:且|并|和|后)?(?=[\u4e00-\u9fa5]{2,16}(?:办理|开卡|受理|激活|号码|手机号|本地网))/,
    )
  })
  for (const c of clauses) {
    if (
      regionsIn(c).length > 1 &&
      [/办理|开卡|受理/, /激活/, /本地网|号码|归属地/].filter((r) => r.test(c))
        .length > 1
    )
      issues.push('请分开写明办理地、激活地和号码归属地。')
  }
  const pick = (field: keyof typeof purpose) => {
    const values = new Set<string>()
    for (const clause of clauses) {
      const names = regionsIn(clause)
      const explicit = purpose[field].test(clause)
      const geographic =
        names.length &&
        ((field === 'region' &&
          /办理|可办|开卡/.test(clause) &&
          !/激活|本地网|归属地/.test(clause)) ||
          (field === 'activation' && /激活/.test(clause)))
      if (!explicit && !geographic) continue
      if (!names.length) {
        if (
          !/全国|不限|无地区限制|校内|营业厅|门店|线上|线下|当面|本人|校园|学生|员工|在职|岁|人群|居民/.test(
            clause,
          ) &&
          /办理(?:地|城市|范围|区域)|激活地|本地网|归属地|(?:限|须在|只能在|仅在|需在).{1,10}(?:办|开卡|激活)/.test(
            clause,
          )
        )
          issues.push('请补充明确的办理、激活或号码归属地区。')
        continue
      }
      if (/除.+外|禁办|不能办理|不支持|不可办理/.test(clause)) {
        issues.push('请将排除地区改为可办理地区后重新核对。')
        continue
      }
      values.add(names.join('、'))
    }
    if (values.size > 1)
      issues.push('存在多个地区限制，请核实是否同时适用并在同一条款列明。')
    return [...values].join('、')
  }
  return {
    region: pick('region'),
    activation: pick('activation'),
    numberRegion: pick('numberRegion'),
  }
}
