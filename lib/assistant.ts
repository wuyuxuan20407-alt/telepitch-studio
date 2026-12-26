import type { Scope } from './ledger'
import type { Goal, Proposal } from './work'

export type AssistantContext = {
  page: string
  group: number
  ids?: string[]
  job?: string
  scope?: Scope
  goal?: Partial<Goal>
  demo?: boolean
  index?: number
}
export type AgentStep = {
  name: string
  title: string
  detail: string
  ms: number
}
export type AgentPreview = {
  token: string
  expires: number
  goal: Goal
  plan: Proposal
  demo: boolean
}
export type AgentReply = {
  review?: CampaignReview
  creative?: import('./studio').CreativeDraft
  session: string
  answer: string
  steps: AgentStep[]
  preview?: AgentPreview
  usage?: string
  link?: string
}

export type CampaignReview = {
  job: string
  done: number
  total: number
  target: number
  reported: number
  valid: number
  budget: number
  spent: number
  remaining: number
  artworks: number
  history: { topic: string; status: string; at: number }[]
  notes: { date: string; channel: string; topic: string }[]
  pending?: string
}
