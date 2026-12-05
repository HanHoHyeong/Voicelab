import { demoPoints, noteLabel, stamp } from './audio.js';
import { readLocal, writeLocal } from './practice-data.js';

const vocalColors = {
  '흉성':'#a4f181',
  '믹스보이스':'#ffc075',
  '두성':'#83cefe',
  '가성':'#d6adff',
};
const guides = {
  'first-light':{
    voice:['흉성','흉성','흉성','흉성','믹스보이스','믹스보이스','두성','두성','흉성','가성','가성','흉성'],
    expression:{2:'음 유지',4:'올려 부르기',7:'비브라토',11:'비브라토'},
  },
  'soft-wave':{
    voice:['흉성','흉성','흉성','흉성','믹스보이스','두성','두성','믹스보이스','흉성','믹스보이스','가성','가성'],
    expression:{3:'음 유지',5:'올려 부르기',7:'비브라토',11:'비브라토'},
  },
};
const layers = {
  all:{lyrics:true,pitch:true,expression:true,voice:true},
  lyrics:{lyrics:true},
  pitch:{pitch:true},
  expression:{expression:true},
  voice:{voice:true},
};
const settingsKey = 'voicelab.comfort-range.v1.';
const supportedKeys = [-12,-5,0,3];
const rangeKey = profile => settingsKey + (profile?.id ?? 'guest');
const chartColors = {target:'#7dafa0',before:'#f9fbf5',after:'#c6f67c',expression:'#ffca8e'};
const keyName = shift => shift ? (shift > 0 ? '+' : '') + shift + '키' : '기본 키';
const namedRange = (low,high) => noteLabel(low) + ' ~ ' + noteLabel(high);
const select = selector => document.querySelector(selector);

export function recommendKey(melody,range) {
  if (!range || !melody.length) return null;
  return supportedKeys.map(shift => {
    const distances = melody.map(note => Math.max(0,range.low-note-shift,note+shift-range.high));
    return {
      shift,
      fit: distances.filter(distance => distance === 0).length,
      distance: distances.reduce((sum,distance) => sum+distance,0),
    };
  }).sort((a,b) => b.fit-a.fit || a.distance-b.distance || Math.abs(a.shift)-Math.abs(b.shift))[0];
}

function mark(label,color) {
  const item = document.createElement('span');
  const dot = item.appendChild(document.createElement('i'));
  dot.style.backgroundColor = color;
  item.append(label);
  return item;
}

function drawScore(canvas,data) {
  const {track,first,last,shift,layout,guide,before,after,time} = data;
  const {width,height} = canvas.getBoundingClientRect();
  if (!width || !height) return;
  const ratio = Math.min(window.devicePixelRatio || 1,2);
  const realWidth = Math.round(width*ratio);
  const realHeight = Math.round(height*ratio);
  if (canvas.width !== realWidth) canvas.width = realWidth;
  if (canvas.height !== realHeight) canvas.height = realHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(ratio,0,0,ratio,0,0);
  ctx.clearRect(0,0,width,height);
  const notes = track.melody.slice(first,last).map(note => note+shift);
  const low = Math.min(...notes)-2;
  const high = Math.max(...notes)+2;
  const left = 40, right = width-14, top = 16, bottom = height-24;
  const x = beat => left+(beat-first)/(last-first)*(right-left);
  const y = note => bottom-(Math.min(high,Math.max(low,note))-low)/(high-low)*(bottom-top);
  const cursor = x(time/track.beat);
  ctx.font = '11px system-ui, sans-serif';
  ctx.lineWidth = 1;
  ctx.fillStyle = '#a4b8b0';
  ctx.textAlign = 'left';
  for (let note=low;note<=high;note+=2) {
    ctx.strokeStyle = '#88b6a42c';
    ctx.beginPath(); ctx.moveTo(left,y(note)); ctx.lineTo(right,y(note)); ctx.stroke();
    ctx.fillText(noteLabel(note),5,y(note)+4);
  }
  for (let index=first;index<=last;index++) {
    const emphasis = index===last || track.phrases.some(phrase => phrase.first===index);
    if (emphasis) {
      ctx.textAlign = index===last ? 'right' : 'left';
      ctx.fillText(stamp(index*track.beat),x(index),height-7);
    }
    ctx.strokeStyle = emphasis ? '#709d8859' : '#71928427';
    ctx.beginPath(); ctx.moveTo(x(index),top); ctx.lineTo(x(index),bottom); ctx.stroke();
  }
  if (cursor >= left && cursor <= right) {
    ctx.fillStyle = '#c4f47715';
    ctx.fillRect(Math.max(left,cursor-5),top,Math.min(10,right-cursor+5),bottom-top);
  }
  notes.forEach((note,offset) => {
    const index = first+offset;
    ctx.strokeStyle = layout.voice ? vocalColors[guide?.voice[index]] ?? chartColors.target : chartColors.target;
    ctx.lineWidth = layout.voice ? 7 : 4;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x(index+.12),y(note)); ctx.lineTo(x(index+.84),y(note)); ctx.stroke();
    if (!layout.expression || !guide?.expression[index]) return;
    const expression = guide.expression[index];
    ctx.strokeStyle = chartColors.expression;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i=0;i<=24;i++) {
      const fraction = i/24;
      let delta = .44;
      if (expression==='비브라토') delta += Math.sin(fraction*Math.PI*6)*.22;
      if (expression==='올려 부르기') delta += fraction*.52;
      const point = [x(index+.14+fraction*.68),y(note+delta)];
      if (i===0) ctx.moveTo(...point);
      else ctx.lineTo(...point);
    }
    ctx.stroke();
  });
  if (layout.pitch) {
    for (const [points,color] of [[before,chartColors.before],[after,chartColors.after]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      let previous = -Infinity;
      for (const point of points) {
        const beat = point.t/track.beat;
        if (beat<first || beat>=last) continue;
        if (point.t-previous>track.beat*.29) {
          ctx.moveTo(x(beat),y(point.pitch));
          ctx.lineTo(x(beat)+.18,y(point.pitch));
        } else ctx.lineTo(x(beat),y(point.pitch));
        previous = point.t;
      }
      ctx.stroke();
    }
  }
  if (cursor >= left && cursor <= right) {
    ctx.strokeStyle = '#e2ff9c';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(cursor,top); ctx.lineTo(cursor,bottom); ctx.stroke();
  }
}

export function initStudio({profile,play,train,applyKey,redraw}) {
  const element = select('.studio');
  const canvas = select('#pitch-chart');
  const score = select('#studio-score');
  const views = [...element.querySelectorAll('[data-studio-view]')];
  const phrases = select('#studio-phrases');
  const playButton = select('#studio-play');
  const trainButton = select('#studio-train');
  const rangeForm = select('#studio-range-form');
  const rangeStatus = select('#studio-range-status');
  const rangeEdit = select('#studio-range-edit');
  const lowSelect = select('#studio-low');
  const highSelect = select('#studio-high');
  const keyApply = select('#studio-range-apply');
  let view = 'all';
  let currentTrack = '';
  let selected = null;
  let currentRecommendation;
  let previous;
  let renderedScore;
  let renderedNotes;
  let storedRangeKey = rangeKey(profile());
  const currentRange = () => readLocal(storedRangeKey,null);

  for (const picker of [lowSelect,highSelect]) {
    picker.replaceChildren(...Array.from({length:52},(_,index) => new Option(noteLabel(index+36),index+36)));
  }
  function closeRange() {
    rangeForm.hidden = true;
    rangeEdit.setAttribute('aria-expanded','false');
  }
  rangeEdit.addEventListener('click',() => {
    if (!rangeForm.hidden) return closeRange();
    const range = currentRange();
    lowSelect.value = String(range?.low ?? 57);
    highSelect.value = String(range?.high ?? 65);
    rangeStatus.textContent = '';
    rangeForm.hidden = false;
    rangeEdit.setAttribute('aria-expanded','true');
    lowSelect.focus();
  });
  rangeForm.addEventListener('submit',event => {
    event.preventDefault();
    const range = {low:Number(lowSelect.value),high:Number(highSelect.value)};
    if (range.low >= range.high) {
      rangeStatus.textContent = '높은 음을 낮은 음보다 높게 골라 주세요';
      return;
    }
    if (!writeLocal(storedRangeKey,range)) {
      rangeStatus.textContent = '음역을 저장할 수 없어요';
      return;
    }
    closeRange();
    rangeStatus.textContent = '이 기기에 편한 음역을 저장했어요';
    redraw();
    rangeEdit.focus();
  });
  keyApply.addEventListener('click',() => {
    if (currentRecommendation) applyKey(currentRecommendation.shift);
  });
  function updateRange(track,state) {
    const key = rangeKey(profile());
    if (key !== storedRangeKey) {
      storedRangeKey = key;
      closeRange();
      rangeStatus.textContent = '';
    }
    const range = currentRange();
    const low = Math.min(...track.melody)+state.shift;
    const high = Math.max(...track.melody)+state.shift;
    const recommendation = recommendKey(track.melody,range);
    select('#studio-range-song').textContent = '현재 곡 · '+namedRange(low,high);
    select('#studio-range-label').textContent = recommendation
      ? '내 음역 '+namedRange(range.low,range.high)+' · 추천 '+keyName(recommendation.shift)+' · '+recommendation.fit+'/'+track.melody.length+'음 포함'
      : '내가 편하게 부르는 최저음과 최고음을 저장해 보세요';
    currentRecommendation = recommendation;
    keyApply.hidden = !recommendation || recommendation.shift === state.shift;
    keyApply.disabled = state.busy || state.stage !== 0 || Boolean(state.duelId);
    rangeEdit.disabled = state.busy;
  }
  function choose(index) {
    selected = index;
    redraw();
  }
  phrases.addEventListener('click',event => {
    const button = event.target.closest('[data-studio-phrase]');
    if (button) choose(button.dataset.studioPhrase === 'all' ? null : Number(button.dataset.studioPhrase));
  });
  playButton.addEventListener('click',() => play(selected));
  trainButton.addEventListener('click',() => { if (selected !== null) train(selected); });
  for (const button of views) button.addEventListener('click',() => {
    view = button.dataset.studioView;
    for (const option of views) option.setAttribute('aria-pressed',String(option===button));
    redraw();
  });
  const expand = select('#studio-expand');
  const app = select('.coach-app');
  expand.hidden = !document.fullscreenEnabled;
  expand.addEventListener('click',async() => {
    try {
      if (document.fullscreenElement===app) await document.exitFullscreen();
      else await app.requestFullscreen();
    } catch {
      expand.textContent = '전체 화면을 열 수 없어요';
    }
  });
  document.addEventListener('fullscreenchange',() => {
    expand.textContent = document.fullscreenElement===app ? '전체 화면 닫기' : '전체 화면';
    redraw();
  });
  new ResizeObserver(redraw).observe(select('#studio-plot'));

  function render(track,state,live) {
    const layout = layers[view];
    if (!previous || previous.track !== track.id || previous.stage !== state.stage ||
      previous.phrase !== state.phrase || previous.entry !== state.entry) {
      selected = state.stage===0 && state.entry==='song' ? null : state.phrase;
    }
    previous = {track:track.id,stage:state.stage,phrase:state.phrase,entry:state.entry};
    if (currentTrack !== track.id) {
      currentTrack = track.id;
      phrases.replaceChildren(...['전곡',...track.phrases.map(item => item.title)].map((title,index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.studioPhrase = index===0 ? 'all' : String(index-1);
        button.textContent = title;
        return button;
      }));
    }
    const segment = track.phrases[selected];
    const first = live?.first ?? segment?.first ?? 0;
    const last = live?.last ?? segment?.last ?? track.melody.length;
    const end = last*track.beat;
    const start = first*track.beat;
    const time = Math.min(end,Math.max(start,live?.time ?? start));
    const activeNote = Math.min(last-1,Math.floor(time/track.beat+.0001));
    const guide = guides[track.id];
    const sample = state.mode==='sample';
    const preview = state.stage===0 && sample;
    const before = live?.kind==='capture' && live.target==='before' ? live.points
      : preview || (live?.kind==='playback' && sample) ? demoPoints(track,state.shift,first,last) : state.before;
    const after = live?.kind==='capture' && live.target==='after' ? live.points : state.stage===3 ? state.after : [];
    select('#studio-title').textContent = track.title;
    select('#studio-meta').textContent = '창작 연습곡 · '+track.tempo+' BPM · '+keyName(state.shift);
    select('#studio-badge').textContent = live?.kind==='capture' ? '실시간 마이크'
      : live?.kind==='playback' ? (live.repeats>1?'반복 '+live.iteration+'/'+live.repeats:'재생 중')
        : preview ? '샘플 미리보기' : sample ? '샘플 결과' : state.before.length ? '마이크 측정' : '마이크 준비';
    for (const button of phrases.children) {
      button.disabled = state.busy;
      button.setAttribute('aria-pressed',String(button.dataset.studioPhrase===(selected===null?'all':String(selected))));
    }
    playButton.disabled = state.busy;
    playButton.querySelector('span').textContent = segment ? '소절 반복' : '전곡 듣기';
    trainButton.hidden = !segment;
    trainButton.disabled = state.busy || Boolean(state.duelId);
    select('#studio-time').textContent = stamp(time-start);
    select('#studio-duration').textContent = stamp(end-start);
    select('#studio-progress').style.width = ((time-start)/(end-start)*100)+'%';
    score.dataset.view = view;

    const noteKey = [track.id,first,last,view].join('/');
    if (renderedNotes !== noteKey) {
      renderedNotes = noteKey;
      const lyrics = select('#studio-lyrics-track');
      lyrics.replaceChildren(...track.words.slice(first,last).map(word => {
        const item = document.createElement('span');
        item.textContent = word;
        return item;
      }));
      lyrics.style.setProperty('--notes',String(last-first));
    }
    const lyrics = select('#studio-lyrics-track');
    lyrics.hidden = !layout.lyrics || view==='lyrics';
    for (const [index,word] of [...lyrics.children].entries()) word.classList.toggle('is-current',first+index===activeNote);
    const lyricsOnly = select('#studio-lyrics-only');
    lyricsOnly.hidden = view!=='lyrics';
    if (view==='lyrics') {
      const line = track.phrases.find(item => item.first<=activeNote && activeNote<item.last);
      if (line) {
        const activeKey = track.id+'/'+activeNote;
        if (lyricsOnly.dataset.note!==activeKey) {
          lyricsOnly.dataset.note=activeKey;
          const word = document.createElement('strong');
          word.textContent = track.words[activeNote];
          lyricsOnly.replaceChildren(track.words.slice(line.first,activeNote).join(''),word,track.words.slice(activeNote+1,line.last).join(''));
        }
      }
    }
    const expression = select('#studio-expression');
    expression.hidden = !layout.expression;
    expression.textContent = guide?.expression[activeNote] ? '표현 가이드 · '+guide.expression[activeNote] : '표현 가이드 · 비브라토와 올림음 표시';
    const scoreKey = [view,Boolean(after.length),state.mode].join('/');
    if (scoreKey!==renderedScore) {
      renderedScore = scoreKey;
      const entries = layout.voice ? Object.entries(vocalColors).map(([label,color]) => mark(label,color)) : [];
      if (layout.pitch && !layout.voice) entries.push(mark('기준 음',chartColors.target));
      if (layout.pitch) entries.push(mark(sample?'샘플 음정':'부른 음정',chartColors.before));
      if (layout.pitch && after.length) entries.push(mark('다시 부른 음정',chartColors.after));
      if (layout.expression) entries.push(mark('표현 가이드',chartColors.expression));
      const legend = select('#studio-legend');
      legend.replaceChildren(...entries);
      legend.hidden = !entries.length;
    }
    select('#studio-guide').textContent = layout.voice ? '발성 색은 연습곡에 지정한 가이드예요'
      : layout.expression ? '곡에 지정한 표현을 음정 위에 표시해요' : '';
    if (view!=='lyrics') drawScore(canvas,{track,first,last,shift:state.shift,layout,guide,before,after,time});
    if (!live) updateRange(track,state);
  }
  return {render};
}
