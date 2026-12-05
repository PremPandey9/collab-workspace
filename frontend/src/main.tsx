import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { initialTasks } from './data/initialTasks'

import { WorkspaceProvider } from '../../src/store/context'
import { WorkspaceStore } from '../../src/store/workspaceStore'
import { IndexedDbTaskRepository } from '../../src/persistence/taskRepository'
import {
  PersistenceCoordinator,
  type TaskWriter,
} from '../../src/persistence/persistenceCoordinator'
import { MockRemoteServer } from '../../src/sync/mockRemote'
import { SyncManager } from '../../src/sync/syncManager'
import type { Task } from '../../src/types/workspace'

const nullWriter: TaskWriter = {
  putMany: async () => undefined,
  deleteMany: async () => undefined,
}

async function bootstrap() {
  const repository = new IndexedDbTaskRepository()
  let savedTasks: Task[]
  let writer: TaskWriter = repository

  try {
    savedTasks = await repository.getAll()

    const targetTaskCount = 10_000

    if (savedTasks.length < targetTaskCount) {
      const existingIds = new Set(savedTasks.map((task) => task.id))

      const tasksToSeed = initialTasks
        .filter((task) => !existingIds.has(task.id))
        .slice(0, targetTaskCount - savedTasks.length)

      const batchSize = 500

      for (let index = 0; index < tasksToSeed.length; index += batchSize) {
        const batch = tasksToSeed.slice(index, index + batchSize)
        await repository.putMany(batch)
      }

      savedTasks = [...savedTasks, ...tasksToSeed]
    }
  } catch (error) {
    console.error('IndexedDB unavailable, falling back to memory:', error)
    savedTasks = initialTasks
    writer = nullWriter
  }

  const store = new WorkspaceStore(savedTasks)

  const persistence = new PersistenceCoordinator(writer, store, {
    onError: (error) => console.error('Persistence error:', error),
  })

  persistence.start()

  const remote = new MockRemoteServer({ latencyMs: 600, failureRate: 0 })
  remote.seed(savedTasks)

  const manager = new SyncManager(store, remote)
  manager.markBaseline(savedTasks)
  manager.trackChanges()

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <WorkspaceProvider store={store}>
        <App remote={remote} manager={manager} />
      </WorkspaceProvider>
    </StrictMode>,
  )
}

bootstrap().catch((error) => {
  console.error('Workspace initialization failed:', error)
})
