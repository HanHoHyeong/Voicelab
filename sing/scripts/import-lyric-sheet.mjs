/**
 * 가사지 패키지(가사지 HTML, MR, 원곡 MP3)를 노래 화면이 쓰는 곡 파일로 바꾼다.
 *
 *   node scripts/import-lyric-sheet.mjs <압축을 푼 패키지 폴더> --id <곡 id>
 *
 * 결과는 src/data/local/<곡 id>/에 쓴다: song.json, backing.mp3(MR), cover.jpg(MP3에 든 앨범 커버).
 * 실제 곡의 가사와 음원은 저장소에 넣지 않으므로 이 폴더는 git이 무시하고,
 * 개발 서버와 테스트만 읽는다(빌드에는 들어가지 않는다. vite.config.ts의 local-songs 참고).
 *
 * 가져오는 것: 음절과 음표, 가사 줄과 띄어쓰기, 구간, 마디 시각, 소절 중간의 숨, 비브라토와 길게 끄는 음(롱톤) 표시,
 * 음절 세기(셈여림), 원곡 음정 곡선에서 찾은 올림음·내림음.
 * 발성은 확실한 것만 가져온다: 가사지 data.sure의 가성(코치 표기와 측정값이 뚜렷한 곳)과,
 * 길게 끄는 음절 가운데 A4 이상인 음(두성 구역). 나머지 음은 발성을 비워 두고 앱도 채우지 않는다(data/songs.ts).
 * 가사지 표현 층(세기, 숨, 점점 세게·여리게, 발음, 강조, 호흡 %, 메모 등)은 음절 번호 그대로 sheet.json에 따로 쓴다.
 * 노래방 화면의 '표현' 켜기가 이 파일을 읽어 가사지와 같은 표시를 그린다(음절 k = 가사가 붙은 k번째 음표).
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { extname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const OUTPUT_ROOT = fileURLToPath(new URL('../src/data/local/', import.meta.url))
const DATA_START = '<script id="data" type="application/json">'
const AUDIO_FILE = /\.(mp3|m4a|ogg|wav)$/i
/** 한 마디 박 수. 가사지의 마디 시각은 4박 마디다. */
const BEATS_PER_BAR = 4
/** 소절 끝을 마지막 음 뒤로 이만큼(초) 늘려 끝음이 끊기지 않게 한다(다음 소절 시작은 넘지 않는다) */
const PHRASE_TAIL = 0.35
/** 표시를 붙일 음의 최소 길이(초). 이보다 짧으면 부르는 사람이 따라 할 수도, 앱이 판정할 수도 없다. */
const MIN_VIBRATO_NOTE = 0.3
const MIN_LONG_TONE_NOTE = 0.5
/** 올림음·내림음 찾기: 음 머리와 꼬리로 보는 길이(초), 아래로 벗어난 정도(반음), 앞뒤 쉼(초) */
const BEND_HEAD = 0.12
const BEND_TAIL = 0.15
const BEND_MIN_SEMITONES = 1
const BEND_MIN_REST = 0.1
const TECHNIQUE_ORDER = ['bendUp', 'bendDown', 'vibrato', 'longTone']
/** 두성 구역으로 표시할 가장 낮은 음(A4)과 음의 최소 길이(초). 길게 끄는 음절(data.sure의 'h') 안에서만 본다. */
const HEAD_MIDI = 69
const MIN_HEAD_NOTE = 0.15
const SECTION_TYPES = [
  [/전주|인트로/, 'intro'],
  [/간주/, 'interlude'],
  [/아웃트로|후주|엔딩/, 'outro'],
  [/프리/, 'prechorus'],
  [/후렴|코러스/, 'chorus'],
  [/브릿지/, 'bridge'],
  [/절/, 'verse'],
]

const { folder, id } = parseArgs(process.argv.slice(2))
if (!folder || !id || !/^[a-z0-9][a-z0-9-]*$/.test(id)) {
  fail('사용법: node scripts/import-lyric-sheet.mjs <압축을 푼 패키지 폴더> --id <영문 소문자, 숫자, -로 된 곡 id>')
}
if (!existsSync(folder)) fail(`폴더가 없어요: ${folder}`)

const htmlName = readdirSync(folder).find(
  (name) => name.endsWith('.html') && readFileSync(join(folder, name), 'utf8').includes(DATA_START),
)
if (!htmlName) fail('데이터가 든 가사지 HTML을 찾지 못했어요. 압축을 푼 폴더를 넘겨 주세요.')
const html = readFileSync(join(folder, htmlName), 'utf8')
const data = JSON.parse(between(html, DATA_START, '</script>'))

const mrFile = findMr(folder)
if (!mrFile) fail('MR 폴더에서 반주 파일을 찾지 못했어요.')
const tagged = [join(folder, 'original.mp3'), mrFile].filter((file) => existsSync(file))
const id3 = tagged.map((file) => ({ file, frames: readId3Frames(file) }))

const title = decodeEntities(between(html, '<h1>', '</h1>').trim()) || firstText(id3, 'TIT2')
const subtitle = html.slice(html.indexOf('</h1>')).match(/<p>([^<]*)<\/p>/)?.[1] ?? ''
const artist = subtitle.includes(' 원곡')
  ? decodeEntities(subtitle.slice(0, subtitle.indexOf(' 원곡')).trim())
  : firstText(id3, 'TPE1')
if (!title || !artist) fail('곡 제목이나 가수를 찾지 못했어요.')

const duration = data.dur
const notes = buildNotes(data)
const stats = { vibrato: 0, longTone: 0, bendUp: 0, bendDown: 0, tooShort: 0 }
markTechniques(data, notes, stats)
const registers = markRegisters(data, notes)
findBends(data.contour, notes, stats)
const { phrases, sections } = buildPhrasesAndSections(data, notes, duration)
const breaths = buildBreaths(data, notes)
const bars = data.bars.filter((time) => time >= 0 && time < duration)
const bpm = Math.round(fittedBpm(bars))

// 결과 쓰기. 다시 돌리면 같은 곡 폴더의 반주·커버를 새로 쓴다.
const outDir = join(OUTPUT_ROOT, id)
mkdirSync(outDir, { recursive: true })
for (const name of readdirSync(outDir)) {
  if (/^(backing|cover)\./.test(name)) rmSync(join(outDir, name))
}
const backingName = `backing${extname(mrFile).toLowerCase()}`
copyFileSync(mrFile, join(outDir, backingName))
const cover = id3.map(({ file, frames }) => ({ file, picture: pictureFrom(frames) })).find(({ picture }) => picture)
if (cover) writeFileSync(join(outDir, `cover.${cover.picture.ext}`), cover.picture.image)

const song = {
  id,
  title,
  artist,
  bpm,
  beatsPerBar: BEATS_PER_BAR,
  bars,
  duration,
  notes: notes.map(toSongNote),
  phrases,
  sections,
  breaths,
  audio: { backingUrl: backingName },
  ...(cover ? { coverUrl: `cover.${cover.picture.ext}` } : {}),
}
writeFileSync(join(outDir, 'song.json'), `${JSON.stringify(song, null, 1)}\n`)

// 가사지 표현 층: 음절 번호(i0~i1)로 적힌 표시와 줄 메모, 음절 세기(0~100), 발음
const sheet = {
  events: (data.ev ?? []).map(({ type, i0, i1, value, src }) => ({ type, i0, i1, value: value ?? null, src })),
  tips: (data.tips ?? []).map(({ i0, value, src }) => ({ i0, value, src })),
  intensity: data.int ?? [],
  pron: data.pron ?? [],
}
writeFileSync(join(outDir, 'sheet.json'), `${JSON.stringify(sheet)}\n`)

console.log(`${title} (${artist}) → ${relative(process.cwd(), outDir)}`)
console.log(
  `  음표 ${notes.length}개, 소절 ${phrases.length}개, 구간 ${sections.length}개, 마디 ${bars.length}개(${bpm} BPM), 소절 중간 숨 ${breaths.length}곳`,
)
console.log(
  `  비브라토 ${stats.vibrato}, 롱톤 ${stats.longTone}, 올림음 ${stats.bendUp}, 내림음 ${stats.bendDown}` +
    (stats.tooShort > 0 ? ` (음이 짧아 뺀 표시 ${stats.tooShort}개)` : ''),
)
console.log(`  표현 표시 ${sheet.events.length}개, 줄 메모 ${sheet.tips.length}개 → sheet.json`)
console.log(`  발성 표시(확실한 곳만): 가성 ${registers.falsetto}, 두성 구역 ${registers.head}` + (registers.found ? '' : ' (가사지에 발성 자료 없음)'))
console.log(`  반주 ${relative(folder, mrFile)} → ${backingName}, 커버 ${cover ? `${relative(folder, cover.file)}에서` : '없음'}`)

// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const args = { folder: null, id: null }
  for (let index = 0; index < argv.length; index++) {
    if (argv[index] === '--id') args.id = argv[++index] ?? null
    else args.folder = argv[index]
  }
  return args
}

function fail(message) {
  console.error(message)
  process.exit(1)
}

function between(text, start, end) {
  const from = text.indexOf(start)
  if (from < 0) return ''
  const to = text.indexOf(end, from + start.length)
  return to < 0 ? '' : text.slice(from + start.length, to)
}

function decodeEntities(text) {
  return text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&')
}

function round(value, digits = 3) {
  const scale = 10 ** digits
  return Math.round(value * scale) / scale
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = sorted.length >> 1
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/** 원키 MR. 이름에 0key가 든 파일을 먼저 고른다. */
function findMr(root) {
  const dir = join(root, 'MR')
  if (!existsSync(dir)) return null
  const files = readdirSync(dir).filter((name) => AUDIO_FILE.test(name))
  const name = files.find((file) => /(^|[^0-9])0key/i.test(file)) ?? files[0]
  return name ? join(dir, name) : null
}

/** 음절마다 음표를 펼친다. 음절 글자는 첫 음표에 붙이고, 나머지는 그 음절을 끄는 음이다. */
function buildNotes(source) {
  const result = []
  source.syl.forEach(([text], index) => {
    const parts = source.notes[index] ?? []
    if (parts.length === 0) fail(`음절 ${index}에 음표가 없어요.`)
    // 가사지의 세기는 원곡 보컬의 상대 세기(0~100). 0에 가까운 음도 막대가 보이게 아래를 막는다.
    const dynamics = round(Math.min(1, Math.max(0.2, (source.int[index] ?? 60) / 100)), 2)
    parts.forEach(([start, end, midi], part) => {
      result.push({ syllable: index, start, end, midi, lyric: part === 0 ? text : undefined, dynamics, techniques: new Set() })
    })
  })
  for (let index = 1; index < result.length; index++) {
    const previous = result[index - 1]
    const note = result[index]
    if (note.start < previous.start) fail(`음표 순서가 맞지 않아요(음절 ${note.syllable}).`)
    // 앞 음이 다음 음과 겹치면 앞 음을 다음 음 시작에서 끊는다
    if (note.start < previous.end) previous.end = note.start
    if (previous.end - previous.start < 0.01) fail(`음절 ${previous.syllable}의 음표가 너무 짧아요.`)
  }
  return result
}

/** 음절 범위 [i0, i1]에서 가장 긴 음 */
function longestNote(notes, i0, i1) {
  let best = null
  for (const note of notes) {
    if (note.syllable < i0 || note.syllable > i1) continue
    if (!best || note.end - note.start > best.end - best.start) best = note
  }
  return best
}

/**
 * 가사지의 비브라토(물결)와 길게 이어 끄는 음(→, sustain) 표시를 그 범위에서 가장 긴 음에 붙인다.
 * 밑줄 표시(hold)는 짧은 음절을 끝까지 채워 부르라는 뜻이라(대부분 0.5초 미만) 롱톤으로 옮기지 않는다.
 */
function markTechniques(source, notes, counts) {
  const rules = { vibrato: ['vibrato', MIN_VIBRATO_NOTE], sustain: ['longTone', MIN_LONG_TONE_NOTE] }
  for (const event of source.ev) {
    const rule = rules[event.type]
    if (!rule) continue
    const [technique, minLength] = rule
    const note = longestNote(notes, event.i0, event.i1)
    if (!note) continue
    if (note.end - note.start < minLength) {
      counts.tooShort += 1
      continue
    }
    if (!note.techniques.has(technique)) counts[technique] += 1
    note.techniques.add(technique)
  }
}

/**
 * 확실한 발성만 음표에 붙인다. 가사지의 data.sure는 음절마다 'f'(가성), 'h'(0.4초 넘게 끄는 음절), ''(모름)이다.
 * 'h' 음절에서는 A4 이상이고 너무 짧지 않은 음만 두성으로 본다. 흉성·믹스는 녹음만으로 가릴 수 없어 적지 않는다.
 */
function markRegisters(source, notes) {
  const counts = { falsetto: 0, head: 0, found: Array.isArray(source.sure) }
  if (!counts.found) return counts
  for (const note of notes) {
    const sure = source.sure[note.syllable]
    if (sure === 'f') note.register = 'falsetto'
    else if (sure === 'h' && note.midi >= HEAD_MIDI && note.end - note.start >= MIN_HEAD_NOTE) note.register = 'head'
    if (note.register) counts[note.register] += 1
  }
  return counts
}

/**
 * 원곡 음정 곡선(contour: dt초 간격, MIDI×10, 무성음은 -1)에서 올림음과 내림음을 찾는다.
 * 음 몸통이 음표 높이에 맞는 음만 본다. 머리가 1반음 넘게 낮으면 올림음, 꼬리가 1반음 넘게 낮으면 내림음.
 * 앞뒤 음으로 옮겨 가는 길이면(붙어 있는 더 낮은 음) 표현이 아니라 이음이므로 뺀다.
 */
function findBends(contour, notes, counts) {
  const { dt, v: frames } = contour
  const pitches = (from, to, midi) => {
    const values = []
    for (let frame = Math.ceil(from / dt); frame * dt < to && frame < frames.length; frame++) {
      const value = frames[frame] / 10
      // 무성음과 옥타브를 잘못 잡은 값은 뺀다
      if (frames[frame] > 0 && Math.abs(value - midi) <= 6) values.push(value)
    }
    return values
  }
  notes.forEach((note, index) => {
    const body = pitches(note.start + BEND_HEAD, note.end - BEND_TAIL, note.midi)
    if (body.length < 5 || Math.abs(median(body) - note.midi) > 0.5) return
    const previous = notes[index - 1]
    const next = notes[index + 1]
    const head = pitches(note.start, note.start + BEND_HEAD, note.midi)
    const freshStart = !previous || note.start - previous.end >= BEND_MIN_REST || previous.midi >= note.midi
    if (freshStart && head.length >= 3 && note.midi - median(head) >= BEND_MIN_SEMITONES) {
      note.techniques.add('bendUp')
      counts.bendUp += 1
    }
    const tail = pitches(note.end - BEND_TAIL, note.end, note.midi)
    const freshEnd = !next || next.start - note.end >= BEND_MIN_REST || next.midi >= note.midi
    if (freshEnd && tail.length >= 3 && note.midi - median(tail) >= BEND_MIN_SEMITONES) {
      note.techniques.add('bendDown')
      counts.bendDown += 1
    }
  })
}

function sectionType(label) {
  return SECTION_TYPES.find(([pattern]) => pattern.test(label))?.[1] ?? 'verse'
}

/**
 * 가사 줄을 소절로, 가사지 구간을 앱 구간으로 바꾼다.
 * 구간은 0초부터 곡 끝까지 빈틈없이 잇는다: 노래가 있는 구간은 첫 소절 시작에서,
 * 반주만 있는 구간은 앞 구간의 마지막 소절 끝에서 시작하고, 다음 구간 시작에서 끝난다.
 */
function buildPhrasesAndSections(source, notes, songEnd) {
  const lineOfSyllable = new Map()
  source.lines.forEach((line, index) => line.syl.forEach((syllable) => lineOfSyllable.set(syllable, index)))
  if (lineOfSyllable.size !== source.syl.length) fail('가사 줄에 들지 않은 음절이 있어요.')

  const lines = source.lines.map((line, index) => {
    const lineNotes = notes.filter((note) => lineOfSyllable.get(note.syllable) === index)
    const spaces = new Set(line.sp)
    const text = line.syl
      .map((syllable, k) => source.syl[syllable][0] + (spaces.has(syllable) && k < line.syl.length - 1 ? ' ' : ''))
      .join('')
    return {
      number: line.n,
      start: round(Math.min(source.syl[line.syl[0]][1], lineNotes[0].start)),
      lastEnd: Math.max(...lineNotes.map((note) => note.end)),
      text,
    }
  })

  // 구간 id: 같은 종류가 하나뿐이면 종류 이름, 여럿이면 번호를 붙인다(verse1, verse2)
  const types = source.sec.map((section) => sectionType(section.label))
  const seen = new Map()
  const groups = source.sec.map((section, index) => {
    const type = types[index]
    const n = (seen.get(type) ?? 0) + 1
    seen.set(type, n)
    const [first, last] = section.lines ?? [0, -1]
    return {
      id: types.filter((other) => other === type).length === 1 ? type : `${type}${n}`,
      label: section.label,
      type,
      lines: lines.filter((line) => line.number >= first && line.number <= last),
    }
  })
  const ordered = groups.flatMap((group) => group.lines)
  if (ordered.length !== lines.length) fail('구간에 들지 않은 가사 줄이 있어요.')
  if (ordered.some((line, index) => index > 0 && line.start < ordered[index - 1].lastEnd)) fail('가사 줄의 시간 순서가 맞지 않아요.')

  const phrases = []
  const sections = []
  let lastPhraseEnd = 0
  for (const group of groups) {
    const start = sections.length === 0 ? 0 : group.lines.length > 0 ? group.lines[0].start : lastPhraseEnd
    group.lines.forEach((line, k) => {
      const next = ordered[phrases.length + 1]
      const end = round(Math.min(line.lastEnd + PHRASE_TAIL, next?.start ?? songEnd))
      phrases.push({ id: `${group.id}-${k + 1}`, start: line.start, end, text: line.text })
      lastPhraseEnd = end
    })
    if (sections.length > 0) sections[sections.length - 1].end = start
    sections.push({ id: group.id, label: group.label, type: group.type, start, end: songEnd })
  }
  return { phrases, sections }
}

/** 소절 중간의 숨. 숨 바로 앞 음절의 마지막 음이 끝나는 시각. 줄 끝의 숨은 소절 경계라 적지 않는다. */
function buildBreaths(source, notes) {
  const lineEnds = new Set(source.lines.map((line) => line.syl.at(-1)))
  const syllables = new Set(source.ev.filter((event) => event.type === 'breath').map((event) => event.i0))
  return [...syllables]
    .filter((syllable) => !lineEnds.has(syllable))
    .map((syllable) => round(Math.max(...notes.filter((note) => note.syllable === syllable).map((note) => note.end))))
    .sort((a, b) => a - b)
}

/** 마디 시각에 맞춘 직선의 기울기로 구한 빠르기 */
function fittedBpm(times) {
  const n = times.length
  let sumX = 0
  let sumY = 0
  let sumXX = 0
  let sumXY = 0
  times.forEach((y, x) => {
    sumX += x
    sumY += y
    sumXX += x * x
    sumXY += x * y
  })
  const barLength = (n * sumXY - sumX * sumY) / (n * sumXX - sumX * sumX)
  return (60 * BEATS_PER_BAR) / barLength
}

function toSongNote(note) {
  const start = round(note.start)
  const techniques = TECHNIQUE_ORDER.filter((technique) => note.techniques.has(technique))
  return {
    start,
    duration: round(round(note.end) - start),
    midi: note.midi,
    ...(note.lyric ? { lyric: note.lyric } : {}),
    ...(note.register ? { register: note.register } : {}),
    dynamics: note.dynamics,
    ...(techniques.length ? { techniques } : {}),
  }
}

// --- ID3v2 태그(커버 그림, 제목·가수 대체용) --------------------------------

function synchsafe(buffer, offset) {
  return (buffer[offset] << 21) | (buffer[offset + 1] << 14) | (buffer[offset + 2] << 7) | buffer[offset + 3]
}

/** MP3 앞의 ID3v2.3/2.4 태그 프레임. 태그가 없거나 다루지 않는 형식이면 빈 배열. */
function readId3Frames(file) {
  const buffer = readFileSync(file)
  if (buffer.toString('latin1', 0, 3) !== 'ID3') return []
  const version = buffer[3]
  const flags = buffer[5]
  // 태그 전체 비동기화는 드물어서 다루지 않는다
  if ((version !== 3 && version !== 4) || flags & 0x80) return []
  const tagEnd = Math.min(buffer.length, 10 + synchsafe(buffer, 6))
  let offset = 10
  if (flags & 0x40) offset += version === 4 ? synchsafe(buffer, offset) : buffer.readUInt32BE(offset) + 4
  const frames = []
  while (offset + 10 <= tagEnd) {
    const frameId = buffer.toString('latin1', offset, offset + 4)
    if (!/^[A-Z0-9]{4}$/.test(frameId)) break
    const size = version === 4 ? synchsafe(buffer, offset + 4) : buffer.readUInt32BE(offset + 4)
    frames.push({ id: frameId, data: buffer.subarray(offset + 10, Math.min(tagEnd, offset + 10 + size)) })
    offset += 10 + size
  }
  return frames
}

function decodeText(encoding, bytes) {
  if (encoding === 0) return bytes.toString('latin1')
  if (encoding === 3) return bytes.toString('utf8')
  const bigEndian = encoding === 2 || (bytes[0] === 0xfe && bytes[1] === 0xff)
  return new TextDecoder(bigEndian ? 'utf-16be' : 'utf-16le').decode(bytes)
}

function firstText(tags, frameId) {
  for (const { frames } of tags) {
    const frame = frames.find((candidate) => candidate.id === frameId)
    if (!frame) continue
    const text = decodeText(frame.data[0], frame.data.subarray(1))
      .replace(/^﻿/, '')
      .replace(/\0+$/, '')
      .trim()
    if (text) return text
  }
  return ''
}

/** APIC 프레임의 그림. JPEG나 PNG가 아니면 null. */
function pictureFrom(frames) {
  const frame = frames.find((candidate) => candidate.id === 'APIC')
  if (!frame) return null
  const data = frame.data
  const encoding = data[0]
  const mimeEnd = data.indexOf(0, 1)
  if (mimeEnd < 0) return null
  // MIME 뒤 그림 종류 1바이트를 건너뛰고, 설명 문자열(UTF-16이면 0x00 0x00, 아니면 0x00으로 끝남)을 넘긴다
  let offset = mimeEnd + 2
  if (encoding === 1 || encoding === 2) {
    while (offset + 1 < data.length && !(data[offset] === 0 && data[offset + 1] === 0)) offset += 2
    offset += 2
  } else {
    offset = data.indexOf(0, offset) + 1
  }
  const image = data.subarray(offset)
  if (image[0] === 0xff && image[1] === 0xd8) return { ext: 'jpg', image }
  if (image[0] === 0x89 && image[1] === 0x50) return { ext: 'png', image }
  return null
}
