
# RFC: Collaborative Workspace Architecture

## 1. Project Overview

Build a high-performance, offline-first collaborative project management workspace supporting 10,000+ tasks.

The application will provide two synchronized views:
- Virtualized Data Grid
- Drag-and-Drop Kanban Board

Both views will use a single normalized state engine.

## 2. Technology Stack

- React
- TypeScript (strict mode)
- Vite
- CSS / Tailwind CSS
- IndexedDB
- Web Workers
- Native Pointer Events
- Vitest

No third-party UI, Grid, or Kanban component libraries will be used.

## 3. Team Responsibilities

### Track A — Abhijithu K R

- Normalized state management
- Undo/Redo command history
- Virtualized Data Grid
- Web Worker search and filtering
- IndexedDB persistence
- Simulated synchronization
- Conflict resolution

### Track B — Prem Pandey

- Custom Kanban Board
- Pointer Events drag and drop
- Keyboard drag and drop
- Virtualized Kanban columns
- Command Palette
- AND/OR Query Builder
- URL-synchronized filters
- Saved Views

## 4. Shared TypeScript Contracts

The initial shared contract is defined in:

`src/types/workspace.ts`

It includes:
- Task
- TaskStatus
- TaskPriority
- FilterAST
- CommandAction
- SyncState
- ViewMode

Both tracks must use the agreed shared types.

## 5. State Architecture

The application will use a normalized task structure.

- Tasks will be stored by unique ID.
- Ordered ID arrays will determine display order.
- Both Grid and Kanban will read from the same state.
- Mutations will be shared between both views.
- Undo/Redo will work across both views.

Exact store interfaces and action semantics will be finalized jointly.

## 6. Performance Strategy

- Virtualization for large lists.
- Web Workers for expensive filtering and sorting.
- Memoized selectors.
- Chunked data seeding.
- Minimal unnecessary React renders.
- Performance profiling with Chrome DevTools.

## 7. Offline-First Strategy

- Persist mutations in IndexedDB.
- Support offline operation.
- Simulate network latency and failures.
- Retry failed synchronization requests.
- Detect and resolve remote conflicts.

## 8. Accessibility

- Keyboard-accessible controls.
- Keyboard-based Kanban movement.
- ARIA labels and live announcements.
- Visible focus indicators.
- Accessible modals and command palette.

## 9. Git Collaboration Rules

- Shared integration branch: feat/collab-workspace
- Prem branch: feat/workspace-ui-prem
- Abhijithu branch: feat/workspace-engine-abhijithu
- No self-merges.
- All feature PRs require peer review.
- Strict TypeScript with zero any types.

## 10. Open Architecture Decisions

The following items require joint confirmation:

- Exact normalized store interfaces.
- Task ordering and movement semantics.
- FilterAST evaluation rules.
- Command history integration.
- Sync conflict and rollback contracts.
- Design tokens and shared UI conventions.

## 11. Final Deliverables

- Deployed application with 10,000+ seeded tasks.
- RFC and architecture diagram.
- Performance profiling evidence.
- Lighthouse audit screenshots.
- Three-minute walkthrough video.
