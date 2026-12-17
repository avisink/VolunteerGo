import { createContext, useContext, useState, useCallback, useRef } from 'react';

const OpportunityContext = createContext();

// The unfiltered list is kept in localStorage so pages render instantly, even
// while the free-tier API is waking up. It's stale-while-revalidate (D-UI-006):
// the cached list shows at once, and a fresh copy is always fetched and swapped
// in, so removed or changed listings never stick around.
const CACHE_KEY = 'opportunities';

function readCache() {
  try {
    const data = JSON.parse(localStorage.getItem(CACHE_KEY));
    return Array.isArray(data) ? data : null;
  } catch {
    return null; // corrupt or blocked storage: treat as no cache
  }
}

function writeCache(data) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(data));
  } catch {
    // storage full or blocked: the page still works, just without the cache
  }
}

export function OpportunityProvider({ children }) {
  const [opportunities, setOpportunities] = useState([]);
  const [loading, setLoading] = useState(false);
  // Only the newest request may update the list, so a slow background refresh
  // can't overwrite results from a search started after it.
  const latestRequest = useRef(0);

const fetchOpportunities = useCallback(async (searchResults = {}, forceRefetch = false) => {
  const hasFilters = Boolean(searchResults.keyword || searchResults.city);
  const requestId = ++latestRequest.current;

  const cached = !hasFilters && !forceRefetch ? readCache() : null;
  if (cached) setOpportunities(cached);
  setLoading(!cached); // no spinner when there's something to show

  try {
    const query = new URLSearchParams();
    if (searchResults.keyword) query.append("keyword", searchResults.keyword);
    if (searchResults.city) query.append("city", searchResults.city);

    const url = `${import.meta.env.VITE_API_BASE_URL}/opportunities?${query.toString()}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP error! Status: ${res.status}`);

    const data = await res.json();
    if (requestId !== latestRequest.current) return; // a newer request owns the list
    setOpportunities(data);

    // Only cache unfiltered results
    if (!hasFilters) writeCache(data);
  } catch (error) {
    // Keeps showing the cached list, if there was one.
    console.error("Failed to fetch opportunities:", error);
  } finally {
    if (requestId === latestRequest.current) setLoading(false);
  }
}, []);

  return (
    <OpportunityContext.Provider value={{ opportunities, loading, fetchOpportunities }}>
      {children}
    </OpportunityContext.Provider>
  );
}

export function useOpportunity() {
  return useContext(OpportunityContext);
}
