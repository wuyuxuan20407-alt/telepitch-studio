'use client'
import { Presentation } from 'lucide-react'

export function DemoLink() {
  return (
    <button
      className="outline"
      title="在新标签页查看三款预设海报，不调用模型"
      onClick={() =>
        window.open('/interview-demo/index.html', '_blank', 'noopener')
      }
    >
      <Presentation />
      海报演示
    </button>
  )
}
