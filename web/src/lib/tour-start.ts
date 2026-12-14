// First-visit decision for the guided tour. Tiny and in the main bundle; the tour itself is lazy.

export const TOUR_KEY = 'rain.tour.v1';

/**
 * What to do on load:
 * - 'tour'  first visit, opened without URL params -> start the tour once data has loaded
 * - 'toast' first visit via a shared link (has params) -> don't block it; offer the tour
 * - 'none'  tour already finished, skipped or dismissed
 */
export function firstVisitAction(search: string, done: boolean): 'tour' | 'toast' | 'none' {
  if (done) return 'none';
  const hasParams = [...new URLSearchParams(search).keys()].length > 0;
  return hasParams ? 'toast' : 'tour';
}

export function tourDone(): boolean {
  try {
    return localStorage.getItem(TOUR_KEY) != null;
  } catch {
    return true; // storage blocked: never nag
  }
}

export function markTourDone() {
  try {
    localStorage.setItem(TOUR_KEY, new Date().toISOString().slice(0, 10));
  } catch {
    /* ignore */
  }
}
