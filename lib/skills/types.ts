import { z } from 'zod'
import type { AssistantContext, AgentReply } from '../assistant'
import type { Conversation } from '../agent-session'
import type { ParsedGoal } from '../agent-goal'
import type { Config } from '../providers'
import type { Job, Offer } from '../work'
import type { ToolSpec } from '../tool-chat'

export type PolicyQuery = {
  matches: Offer[]
  excluded: string[]
  detail: string
  referenced?: string
  g: ParsedGoal
  assumptions: string
  total: number
  question?: string
}
export type ToolResult = { result: unknown; stop?: boolean }
export type SkillContext = {
  context: AssistantContext
  job?: Job
  ids: string[]
  state: Conversation
  cfg: Config
  message: string
  q: string
  reply: AgentReply
  log: (name: string, detail: string) => void
  policies: (planning?: boolean, fields?: unknown) => PolicyQuery
  done: (answer: string, detail?: string, link?: string) => ToolResult
  noMatch: (query: PolicyQuery) => ToolResult
  bindPreview: (offers: Offer[]) => void
  stageRevision: (proposal: import('../changes').Revision) => void
}
const outcome = z.strictObject({
  stop: z.boolean().optional(),
  result: z.union([
    z.strictObject({ completed: z.literal(true) }),
    z.strictObject({
      count: z.number().int().nonnegative(),
      policies: z
        .array(z.strictObject({ product: z.string(), price: z.string() }))
        .max(5),
    }),
  ]),
})
export function defineTool<S extends z.ZodObject>(
  name: string,
  title: string,
  description: string,
  schema: S,
  run: (
    ctx: SkillContext,
    fields: z.output<S>,
  ) => Promise<ToolResult> | ToolResult,
) {
  const { properties, required } = z.toJSONSchema(schema)
  const spec: ToolSpec = {
    name,
    description,
    parameters: {
      type: 'object',
      properties,
      required,
      additionalProperties: false,
    },
  }
  return {
    name,
    title,
    spec,
    async execute(ctx: SkillContext, args: unknown) {
      const result = await run(ctx, schema.parse(args))
      return outcome.parse(result)
    },
  }
}
export type SkillTool = ReturnType<typeof defineTool>
export type SkillModule = { prompt: string; tools: SkillTool[] }
