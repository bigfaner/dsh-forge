// 独立壳入口：官方主题令牌 + 夹具壳样式 + 真实页面装配挂载（fixture 模式，供人工打开与 Playwright 真浏览器取证）。
import { createRoot } from 'react-dom/client'
import '@deepseek-ai/dsh-client-ui-theme/src/styles/design-platform.css'
import '@deepseek-ai/dsh-client-ui-theme/src/styles/base.css'
import '@deepseek-ai/dsh-client-ui-theme/src/styles/gradient-shadow-text.css'
import '@deepseek-ai/dsh-client-ui-theme/src/styles/scrollbar.css'
import '@deepseek-ai/dsh-client-ui-theme/src/styles/focus.css'
import '@deepseek-ai/dsh-client-ui-theme/src/styles/corner-shape.css'
import './harness.css'
import { WorkbenchHarness } from './harness.js'

const container = document.getElementById('root')
if (container === null) throw new Error('workbench harness: #root 容器缺失')
createRoot(container).render(<WorkbenchHarness />)
