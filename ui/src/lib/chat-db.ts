import type { ChatMessage, PendingCall } from './chat';

// The chat history, one record per project and demo, in the IndexedDB of the browser.
// The server keeps no chat; clearing the site data of the browser removes the history.

export interface ChatRecord {
  key: string;
  demo: string;
  messages: ChatMessage[];
  pending: PendingCall[];
  updatedAt: string;
}

const DB_NAME = 'pdg-ui';
const STORE = 'chats';

// The project folder is part of the key, so two projects served on the same port keep separate chats.
export function chatKey(root: string, demo: string): string {
  return `${root}\n${demo}`;
}

let opening: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (opening !== null) return opening;
  opening = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      opening = null;
      reject(request.error ?? new Error('IndexedDB cannot be opened'));
    };
  });
  return opening;
}

async function withStore<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = work(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(request.result as T);
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB error'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export async function readChat(key: string): Promise<ChatRecord | null> {
  const record = await withStore<ChatRecord | undefined>('readonly', (s) => s.get(key));
  return record ?? null;
}

export async function writeChat(record: ChatRecord): Promise<void> {
  await withStore<IDBValidKey>('readwrite', (s) => s.put(record));
}

export async function deleteChat(key: string): Promise<void> {
  await withStore<undefined>('readwrite', (s) => s.delete(key));
}
