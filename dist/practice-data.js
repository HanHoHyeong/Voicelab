import { songs } from './audio.js';

const guestKey = 'hansodjeol.sessions.v1';
const profilePrefix = 'voicelab.practice.';
const schema = 'voicelab.practice';
const maxFileSize = 10 * 1024 * 1024;

export function readLocal(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}

export function writeLocal(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch { return false; }
}

export const practiceKey = profile => profile ? profilePrefix + profile.id : guestKey;
export const makeId = () => globalThis.crypto.randomUUID?.() ??
  Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, '0')).join('');

function normalizeMetrics(metrics) {
  if (!metrics || !Number.isFinite(metrics.duration) || metrics.duration < 0 || metrics.duration > 100) return null;
  if (metrics.error !== null && (!Number.isFinite(metrics.error) || metrics.error < 0 || metrics.error > 12000)) return null;
  const result = { error: metrics.error === null ? null : Math.round(metrics.error), duration: Math.round(metrics.duration) };
  if (Number.isInteger(metrics.score) && metrics.score >= 0 && metrics.score <= 100) result.score = metrics.score;
  return result;
}

export function normalizeRecord(record) {
  if (!record || typeof record.id !== 'string' || !record.id.trim() || record.id.length > 128) return null;
  const song = Number.isInteger(record.song) ? record.song : songs.findIndex(song => song.id === record.song);
  if (!Number.isInteger(record.phrase) || !songs[song]?.phrases[record.phrase]) return null;
  if (![-12, -5, 0, 3].includes(record.shift) || !['sample', 'microphone'].includes(record.mode)) return null;
  if (typeof record.date !== 'string' || !Number.isFinite(Date.parse(record.date))) return null;
  const before = normalizeMetrics(record.metrics?.before);
  const after = normalizeMetrics(record.metrics?.after);
  if (!before || !after) return null;
  const result = {
    id: record.id, date: new Date(record.date).toISOString(), song, phrase: record.phrase,
    shift: record.shift, mode: record.mode, metrics: { before, after },
  };
  if (typeof record.booth === 'string' && /^[a-z0-9-]{1,36}$/.test(record.booth)) result.booth = record.booth;
  return result;
}

export function practiceRecords(profile) {
  const value = readLocal(practiceKey(profile), []);
  return Array.isArray(value) ? value.map(normalizeRecord).filter(Boolean).sort(newestFirst) : [];
}

const newestFirst = (a, b) => b.date.localeCompare(a.date);

export function storePracticeRecords(profile, records) {
  return writeLocal(practiceKey(profile), records);
}

export function mergePracticeRecords(profile, incoming) {
  const current = practiceRecords(profile);
  const byId = new Map(current.map(record => [record.id, record]));
  const previousSize = byId.size;
  for (const record of incoming) {
    if (!byId.has(record.id)) byId.set(record.id, record);
  }
  const added = byId.size - previousSize;
  if (added && !storePracticeRecords(profile, [...byId.values()].sort(newestFirst))) {
    throw new Error('기록을 저장할 수 없으니 브라우저의 저장 공간을 확인해 주세요');
  }
  return { added, skipped: incoming.length - added };
}

export function exportPracticeRecords(records) {
  return JSON.stringify({
    schema, version: 1,
    records: records.map(record => ({ ...record, song: songs[record.song].id })),
  });
}

export async function readPracticeFile(file) {
  if (!file || file.size > maxFileSize) throw new Error('10MB 이하의 보이스랩 JSON 파일을 선택해 주세요');
  let data;
  try { data = JSON.parse((await file.text()).replace(/^\uFEFF/, '')); }
  catch { throw new Error('JSON 파일을 읽을 수 없어요'); }
  if (data?.schema !== schema || data.version !== 1 || !Array.isArray(data.records)) {
    throw new Error('보이스랩에서 내보낸 JSON 연습 기록 파일을 선택해 주세요');
  }
  const records = data.records.map(normalizeRecord);
  if (records.includes(null)) throw new Error('곡이나 날짜 또는 측정값이 올바르지 않은 기록이 있어요');
  return records;
}
