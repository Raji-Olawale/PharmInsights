import { useCallback, useEffect, useMemo, useReducer } from 'react'
import { DraftContext } from './DraftProviderContext'

const STORAGE_KEY = 'pharmainsight-response-drafts'
const MAX_AGE = 14 * 24 * 60 * 60 * 1000 // unfinished drafts are removed after 14 days

function parseDrafts(raw) {
  const stored = JSON.parse(raw || '{}')
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {}
  const now = Date.now()
  return Object.fromEntries(Object.entries(stored)
    .filter(([, draft]) => draft && now - (draft.savedAt ?? now) < MAX_AGE)
    .map(([slug, draft]) => [slug, { ...draft, savedAt: draft.savedAt ?? now }]))
}

function readDrafts() {
  try {
    // sessionStorage fallback keeps drafts that were started before this update
    const drafts = parseDrafts(localStorage.getItem(STORAGE_KEY) ?? sessionStorage.getItem(STORAGE_KEY))
    return { drafts, storageError: '' }
  } catch (error) {
    return { drafts: {}, storageError: `Unable to restore saved responses: ${error.message}` }
  }
}

function reducer(state, action) {
  if (action.type === 'replace') return { ...state, drafts: action.drafts }
  if (action.type === 'storage-error') return { ...state, storageError: action.message }
  if (action.type === 'clear-error') return { ...state, storageError: '' }
  if (action.type === 'clear') {
    const drafts = { ...state.drafts }
    delete drafts[action.slug]
    return { ...state, drafts }
  }
  const previous = state.drafts[action.slug] || { isAnonymous: false, respondent: {}, answers: {} }
  let next
  if (action.type === 'start') {
    next = { isAnonymous: action.isAnonymous, respondent: action.respondent || {}, answers: {} }
  } else if (action.type === 'answer') {
    next = {
      ...previous,
      answers: { ...previous.answers, [action.questionId]: { answer: action.answer, followUp: action.followUp } },
    }
  } else if (action.type === 'respondent') {
    next = { ...previous, isAnonymous: false, respondent: action.respondent }
  } else {
    return state
  }
  return { ...state, drafts: { ...state.drafts, [action.slug]: { ...next, savedAt: Date.now() } } }
}

export function DraftProvider({ children }) {
  const [state, dispatch] = useReducer(reducer, undefined, readDrafts)

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.drafts))
      sessionStorage.removeItem(STORAGE_KEY)
      dispatch({ type: 'clear-error' })
    } catch (error) {
      dispatch({ type: 'storage-error', message: `Unable to save this draft in this browser: ${error.message}` })
    }
  }, [state.drafts])

  // Keep several open tabs in step, so an old tab cannot overwrite newer answers
  useEffect(() => {
    const sync = (event) => {
      if (event.key !== STORAGE_KEY) return
      try {
        dispatch({ type: 'replace', drafts: parseDrafts(event.newValue) })
      } catch (error) {
        dispatch({ type: 'storage-error', message: `Unable to read saved responses: ${error.message}` })
      }
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])

  const startDraft = useCallback((slug, isAnonymous, respondent = {}) => {
    dispatch({ type: 'start', slug, isAnonymous, respondent })
  }, [])
  const saveAnswer = useCallback((slug, questionId, answer, followUp) => {
    dispatch({ type: 'answer', slug, questionId, answer, followUp })
  }, [])
  const saveRespondent = useCallback((slug, respondent) => {
    dispatch({ type: 'respondent', slug, respondent })
  }, [])
  const clearDraft = useCallback((slug) => {
    dispatch({ type: 'clear', slug })
  }, [])

  const value = useMemo(() => ({
    drafts: state.drafts,
    storageError: state.storageError,
    startDraft,
    saveAnswer,
    saveRespondent,
    clearDraft,
  }), [state, startDraft, saveAnswer, saveRespondent, clearDraft])
  return <DraftContext.Provider value={value}>{children}</DraftContext.Provider>
}