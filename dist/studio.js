import { demoPoints, noteLabel, stamp } from './audio.js';
import { readLocal, writeLocal } from './practice-data.js';

// 발성 색과 발성 보기는 새 디자인에서 뺐다(docs/design/DESIGN.md, 노래 앱과 같음). 표현 가이드는 그대로 둔다
const guides = {
  'first-light':{expression:{2:'음 유지',4:'올려 부르기',7:'비브라토',11:'비브라토'}},
  'soft-wave':{expression:{3:'음 유지',5:'올려 부르기',7:'비브라토',11:'비브라토'}},
};
const layers = {
  // 전체 보기는 10차 시안처럼 기준 음 막대, 부른 음정, 가사만. 표현 표시는 표현 보기에서 본다
  all:{lyrics:true,pitch:true},
  lyrics:{lyrics:true},
  pitch:{pitch:true},
  expression:{expression:true},
};
// 목표 음에서 이만큼(센트) 안에 든 부분을 맞게 부른 것으로 칠한다. 소절 진단(audio.js)이 낮다·높다를 가르는 값과 같다
const hitCents = 37;
const settingsKey = 'voicelab.comfort-range.v1.';
const supportedKeys = [-12,-5,0,3];
const rangeKey = profile => settingsKey + (profile?.id ?? 'guest');
// 그림의 색은 tokens.css에서 읽는다. 기기의 밝기 설정이 바뀌면 값도 바뀐다
const token = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const chartColors = () => ({target:token('--track'),hit:token('--accent'),before:token('--text'),after:token('--text'),beforeOld:token('--text-faint'),expression:token('--text-muted'),grid:token('--border'),label:token('--text-muted'),cursor:token('--text-muted'),font:token('--font'),bar:parseFloat(token('--bar')) || 10,radius:parseFloat(token('--radius-bar')) || 3});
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

// 음정 막대 하나. 두께는 --bar, 모서리는 --radius-bar
function bar(ctx,from,to,middle,colors) {
  const height = colors.bar;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(from,middle-height/2,Math.max(0,to-from),height,colors.radius);
  else ctx.rect(from,middle-height/2,Math.max(0,to-from),height);
  ctx.fill();
}

function drawScore(canvas,data) {
  const {track,first,last,shift,layout,guide,before,after,take,time,live} = data;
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
  const colors = chartColors();
  ctx.font = '11px '+colors.font;
  ctx.lineWidth = 1;
  ctx.fillStyle = colors.label;
  ctx.textAlign = 'left';
  // 가로 기준선은 C·E·G♯(4반음마다)에만, 세로 선은 두지 않는다(10차 시안의 C4·E4 두 줄)
  for (let note=Math.ceil(low/4)*4;note<=high;note+=4) {
    ctx.strokeStyle = colors.grid;
    ctx.beginPath(); ctx.moveTo(left,y(note)); ctx.lineTo(right,y(note)); ctx.stroke();
    ctx.fillText(noteLabel(note),5,y(note)+4);
  }
  for (let index=first;index<=last;index++) {
    if (index!==last && !track.phrases.some(phrase => phrase.first===index)) continue;
    ctx.textAlign = index===last ? 'right' : 'left';
    ctx.fillText(stamp(index*track.beat),x(index),height-7);
  }
  notes.forEach((note,offset) => {
    const index = first+offset;
    ctx.fillStyle = colors.target;
    bar(ctx,x(index+.12),x(index+.84),y(note),colors);
  });
  // 맞게 부른 부분: 목표 음 가까이 머문 구간만 막대 위에 청록으로 칠한다. 이어진 구간은 막대 하나로 칠한다
  if (layout.pitch && take.length) {
    ctx.fillStyle = colors.hit;
    let run = null;
    const flush = () => {
      if (run) bar(ctx,x(run.start),x(run.end),y(track.melody[run.index]+shift),colors);
      run = null;
    };
    for (let i=1;i<take.length;i++) {
      const previous = take[i-1], point = take[i];
      const index = Math.floor(previous.t/track.beat);
      const target = track.melody[index]+shift;
      const near = point.t-previous.t<=track.beat*.29 && index>=first && index<last && Math.floor(point.t/track.beat)===index &&
        Math.abs(previous.pitch-target)*100<=hitCents && Math.abs(point.pitch-target)*100<=hitCents;
      if (!near) { flush(); continue; }
      const start = Math.max(index+.12,previous.t/track.beat), end = Math.min(index+.84,point.t/track.beat);
      if (end<=start) continue;
      if (run && run.index===index && start<=run.end+1e-6) run.end = Math.max(run.end,end);
      else { flush(); run = {index,start,end}; }
    }
    flush();
  }
  notes.forEach((note,offset) => {
    const index = first+offset;
    if (!layout.expression || !guide?.expression[index]) return;
    const expression = guide.expression[index];
    ctx.strokeStyle = colors.expression;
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
    for (const [points,color] of [[before,after.length?colors.beforeOld:colors.before],[after,colors.after]]) {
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
  // 지금 위치 선은 재생하거나 부르는 동안만 보인다
  if (live && cursor >= left && cursor <= right) {
    ctx.strokeStyle = colors.cursor;
    ctx.lineWidth = 2;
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
    const recommendation = recommendKey(track.melody,range);
    select('#studio-range-label').textContent = recommendation
      ? namedRange(range.low,range.high)+' · 추천 '+keyName(recommendation.shift) : '';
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
    view = layers[button.dataset.studioView] ? button.dataset.studioView : 'all';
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
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change',() => redraw());

  function render(track,state,live) {
    const layout = layers[view];
    if (!previous || previous.track !== track.id || previous.stage !== state.stage || previous.entry !== state.entry) {
      // 곡 분석과 소절 선택은 전곡을 보이고(10차 시안), 따라 부르기와 전후 비교는 고른 소절을 보인다
      selected = state.stage<=1 && state.entry==='song' ? null : state.phrase;
    } else if (previous.phrase !== state.phrase) selected = state.phrase;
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
    // 청록으로 칠할 부른 음정: 지금 부르는 중이면 그 음정, 아니면 마지막으로 부른 것. 샘플 미리보기와 곡 분석 전에는 칠하지 않는다
    const take = live?.kind==='capture' ? live.points : state.stage===0 ? [] : state.stage===3 && state.after.length ? state.after : state.before;
    select('#studio-title').textContent = track.title;
    select('#studio-meta').textContent = '창작 연습곡 · '+track.tempo+' BPM · '+keyName(state.shift);
    for (const button of phrases.children) {
      button.disabled = state.busy;
      button.setAttribute('aria-pressed',String(button.dataset.studioPhrase===(selected===null?'all':String(selected))));
    }
    playButton.disabled = state.busy;
    playButton.querySelector('span').textContent = segment ? '소절 반복' : '전곡 듣기';
    // 소절 바로 연습은 곡 분석 단계에서 소절을 골랐을 때만. 다른 단계는 단계 버튼이 같은 일을 한다
    trainButton.hidden = !segment || state.stage!==0;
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
    // 표현 보기에서만 지금 음의 표현 이름을 글자로 보인다
    const expression = select('#studio-expression');
    const expressionName = guide?.expression[activeNote];
    expression.hidden = view!=='expression' || !expressionName;
    expression.textContent = expressionName ? '표현 가이드 · '+expressionName : '';
    if (view!=='lyrics') drawScore(canvas,{track,first,last,shift:state.shift,layout,guide,before,after,take,time,live:Boolean(live)});
    if (!live) updateRange(track,state);
  }
  return {render};
}
