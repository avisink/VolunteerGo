// The publicProfiles flag (FEATURE_FLAGS.md): UI-only. Off, /public-profile/:userId shows the
// unavailable page, and names on the leaderboard still show but no longer link there.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { screen } from '@testing-library/react'
import axios from 'axios'
import { featureFlags } from '../src/config/featureFlags'
import { renderApp, signInAs } from './helpers'

vi.mock('axios')

const shipped = featureFlags.publicProfiles
const me = { id: 1, firebaseUid: 'uid-1', name: 'Me', points: 5, badges: [], opportunities: [], savedOpportunities: [] }
const other = { id: 2, firebaseUid: 'uid-2', name: 'Other Person', points: 3, level: 1, badges: [], opportunities: [] }
const json = (body) => ({ ok: true, status: 200, json: async () => body })

beforeEach(() => {
  signInAs()
  fetch.mockImplementation(async (url) => {
    if (url.includes('/users/by-uid/')) return json(me)
    if (url.endsWith('/users')) return json([me, other])
    return json([])
  })
  axios.get.mockImplementation(async (url) => ({ data: url.includes('/users/by-uid/uid-2') ? other : [] }))
})
afterEach(() => {
  featureFlags.publicProfiles = shipped
  vi.clearAllMocks()
})

describe('publicProfiles flag', () => {
  test('ships on', () => {
    expect(shipped).toBe(true)
  })

  describe.each([
    [false, 'off'],
    [true, 'on'],
  ])('%s', (on, label) => {
    beforeEach(() => {
      featureFlags.publicProfiles = on
    })

    test(`${label}: /public-profile/:userId ${on ? 'renders the profile' : 'shows the unavailable page'}`, async () => {
      renderApp('/public-profile/uid-2')
      expect(await screen.findByRole('link', { name: 'Home' })).toBeInTheDocument()
      if (on) expect(await screen.findByText('Other Person')).toBeInTheDocument()
      else expect(await screen.findByRole('heading', { name: 'Temporarily unavailable' })).toBeInTheDocument()
    })

    test(`${label}: leaderboard names ${on ? 'link to' : 'no longer link to'} profiles`, async () => {
      renderApp('/leaderboard')
      expect(await screen.findByText('Other Person')).toBeInTheDocument() // the row still shows
      const profileLinks = screen.queryAllByRole('link').filter((a) => a.getAttribute('href')?.startsWith('/public-profile/'))
      expect(profileLinks.length > 0).toBe(on)
    })
  })
})
