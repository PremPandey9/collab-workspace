import type { Task } from "../types/workspace";

const DEFAULT_DB_NAME = "collab-workspace";
const DB_VERSION = 1;
const STORE_NAME = "tasks";

export class StorageError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "StorageError";
  }
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(
        new StorageError(
          request.error?.message ?? "IndexedDB request failed.",
          { cause: request.error ?? undefined },
        ),
      );
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(
        new StorageError(
          transaction.error?.message ?? "IndexedDB transaction failed.",
          { cause: transaction.error ?? undefined },
        ),
      );
    transaction.onabort = () =>
      reject(
        new StorageError(
          transaction.error?.message ?? "IndexedDB transaction aborted.",
          { cause: transaction.error ?? undefined },
        ),
      );
  });
}

function cloneTask(task: Task): Task {
  return { ...task, tags: [...task.tags] };
}

/*
 * Native IndexedDB repository. No server, no network.
 * The database holds one object store keyed by task id.
 */
export class IndexedDbTaskRepository {
  private readonly dbName: string;
  private readonly factory: IDBFactory;
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(dbName = DEFAULT_DB_NAME, factory?: IDBFactory) {
    this.dbName = dbName;
    this.factory = factory ?? indexedDB;
  }

  private open(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      let request: IDBOpenDBRequest;
      try {
        request = this.factory.open(this.dbName, DB_VERSION);
      } catch (error) {
        reject(
          new StorageError("Could not open the local workspace database.", {
            cause: error,
          }),
        );
        return;
      }

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => db.close();
        resolve(db);
      };
      request.onerror = () =>
        reject(
          new StorageError(
            request.error?.message ?? "Could not open IndexedDB.",
            { cause: request.error ?? undefined },
          ),
        );
      request.onblocked = () =>
        reject(
          new StorageError(
            "IndexedDB upgrade is blocked by another open tab. Close it and reload.",
          ),
        );
    });

    return this.dbPromise;
  }

  async getAll(): Promise<Task[]> {
    const db = await this.open();
    const transaction = db.transaction(STORE_NAME, "readonly");
    const tasks = await requestToPromise(
      transaction.objectStore(STORE_NAME).getAll() as IDBRequest<Task[]>,
    );
    await transactionDone(transaction);
    return tasks.map(cloneTask);
  }

  async getById(id: string): Promise<Task | null> {
    const db = await this.open();
    const transaction = db.transaction(STORE_NAME, "readonly");
    const task = await requestToPromise(
      transaction.objectStore(STORE_NAME).get(id) as IDBRequest<
        Task | undefined
      >,
    );
    await transactionDone(transaction);
    return task ? cloneTask(task) : null;
  }

  async put(task: Task): Promise<void> {
    await this.putMany([task]);
  }

  async putMany(tasks: readonly Task[]): Promise<void> {
    if (tasks.length === 0) return;
    const db = await this.open();
    const transaction = db.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    for (const task of tasks) {
      store.put(cloneTask(task));
    }
    await transactionDone(transaction);
  }

  async delete(id: string): Promise<void> {
    await this.deleteMany([id]);
  }

  async deleteMany(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    const db = await this.open();
    const transaction = db.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    for (const id of ids) {
      store.delete(id);
    }
    await transactionDone(transaction);
  }

  async clear(): Promise<void> {
    const db = await this.open();
    const transaction = db.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).clear();
    await transactionDone(transaction);
  }

  async close(): Promise<void> {
    if (!this.dbPromise) return;
    const db = await this.dbPromise;
    db.close();
    this.dbPromise = null;
  }
}

export { DB_VERSION, DEFAULT_DB_NAME, STORE_NAME };
