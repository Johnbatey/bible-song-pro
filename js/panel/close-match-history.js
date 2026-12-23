/* The verses that have been the best match, and then were not.
 *
 * Ported from Bible Song Pro Studio's close-match-history.ts. A paraphrase
 * holds the best slot for a few seconds and the next window takes it; without
 * a memory the first verse is simply gone, with no way back to it. So every
 * time the best slot changes hands the outgoing verse moves into Close Match,
 * with the score it won on and the time it was there.
 *
 * This is panel history only. Nothing here touches the wall, the detection
 * rules or the projection: it is what the operator can still reach.
 *
 * Browser-safe classic script: no Node APIs, exposes window.BSPCloseMatches.
 */
(function (root) {
  'use strict';

  /** How many verses Close Match remembers. Old rows fall off the end. */
  const CLOSE_MATCH_CAP = 6;

  /* The row to remember when a new best match replaces the old one.
     Nothing is remembered when the best slot did not change hands — the same
     verse again is not a replacement, and a window with no detection at all
     leaves the slot exactly as it was. */
  function handoffOnReplacement(previous, nextReference) {
    if (!previous || !nextReference) return null;
    if (String(previous.reference) === String(nextReference)) return null;
    return {
      reference: previous.reference,
      book: previous.book,
      chapter: previous.chapter,
      verse: previous.verse,
      text: previous.text,
      version: previous.version,
      score: previous.score == null ? null : previous.score,
      mode: previous.mode == null ? null : previous.mode,
      seenAt: previous.at
    };
  }

  /* Adds a row: newest first, one row per verse, never more than the cap.
     A verse seen before is bumped to the top with the new score and time
     rather than appearing twice, so the list is six verses, not six events. */
  function rememberCloseMatch(list, row, cap) {
    const limit = Math.max(1, Number(cap) || CLOSE_MATCH_CAP);
    const kept = (Array.isArray(list) ? list : []).filter((entry) => entry && entry.reference !== row.reference);
    return [row].concat(kept).slice(0, limit);
  }

  /* What the column's badge counts: every row it shows. The first suggestion
     is the best match, which has its own panel, so it is not a row here. */
  function closeMatchColumnCount(historyCount, suggestionCount) {
    return Math.max(0, Number(historyCount) || 0) + Math.max(0, (Number(suggestionCount) || 0) - 1);
  }

  /* How long ago a row was seen, in the shortest form that is still clear. */
  function closeMatchAge(seenAt, now) {
    const seconds = Math.max(0, Math.round(((Number(now) || 0) - (Number(seenAt) || 0)) / 1000));
    if (seconds < 2) return 'just now';
    if (seconds < 60) return `${seconds} s ago`;
    return `${Math.round(seconds / 60)} min ago`;
  }

  /* The best slot, from a detection. Kept here so the panel does not have to
     remember which fields the history wants. */
  function bestSlotFrom(match, versionId, at) {
    if (!match) return null;
    const reference = String(match.displayRef || match.ref || '').trim();
    if (!reference) return null;
    return {
      reference,
      book: match.book || '',
      chapter: match.chapter == null ? null : Number(match.chapter),
      verse: match.verseStart == null ? null : Number(match.verseStart),
      text: String(match.excerpt || match.text || ''),
      version: String(match.versionId || versionId || ''),
      score: typeof match.confidence === 'number' ? match.confidence : null,
      mode: match.reason || match.matchType || null,
      at: Number(at) || Date.now()
    };
  }

  root.BSPCloseMatches = {
    CLOSE_MATCH_CAP,
    handoffOnReplacement,
    rememberCloseMatch,
    closeMatchColumnCount,
    closeMatchAge,
    bestSlotFrom
  };
})(typeof window !== 'undefined' ? window : globalThis);
