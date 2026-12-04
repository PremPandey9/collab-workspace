import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { initialTasks } from './data/initialTasks'
import { WorkspaceProvider } from '../../src/store/context'
import { WorkspaceStore } from '../../src/store/workspaceStore'

const store = new WorkspaceStore(initialTasks)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <WorkspaceProvider store={store}>
      <App />
    </WorkspaceProvider>
  </StrictMode>,
)
