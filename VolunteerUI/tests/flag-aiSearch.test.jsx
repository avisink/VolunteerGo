// The aiSearch flag (FEATURE_FLAGS.md): off, searching falls back to VolunteerAPI's keyword search,
// VolunteerSearch is never called, and /saved has no "Suggested For You".
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import axios from 'axios'
import { featureFlags } from '../src/config/featureFlags'
import { renderApp, signInAs } from './helpers'

vi.mock('axios')

const shipped = featureFlags.aiSearch
const opp = { id: 5, name: 'Beach Cleanup', description: 'Pick up trash', tags: ['environment'], skills: [], location: 'Miami, FL', organization: { name: 'Ocean Friends' } }
const me = { id: 1, firebaseUid: 'uid-1', name: 'Me', points: 0, badges: [], opportunities: [], savedOpportunities: [], skills: [], training: [], interests: [] }
const json = (body) => ({ ok: true, status: 200, json: async () => body })
const urls = () => fetch.mock.calls.map(([url]) => url)
const searchServiceCalls = () => urls().filter((u) => u.endsWith('/search'))

beforeEach(() => {
  signInAs()
  localStorage.setItem('opportunities', JSON.stringify([opp]))
  fetch.mockImplementation(async (url) => {
    if (url.includes('/users/by-uid/')) return json(me)
    if (url.endsWith('/search')) return json({ recommendations: [opp] })
    if (url.includes('/opportunities')) return json([opp])
    return json([])
  })
  axios.get.mockResolvedValue({ data: [] })
})
afterEach(() => {
  featureFlags.aiSearch = shipped
  vi.clearAllMocks()
})

describe('aiSearch flag', () => {
  test('ships on', () => {
    expect(shipped).toBe(true)
  })

  test('off: searching uses keyword search on VolunteerAPI, never VolunteerSearch', async () => {
    featureFlags.aiSearch = false
    renderApp('/search')
    fireEvent.change(await screen.findByPlaceholderText('I want to volunteer for...'), { target: { value: 'beach' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    await waitFor(() => expect(urls().some((u) => u.includes('/opportunities?keyword=beach'))).toBe(true))
    expect(searchServiceCalls()).toEqual([])
    expect(screen.queryByRole('button', { name: 'Smart Search' })).not.toBeInTheDocument()
    expect(await screen.findByText('Beach Cleanup')).toBeInTheDocument()
  })

  test('on: searching calls VolunteerSearch', async () => {
    featureFlags.aiSearch = true
    renderApp('/search')
    fireEvent.change(await screen.findByPlaceholderText('I want to volunteer for...'), { target: { value: 'beach' } })
    fireEvent.click(screen.getByRole('button', { name: 'Smart Search' }))
    await waitFor(() => expect(searchServiceCalls().length).toBe(1))
  })

  test.each([
    [false, 'off'],
    [true, 'on'],
  ])('%s: /saved %s "Suggested For You"', async (on) => {
    featureFlags.aiSearch = on
    renderApp('/saved')
    expect(await screen.findByText('Your Saved Cards')).toBeInTheDocument()
    expect(!!screen.queryByText('Suggested For You')).toBe(on)
    await waitFor(() => expect(searchServiceCalls().length > 0).toBe(on))
  })
})
