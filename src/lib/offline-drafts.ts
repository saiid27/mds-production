import { openDB, type IDBPDatabase } from 'idb'

/**
 * Local, NON-authoritative drafts (e.g. a journal entry being typed while the
 * connection drops). Drafts are scoped by user + organisation, never contain
 * credentials, never become posted records without a server round-trip, and
 * are wiped on logout (see AuthProvider) and on organisation switch.
 */
const DB_NAME = 'mds-erp-offline'
const STORE = 'drafts'

export interface OfflineDraft<T = unknown> {
  key: string
  userId: string
  orgId: string
  kind: string
  data: T
  updatedAt: string
}

let dbPromise: Promise<IDBPDatabase> | null = null
function getDb() {
  dbPromise ??= openDB(DB_NAME, 1, {
    upgrade(db) {
      const store = db.createObjectStore(STORE, { keyPath: 'key' })
      store.createIndex('by_user', 'userId')
    },
  })
  return dbPromise
}

export function draftKey(userId: string, orgId: string, kind: string, id = 'new') {
  return `${userId}:${orgId}:${kind}:${id}`
}

export async function saveDraft<T>(userId: string, orgId: string, kind: string, id: string, data: T) {
  const db = await getDb()
  const draft: OfflineDraft<T> = { key: draftKey(userId, orgId, kind, id), userId, orgId, kind, data, updatedAt: new Date().toISOString() }
  await db.put(STORE, draft)
}

export async function loadDraft<T>(userId: string, orgId: string, kind: string, id = 'new'): Promise<OfflineDraft<T> | undefined> {
  const db = await getDb()
  return (await db.get(STORE, draftKey(userId, orgId, kind, id))) as OfflineDraft<T> | undefined
}

export async function deleteDraft(userId: string, orgId: string, kind: string, id = 'new') {
  const db = await getDb()
  await db.delete(STORE, draftKey(userId, orgId, kind, id))
}

export async function listDrafts(userId: string, orgId: string): Promise<OfflineDraft[]> {
  const db = await getDb()
  const all = (await db.getAllFromIndex(STORE, 'by_user', userId)) as OfflineDraft[]
  return all.filter((d) => d.orgId === orgId)
}

/** Removes every draft belonging to a user (logout) or to other orgs (switch). */
export async function clearDrafts(userId: string, keepOrgId?: string) {
  const db = await getDb()
  const all = (await db.getAllFromIndex(STORE, 'by_user', userId)) as OfflineDraft[]
  const tx = db.transaction(STORE, 'readwrite')
  await Promise.all(all.filter((d) => d.orgId !== keepOrgId).map((d) => tx.store.delete(d.key)))
  await tx.done
}
