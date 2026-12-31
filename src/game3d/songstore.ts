// Keeps the player's own songs in the browser's storage (IndexedDB) on this device, so they only add them once.
// Nothing is uploaded anywhere.

export interface StoredSong {
  id: number;
  name: string;
  data: ArrayBuffer; // the original file, still compressed
}

const DB = "nodrunner-songs";
const STORE = "songs";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => {
          db.close();
          resolve(req.result);
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      }),
  );
}

export const songStore = {
  async all(): Promise<StoredSong[]> {
    try {
      return (await run("readonly", (s) => s.getAll())) as StoredSong[];
    } catch {
      return [];
    }
  },
  async add(name: string, data: ArrayBuffer): Promise<number> {
    return (await run("readwrite", (s) => s.add({ name, data }))) as number;
  },
  async clear(): Promise<void> {
    await run("readwrite", (s) => s.clear());
  },
};
