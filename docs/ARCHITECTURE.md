# 通销智绘的工具与授权

下图可在支持 Mermaid 的编辑器中修改。手册第 2 页提供适合投屏的简图。

```mermaid
flowchart TB
  ui["首页和侧栏提供当前客群、任务及政策版本"] --> api["Next.js 工作区接口 /api/workspace"]
  api --> gate{"agentTurn 核对上下文和权限"}
  gate -->|越权| deny["直接提示人工操作"]
  gate -->|允许| load["按需加载 Skill，限制本轮工具范围"]
  load --> llm["在线 Tool Calling 或本地规则"]
  llm --> check["工具白名单、参数校验与业务条件核对"]
  check --> policy["政策查询与选品"]
  check --> strategy["计划与进度"]
  check --> creative["创意简报"]
  check --> sales["售前证据与携转"]
  check --> ops["经营试算与任务复盘"]
  policy --> evidence["展示条款、计算依据或任务进度"]
  sales --> evidence
  strategy --> plan["展示推广预览"]
  ops --> evidence
  ops --> change["明确要求调整时，展示待确认差异"]
  creative --> draft["四个方向和渠道文案"]
  plan -->|点击确认创建| commit["核对一次性凭据与政策版本后创建"]
  change -->|点击接受调整| decide["复查任务和账目，仅修改未完成项"]
  draft --> preset["选择本地预设"]
  draft -->|另行确认模型与张数| art["工坊逐张核销授权后请求无字底图"]
  preset --> canvas["Canvas 叠加经核对的条款、日期与 AI 标识"]
  art --> canvas
  canvas -->|手动保存| db[("SQLite 业务记录")]
  commit --> db
  decide --> db
  manual["代理手动登记订单和收支"] --> db
  db -->|按任务和版本重建事实| ops
```

## 面试官追问时可以对照的实现

| 归属 | 负责什么 | 可调用的业务工具 |
| --- | --- | --- |
| policy | 找到可比较的版本并核对资格 | `searchPolicies`、`comparePolicies`、`checkEligibility`、`getPolicyDetail` |
| strategy | 预览计划、查看执行进度 | `generateCampaignPlan`、`getCampaignProgress` |
| creative | 生成简报和渠道文案 | `prepareCreative` |
| presales | 查条款、算携转成本 | `retrievePolicyEvidence`、`comparePortingCost` |
| operations | 销量、议价、让利、复盘与修订建议 | `getSalesSummary`、`calculateCommissionTier`、`calculatePromotionROI`、`reviewCampaign`、`proposeAdjustment` |

另有公共 `help`。模型看不到开放式 API 转发能力。在线调度每次提问最多三轮、八个工具调用，业务工具可能另发一次文本请求。页面「执行依据」包含程序自动检查，不能直接当作模型请求次数。

- **调度** 见 `lib/marketing-agent.ts`、`lib/tool-chat.ts` 和 `lib/skills/index.ts`。按需注册工具，先过滤不能做的事。原始在线政策解析可能发送政策原文，不能宣称整个平台从不传内部信息。进入宣传流程后，创意简报与对客材料有独立的信息筛选。
- **依据** 见 `lib/agent.ts` 和 `lib/skills/presales.ts`。依据来自当前政策版本的结构化条款。信息不足时提示核实。此处没有向量库，不能把本地条款检索讲成向量检索系统。
- **建任务** 见 `lib/agent-session.ts` 与 `app/api/workspace/route.ts`。预览与确认分开，15 分钟内用一次性凭据提交服务端保存的方案。口头确认不能建任务。
- **生图** 见 `lib/art-director.ts`、`lib/art-gate.ts`、`lib/studio-server.ts`、`lib/draw.ts`。助手简报有效期 15 分钟，工坊授权最长 5 分钟且不超过简报期限。调用前逐张消耗授权，失败重绘也要重新确认。个人微信码由浏览器合成，不进入保存的背景。
- **复盘** 见 `lib/campaign-memory.ts`、`lib/changes.ts` 和 `lib/storage.ts`。会话闲置 30 分钟失效，跨会话用业务记录重建。建议可先保存为待确认，原计划经手动接受才修改。账本只能手动登记。
- **系统范围** 为单人本地工作区。点击确认和业务版本校验不能替代生产环境的账号认证与租户隔离。
