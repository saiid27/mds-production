import { clearDrafts, deleteDraft, draftKey, listDrafts, loadDraft, saveDraft } from './offline-drafts'

describe('offline drafts (IndexedDB)', () => {
  it('scopes keys by user, organization, kind and id', () => {
    expect(draftKey('u1', 'o1', 'journal')).toBe('u1:o1:journal:new')
    expect(draftKey('u1', 'o1', 'journal', 'abc')).toBe('u1:o1:journal:abc')
  })

  it('saves, loads, lists and deletes drafts', async () => {
    await saveDraft('u1', 'o1', 'journal', 'new', { description: 'Loyer' })
    const d = await loadDraft<{ description: string }>('u1', 'o1', 'journal')
    expect(d?.data.description).toBe('Loyer')
    expect((await listDrafts('u1', 'o1')).length).toBe(1)
    expect(await loadDraft('u2', 'o1', 'journal')).toBeUndefined()
    await deleteDraft('u1', 'o1', 'journal')
    expect(await loadDraft('u1', 'o1', 'journal')).toBeUndefined()
  })

  it('clears every draft of a user on sign-out, optionally keeping one organization', async () => {
    await saveDraft('u3', 'o1', 'journal', 'new', { a: 1 })
    await saveDraft('u3', 'o2', 'journal', 'new', { a: 2 })
    await saveDraft('u4', 'o1', 'journal', 'new', { a: 3 })
    await clearDrafts('u3', 'o2')
    expect(await loadDraft('u3', 'o1', 'journal')).toBeUndefined()
    expect(await loadDraft('u3', 'o2', 'journal')).toBeDefined()
    await clearDrafts('u3')
    expect(await loadDraft('u3', 'o2', 'journal')).toBeUndefined()
    expect(await loadDraft('u4', 'o1', 'journal')).toBeDefined()
  })
})
