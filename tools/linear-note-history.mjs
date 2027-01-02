// Trusted host only. Supply canonical, completely paginated reads of the
// issue (including content and relations), non-comment history and comments.
// Never infer author identity from a shared login or a timeline preview.
// Keep all content in memory. A visible delta cannot prove start permission.
import { isDeepStrictEqual as same } from 'node:util';

const uuid = v => typeof v === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v);
export const noteTimestamp = v => typeof v === 'string' && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;

export function laterNoteVersion(before, after) {
  return noteTimestamp(before) && noteTimestamp(after) && Date.parse(after) > Date.parse(before);
}

export function completeNoteContext(read, issue, version) {
  const item = read?.issue;
  return read?.complete === true && uuid(issue) && item?.id === issue &&
    noteTimestamp(version) && item.updatedAt === version && typeof item.title === 'string' && !!item.title.trim() &&
    (typeof item.description === 'string' || item.description === null) && Array.isArray(item.relations) &&
    Array.isArray(read.history) && Array.isArray(read.comments) &&
    [...read.comments].every(c => uuid(c?.id) && c.issue === issue && typeof c.body === 'string' &&
      typeof c.coordinatorAuthored === 'boolean') &&
    new Set(read.comments.map(c => c.id)).size === read.comments.length;
}

// Check the independently authenticated, full receipt and every previous
// comment. Ignore only the issue timestamp and the new receipt itself.
export function onlyNewNote(before, after, receipt, version) {
  if (!completeNoteContext(after, receipt.issue, version) ||
      !laterNoteVersion(before.issue.updatedAt, version) ||
      !same(after.comments.filter(c => c.id === receipt.id), [receipt]) ||
      after.comments.filter(c => c.body === receipt.body).length !== 1) return false;
  return same(before, { ...after, issue: { ...after.issue, updatedAt: before.issue.updatedAt },
    comments: after.comments.filter(c => c.id !== receipt.id) });
}
