import './style.css'
import './shell.css'
import './dashboard.css'
import './surfaces.css'
import './books.css'
import './gallery.css'
import './creative.css'
import './assistant.css'
export const metadata = {
  title: '通销智绘 · TelePitch',
  description: '号卡营销与售前工作台',
}
export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  )
}
