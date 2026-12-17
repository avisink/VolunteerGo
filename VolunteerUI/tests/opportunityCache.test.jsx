// OpportunityContext's localStorage cache (D-UI-006): stale-while-revalidate.
// tests/setup.js clears localStorage and stubs fetch before each test.
import { describe, expect, test, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { OpportunityProvider, useOpportunity } from '../src/contexts/OpportunityContext'

const opp = (id, name) => ({ id, name })
const respond = (data) => ({ ok: true, status: 200, json: async () => data })

// A controllable fetch: each call returns a promise the test resolves later.
function deferredFetch() {
  const pending = []
  const fn = vi.fn(() => new Promise((resolve) => pending.push(resolve)))
  vi.stubGlobal('fetch', fn)
  return { fn, resolve: (i, data) => act(async () => pending[i](respond(data))) }
}

let api
function Probe() {
  api = useOpportunity()
  return (
    <div>
      <p data-testid="loading">{String(api.loading)}</p>
      <ul>{api.opportunities.map((o) => <li key={o.id}>{o.name}</li>)}</ul>
    </div>
  )
}

const renderProbe = () => render(<OpportunityProvider><Probe /></OpportunityProvider>)
const names = () => screen.queryAllByRole('listitem').map((li) => li.textContent)
const cached = () => JSON.parse(localStorage.getItem('opportunities'))

describe('opportunity cache', () => {
  test('shows the cached list at once, then swaps in the fresh one and updates the cache', async () => {
    localStorage.setItem('opportunities', JSON.stringify([opp(1, 'Old scraped listing')]))
    const net = deferredFetch()
    renderProbe()

    act(() => { api.fetchOpportunities() })
    expect(names()).toEqual(['Old scraped listing'])
    expect(screen.getByTestId('loading')).toHaveTextContent('false') // no spinner over cached data
    expect(net.fn).toHaveBeenCalledTimes(1) // still asks the API

    await net.resolve(0, [opp(2, 'Demo listing')])
    expect(names()).toEqual(['Demo listing'])
    expect(cached()).toEqual([opp(2, 'Demo listing')])
  })

  test('with no cache, shows the spinner, then the list, and caches it', async () => {
    const net = deferredFetch()
    renderProbe()

    act(() => { api.fetchOpportunities() })
    expect(screen.getByTestId('loading')).toHaveTextContent('true')

    await net.resolve(0, [opp(1, 'Demo listing')])
    expect(names()).toEqual(['Demo listing'])
    expect(screen.getByTestId('loading')).toHaveTextContent('false')
    expect(cached()).toEqual([opp(1, 'Demo listing')])
  })

  test('a filtered search ignores the cache and never writes it', async () => {
    localStorage.setItem('opportunities', JSON.stringify([opp(1, 'Everything')]))
    vi.stubGlobal('fetch', vi.fn(async () => respond([opp(5, 'Dog walker')])))
    renderProbe()

    await act(() => api.fetchOpportunities({ keyword: 'dog' }))
    expect(names()).toEqual(['Dog walker'])
    expect(fetch.mock.calls[0][0]).toContain('keyword=dog')
    expect(cached()).toEqual([opp(1, 'Everything')])
  })

  test('a slow background refresh does not overwrite a newer search', async () => {
    localStorage.setItem('opportunities', JSON.stringify([opp(1, 'Cached')]))
    const net = deferredFetch()
    renderProbe()

    act(() => { api.fetchOpportunities() })            // request 0: background refresh
    act(() => { api.fetchOpportunities({ city: 'Austin' }) }) // request 1: newer search

    await net.resolve(1, [opp(7, 'Austin listing')])
    await net.resolve(0, [opp(8, 'Late unfiltered list')])
    expect(names()).toEqual(['Austin listing'])
    expect(screen.getByTestId('loading')).toHaveTextContent('false')
  })

  test('keeps the cached list when the API fails', async () => {
    localStorage.setItem('opportunities', JSON.stringify([opp(1, 'Cached')]))
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) })))
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    renderProbe()

    await act(() => api.fetchOpportunities())
    expect(names()).toEqual(['Cached'])
    expect(screen.getByTestId('loading')).toHaveTextContent('false')
    error.mockRestore()
  })

  test('ignores a corrupt cache instead of crashing', async () => {
    localStorage.setItem('opportunities', '{not json')
    vi.stubGlobal('fetch', vi.fn(async () => respond([opp(1, 'Fresh')])))
    renderProbe()

    await act(() => api.fetchOpportunities())
    await waitFor(() => expect(names()).toEqual(['Fresh']))
  })
})
