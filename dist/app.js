import { songs, listen, capture, demoPoints, summarize, noteLabel, stamp } from './audio.js';
import { activeProfile, initMember, openAccount, safe } from './member.js?v=20261209-1';
import {
  exportPracticeRecords, makeId, mergePracticeRecords, practiceKey, practiceRecords,
  readLocal as read, readPracticeFile, storePracticeRecords, writeLocal as write,
} from './practice-data.js';
import { canSendBoothResult, initBooth, places, showQr } from './booth.js?v=20261209-1';
import { conditionLabel, finishDuel, initScoreboard } from './scoreboard.js?v=20261209-1';
import { initStudio } from './studio.js';
import { initSongLibrary } from './catalog.js?v=20261209-2';
import { initMrCoach } from './mr-coach.js?v=20261208-1';
import { initCoachingReviews } from './coaching-reviews.js';

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const icon = name => '<svg aria-hidden="true"><use href="#'+name+'"/></svg>';
const button = (action,label,style='dark',symbol='') =>
  '<button type="button" class="btn btn-'+style+'" data-action="'+action+'">'+(symbol?icon(symbol):'')+label+'</button>';
const contactKey = 'hansodjeol.contact.v1';
const summaries = {low:'목표 음보다 낮아요',short:'음이 짧게 끊겼어요',high:'목표 음보다 높아요',steady:'음정이 비교적 안정적이에요'};
const state = {
  mode:'sample',song:0,shift:0,stage:0,phrase:1,before:[],after:[],ready:false,hums:0,busy:false,
  metrics:null,savedId:null,entry:'song',rate:.75,loops:2,recordId:null,recordedAt:null,duelId:null,duelResult:null,
};
let resetAfterCapture = false;
let studioLive = null;

const song = () => songs[state.song];
const phrase = () => song().phrases[state.phrase];
const sampleMode = () => state.mode === 'sample';
const isQuick = () => state.entry === 'phrase';
const option = (value,label,selected) => '<option value="'+value+'"'+(value===selected?' selected':'')+'>'+label+'</option>';
const pitchError = error => error === null ? '측정값 없음' : error+'센트';
const stats = () => song().phrases.map(p=>summarize(state.before,song(),state.shift,p.first,p.last));
function suggested() {
  const rank = {low:0,short:1,high:2,steady:3};
  return stats().map((value,id)=>({...value,id})).sort((a,b)=>rank[a.kind]-rank[b.kind] || a.score-b.score)[0].id;
}
function stageFocus() {
  const title = $('#stage-title');
  title?.setAttribute('tabindex','-1');
  title?.focus({preventScroll:true});
}
function signal(message='',error=false) {
  const feedback = $('#live-feedback');
  feedback.textContent = message;
  feedback.classList.toggle('error',error);
}
function go(step) {
  state.stage=step;
  render();
  signal();
  stageFocus();
}
function setControlsDisabled(disabled) {
  $$('#stage-content button,#stage-content select').forEach(element=>element.disabled=disabled || element.hasAttribute('data-duel-locked'));
}
function resetCoach() {
  Object.assign(state,{stage:0,before:[],after:[],ready:false,savedId:null,metrics:null,entry:'song',recordId:null,recordedAt:null,duelId:null,duelResult:null});
  signal();
}
async function working(action,initial='',rerender=true) {
  if (state.busy) return;
  const focused = document.activeElement?.dataset.action;
  setControlsDisabled(true);
  state.busy=true;
  signal(initial);
  drawChart();
  try { await action(); }
  catch (error) { signal(error.message || '다시 시도해 주세요',true); }
  finally {
    studioLive=null;
    state.busy=false;
    if (resetAfterCapture) {
      resetAfterCapture=false;
      resetCoach();
      render();
    } else if (rerender) render();
    else drawChart();
    setControlsDisabled(false);
    if (focused && (document.activeElement === document.body || document.activeElement?.disabled))
      $('#stage-content [data-action="'+focused+'"]')?.focus({preventScroll:true});
  }
}
function tick(text,at) {
  if (typeof at === 'number') signal(text+' · '+song().words[at]+' ('+noteLabel(song().melody[at]+state.shift)+')');
  else signal(text === '허밍' ? '지금 목표 음을 허밍해 보세요' : '시작까지 '+text+'초');
}
function actionRow(...items) { return '<div class="coach-actions">'+items.join('')+'</div>'; }
function secondary(action,label) { return '<button type="button" class="text-button" data-action="'+action+'">'+label+'</button>'; }

function beginView() {
  const quick = isQuick();
  const title = quick ? '연습할 소절부터 시작해요' : '먼저 한 곡을 골라요';
  const intro = quick ? '곡과 소절을 고르면 바로 그 부분의 목소리를 분석해요' : '창작 연습곡을 골라 부르고 마이크 모드에서는 헤드폰을 사용해 보세요';
  const locked = state.duelId ? ' data-duel-locked disabled' : '';
  const segmentField = quick ? '<div class="field-row"><label for="phrase-picker">연습할 소절</label><select id="phrase-picker"'+locked+'>'+
    song().phrases.map(p=>option(p.id,p.title+' · '+p.lyric,state.phrase)).join('')+'</select></div>' : '';
  const startLabel = sampleMode() ? (quick ? '샘플 소절 분석' : '샘플 분석 보기') : (quick ? '마이크로 소절 부르기' : '마이크로 부르기');
  return '<h3 id="stage-title">'+(state.duelId?'대결 조건으로 연습해요':title)+'</h3><p>'+
    (state.duelId?song().title+' · '+conditionLabel(state)+'<br>연습 결과를 저장하면 대결 점수가 기록돼요':intro)+'</p>'+
    '<div class="mode-toggle" aria-label="체험 방식"><button type="button" data-action="sample"'+locked+' aria-pressed="'+sampleMode()+'">'+icon('play')+' 샘플 체험</button><button type="button" data-action="microphone"'+locked+' aria-pressed="'+!sampleMode()+'">'+icon('mic')+' 마이크 체험</button></div>'+
    '<div class="field-row"><label for="song-picker">연습곡</label><select id="song-picker"'+locked+'>'+songs.map((track,i)=>option(i,track.title,state.song)).join('')+'</select>'+
    '<label for="key-picker">키</label><select id="key-picker"'+locked+'>'+[[-12,'−12'],[-5,'−5'],[0,'기본'],[3,'+3']].map(([key,label])=>option(key,label,state.shift)).join('')+'</select></div>'+
    segmentField+actionRow(button('listen-song',quick?'소절 들어보기':'멜로디 듣기','outline','headphones'),button('analyze',startLabel,'dark',sampleMode()?'arrow':'mic'),
      state.duelId?secondary('restart','대결 연습 나가기'):secondary('entry-toggle',quick?'전곡 분석으로 돌아가기':'소절 바로 연습'));
}
function chooseView() {
  const result = summarize(state.before,song(),state.shift);
  const values = stats();
  const recommend = suggested();
  return '<h3 id="stage-title"><span class="score-chip">'+result.score+'점</span> 연습할 소절을 골라요</h3><p>'+ (sampleMode()?'샘플 분석':'마이크 분석')+' · 음정 오차 '+pitchError(result.error)+' · 박자 '+result.timing+'점 · 음 유지 '+result.duration+'%</p>'+
    '<div class="phrase-picker" aria-label="녹음 타임라인">'+song().phrases.map((p,i)=>
      '<button type="button" class="phrase" data-action="phrase-'+i+'" aria-pressed="'+(state.phrase===i)+'"><span><strong>'+stamp(p.first*song().beat)+' · '+p.title+'</strong><small>'+p.lyric+' · '+summaries[values[i].kind]+'</small></span>'+(i===recommend?'<span class="tag">추천</span>':'')+'</button>').join('')+'</div>'+
    actionRow(button('train','이 소절 연습하기','dark','arrow'),secondary('restart','다른 곡 고르기'));
}
function practicePlayer() {
  return '<div class="practice-player"><div class="practice-player-title">'+icon('headphones')+'<strong>소절 반복 듣기</strong></div>'+
    '<div class="practice-player-fields"><label>재생 속도<select id="practice-speed">'+[[1,'원래 속도'],[.75,'느리게 · 75%'],[.5,'느리게 · 50%']].map(([rate,label])=>option(rate,label,state.rate)).join('')+'</select></label>'+
    '<label>반복<select id="practice-loops">'+[1,2,3].map(n=>option(n,n+'회',state.loops)).join('')+'</select></label>'+
    button('listen-practice','반복 재생','outline','play')+'</div>'+
    '<p>연습 후 비교는 처음과 같은 키와 속도로 진행해요</p></div>';
}
function trainView() {
  const issue = stats()[state.phrase];
  const voice = issue.kind === 'low' || issue.kind === 'high';
  const shortened = issue.kind === 'short';
  const ready = state.ready || !voice;
  const label = voice ? '<ol class="training-guide"><li>목표 음 '+noteLabel(song().melody[issue.focus]+state.shift)+'을 들어요</li><li>같은 높이로 허밍하고 음이 맞으면 가사를 붙여 불러요</li></ol>' :
    shortened ? '<ol class="training-guide"><li>소절 첫머리에 숨표를 두고 편하게 준비해요</li><li>호흡 시범을 본 뒤 마지막 음을 박자 끝까지 유지해요</li></ol>' :
    '<ol class="training-guide"><li>소절의 멜로디와 박자를 다시 들어요</li><li>같은 키에서 가사를 붙여 반복해요</li></ol>';
  return '<h3 id="stage-title">'+phrase().title+' · '+summaries[issue.kind]+'</h3><p>'+stamp(phrase().first*song().beat)+'–'+stamp(phrase().last*song().beat)+' · '+(shortened?'숨표 ♪ ':'')+phrase().lyric+'</p>'+label+practicePlayer()+
    actionRow(shortened?button('breath','호흡 시범','outline','play'):button('listen-target',voice?'목표 음 듣기':'소절 듣기','outline','headphones'),
      ready?button('repeat',sampleMode()?'샘플 다시 부르기':'같은 소절 다시 부르기','dark',sampleMode()?'arrow':'mic'):
      button('hum',sampleMode()?'샘플 허밍 결과':'허밍하기','dark',sampleMode()?'arrow':'mic'),secondary('back','소절 다시 선택'));
}
function resultView() {
  const a=state.metrics.before, b=state.metrics.after;
  const difference = a.error !== null && b.error !== null ? a.error-b.error : 0;
  const caption = difference > 0 ? '목표 음과의 차이가 '+difference+'센트 줄었어요' : '같은 키에서 다시 부른 결과를 비교해요';
  const score = Number.isInteger(b.score) ? '<span class="score-chip">'+b.score+'점</span> ' : '';
  return '<h3 id="stage-title">'+phrase().title+' 연습 결과</h3><p>'+caption+'<br>100센트는 반음이에요</p>'+
    (score ? '<p class="result-score">'+score+'다시 부른 소절 점수</p>' : '')+
    '<div class="result-grid"><div>목표 음과의 차이<strong>'+pitchError(a.error)+' → '+pitchError(b.error)+'</strong>센트가 작을수록 목표 음에 가까워요</div><div>음 유지<strong>'+a.duration+'% → '+b.duration+'%</strong>기준 길이 대비</div></div>'+
    actionRow(button('save',state.savedId?'기록 저장됨':'기록 저장','dark','check'),button('share','결과 공유','outline','arrow-up'),
      state.before.length && canSendBoothResult() ? button('booth-result','부스 결과 QR','outline') : '',
      state.duelResult ? button('duel-result','대결 결과 보기','outline') : '',
      secondary('again',state.before.length?'다시 연습':'이어서 연습'),secondary('restart','처음으로'),secondary('history','연습 기록 보기'));
}
function render() {
  const views = [beginView,chooseView,trainView,resultView];
  $('#stage-content').innerHTML=views[state.stage]();
  const labels = isQuick()?['소절 선택','소절 분석','따라 부르기','전후 비교']:['곡 분석','소절 선택','따라 부르기','전후 비교'];
  $$('.stepper li').forEach((li,index)=>{
    li.querySelector('.step-label').textContent=labels[index];
    li.classList.toggle('is-active',index===state.stage);
    li.classList.toggle('is-done',index<state.stage);
    if (index===state.stage) li.setAttribute('aria-current','step');
    else li.removeAttribute('aria-current');
  });
  updateHistoryCount();
  drawChart();
}

function drawChart() {
  studio.render(song(),state,studioLive);
}

function selectMode(mode) {
  state.mode=mode;
  render();
  signal();
  $('#stage-content [data-action="'+mode+'"]')?.focus({preventScroll:true});
}
function playStudio(index) {
  const track=song();
  const segment=track.phrases[index];
  const first=segment?.first ?? 0;
  const last=segment?.last ?? track.melody.length;
  const rate=segment ? state.rate : 1;
  const repeats=segment ? state.loops : 1;
  return working(async()=>{
    await listen(track,state.shift,first,last,false,{rate,repeats,onFrame(frame) {
      studioLive={kind:'playback',first,last,repeats,...frame};
      drawChart();
    }});
    signal(segment?'소절 반복을 마쳤어요':'전곡 재생을 마쳤어요');
  },segment?Math.round(rate*100)+'% 속도로 '+repeats+'회 재생 중':'전곡 재생 중',false);
}
async function measureStudio(first,last,target) {
  if (matchMedia('(max-width: 760px)').matches) $('.studio').scrollIntoView({block:'start'});
  try {
    return await capture(song(),state.shift,first,last,tick,{onFrame(frame) {
      studioLive={kind:'capture',first,last,target,...frame};
      drawChart();
    }});
  } finally {
    studioLive=null;
  }
}
async function onAction(action) {
  if (state.busy) return;
  if (action==='sample'||action==='microphone') return selectMode(action);
  if (action==='entry-toggle') { state.entry=isQuick()?'song':'phrase';return go(0); }
  if (action==='listen-song') return playStudio(isQuick()?state.phrase:null);
  if (action==='listen-practice') return playStudio(state.phrase);
  if (action==='analyze') return working(async ()=>{
    const quick = isQuick();
    const {first,last} = quick ? phrase() : {first:0,last:song().melody.length};
    state.before=sampleMode()?demoPoints(song(),state.shift,first,last):await measureStudio(first,last,'before');
    if(!quick)state.phrase=suggested();
    Object.assign(state,{after:[],savedId:null,ready:false,hums:0});
    go(quick?2:1);
  },sampleMode()?'샘플 분석 중':'마이크 연결 중');
  if (action.startsWith('phrase-')) {
    state.phrase=Number(action.at(-1)); render();
    $('#stage-content [data-action="'+action+'"]').focus({preventScroll:true});
    return;
  }
  if (action==='train'||action==='again') {
    if (!state.before.length) { state.entry='phrase';return go(0); }
    state.ready=false;state.hums=0;state.savedId=null;return go(2);
  }
  if (action==='back') return go(isQuick()?0:1);
  if (action==='restart') { resetCoach(); return go(0); }
  if (action==='breath') return $('#breath-dialog').showModal();
  if (action==='listen-target') return working(async()=>{
    const issue=stats()[state.phrase], single=['low','high'].includes(issue.kind);
    await listen(song(),state.shift,single?issue.focus:phrase().first,phrase().last,single);
    signal();
  },'목표 음 재생 중',false);
  if (action==='hum') return working(async()=>{
    const issue=stats()[state.phrase];
    let cents;
    if (sampleMode()) {
      state.hums++;
      cents=state.hums===1?(issue.kind==='high'?49:-53):-14;
    } else {
      const points=await capture(song(),state.shift,issue.focus,issue.focus+1,tick,{humming:true});
      const deviations=points.map(point=>(point.pitch-song().melody[issue.focus]-state.shift)*100).sort((a,b)=>a-b);
      cents=Math.round(deviations[Math.floor(deviations.length/2)]);
    }
    state.ready=Math.abs(cents)<=40;
    signal(state.ready?'목표 음에 가까워졌으니 가사를 붙여 불러 보세요':('목표보다 '+Math.abs(cents)+'센트 '+(cents<0?'낮아요':'높아요')+' 다음에는 목표 음을 다시 듣고 맞춰 보세요'));
  },'허밍을 준비해 주세요');
  if (action==='repeat') return working(async()=>{
    const p=phrase();
    state.after=sampleMode()?demoPoints(song(),state.shift,p.first,p.last,true):await measureStudio(p.first,p.last,'after');
    state.metrics={before:summarize(state.before,song(),state.shift,p.first,p.last),after:summarize(state.after,song(),state.shift,p.first,p.last)};
    state.savedId=null;
    state.recordId=makeId();
    state.recordedAt=new Date().toISOString();
    state.duelResult=null;
    go(3);
  },'다시 부를 준비를 해주세요');
  if (action==='save') return saveResult();
  if (action==='share') return shareResult();
  if (action==='booth-result') {
    const url = booth.resultUrl(recordFromState());
    if (!url) return signal('부스 연결 QR을 새로 만든 뒤 결과를 전송해 주세요',true);
    return openShare(url,'부스 결과 QR','연결한 휴대폰 카메라로 QR을 열어 성장기록에 저장하세요');
  }
  if (action==='duel-result') {
    navigateTo('community');
    return scoreboard.showDuel(state.duelResult);
  }
  if (action==='history') return openHistory();
}
$('#stage-content').addEventListener('click',event=>{
  const action=event.target.closest('[data-action]')?.dataset.action;
  if(action)onAction(action);
});
$('#stage-content').addEventListener('change',event=>{
  const {id,value}=event.target;
  if(id==='song-picker'){
    state.song=Number(value);
    songLibrary.markOriginal(state.song);
    render();$('#song-picker').focus({preventScroll:true});return;
  }
  if(id==='key-picker')state.shift=Number(value);
  if(id==='phrase-picker')state.phrase=Number(value);
  if(id==='practice-speed')state.rate=Number(value);
  if(id==='practice-loops')state.loops=Number(value);
  drawChart();
});

function recordFromState() {
  return {
    id:state.savedId??state.recordId??makeId(),date:state.recordedAt??new Date().toISOString(),
    song:state.song,phrase:state.phrase,shift:state.shift,mode:state.mode,metrics:state.metrics,
  };
}
function saveResult() {
  if(state.savedId && !state.duelId) { signal('이미 저장한 기록이에요');return; }
  const record=recordFromState();
  const profile=activeProfile();
  try {
    if (!state.savedId) mergePracticeRecords(profile,[record]);
  } catch (error) {
    signal(error.message,true);
    return;
  }
  state.savedId=record.id;
  let message = profile ? '내 성장기록에 저장했어요' : '이 브라우저의 게스트 기록에 저장했어요';
  let error = false;
  if (state.duelId) {
    try {
      state.duelResult = finishDuel(profile,state.duelId,record);
      message = state.duelResult ? '성장기록과 대결 결과를 저장했어요' : '이 연습은 성장기록에만 저장했어요';
      state.duelId = null;
    } catch (failure) { message = failure.message; error = true; }
  }
  render();
  showHistory();
  scoreboard.refresh();
  signal(message,error);
  $('#stage-content [data-action="save"]')?.focus({preventScroll:true});
}
function updateHistoryCount(){
  const count=practiceRecords(activeProfile()).length;
  $('#history-count').textContent=count;
  $('#history-count').hidden=!count;
}
function applyRecord(record,step=3) {
  if (state.busy) return;
  if (currentPage !== 'coach') navigateTo('coach');
  showOriginal(record.song);
  Object.assign(state,{song:record.song,shift:record.shift,phrase:record.phrase,mode:record.mode,metrics:record.metrics,
    savedId:record.id||null,recordedAt:record.date??null,recordId:null,duelId:null,duelResult:null,before:[],after:[],entry:'phrase'});
  go(step);
  $('#coach').scrollIntoView({behavior:'smooth'});
}
function startScorePractice(condition,duelId=null) {
  if (state.busy) {
    $('#scoreboard-status').textContent='진행 중인 코칭을 마치면 이 조건으로 연습할 수 있어요';
    return;
  }
  if (currentPage !== 'coach') navigateTo('coach');
  showOriginal(condition.song);
  resetCoach();
  Object.assign(state,condition,{entry:'phrase',duelId});
  go(0);
  $('#coach').scrollIntoView();
}

function showOriginal(index) {
  mrCoach.hide();
  $('#reference-coach').hidden=false;
  songLibrary.markOriginal(index);
}
let historyGroup = 'all';
const historyKey = record => [record.song,record.phrase,record.shift,record.mode].join('/');
const formatKey = shift => shift===0?'기본 키':(shift>0?'+':'')+shift+'키';
const historyLabel = record => [
  songs[record.song].title,songs[record.song].phrases[record.phrase].title,formatKey(record.shift),record.mode==='sample'?'샘플':'마이크'
].join(' · ');
const historyDate = new Intl.DateTimeFormat('ko-KR',{dateStyle:'long',timeStyle:'short'});
function historyTime(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())?'시각 정보 없음':historyDate.format(date);
}
function openHistory() {
  if(state.busy)return;
  navigateTo('growth');
}
function trendMarkup(records) {
  const points = records.filter(r=>Number.isFinite(r.metrics.after.error)).slice(0,8).reverse();
  if (points.length<2) return '<p class="trend-empty">같은 곡과 소절을 같은 키와 방식으로 두 번 이상 연습하고 저장하면 음정이 어떻게 달라졌는지 볼 수 있어요</p>';
  const values = points.map(r=>r.metrics.after.error);
  const max = Math.max(10,...values)*1.15;
  const coords = values.map((v,i)=>({x:24+i/(values.length-1)*272,y:86-(Math.max(0,v)/max)*61}));
  const segments = coords.map(({x,y})=>x.toFixed(2)+','+y.toFixed(2)).join(' ');
  const first = values[0], latest = values.at(-1);
  const label = '최근 '+values.length+'회 연습 후 음정 오차: '+values.map(pitchError).join(' ');
  return '<div class="history-trend"><div class="history-trend-head"><div><strong>연습 후 음정 오차</strong><p>'+safe(historyLabel(points.at(-1)))+'</p></div>'+
    '<span>'+latest+' <small>센트</small></span></div>'+
    '<svg class="history-plot" viewBox="0 0 320 108" role="img" aria-label="'+safe(label)+'">'+
    '<path class="trend-grid" d="M24 25h272 M24 55h272 M24 86h272"/><polyline class="trend-line" points="'+segments+'"/>'+
    coords.map(({x,y})=>'<circle class="trend-point" cx="'+x+'" cy="'+y+'" r="4"/>').join('')+
    '<text x="24" y="103">첫 기록</text><text x="296" y="103" text-anchor="end">최근 기록</text></svg>'+
    '<div class="trend-summary"><span>최근 '+points.length+'회 · '+pitchError(first)+' → '+pitchError(latest)+'</span><span>낮을수록 목표 음에 가까워요</span></div></div>';
}
function showHistory() {
  const profile = activeProfile();
  const records = practiceRecords(profile);
  $('#growth-intro').textContent = profile
    ? profile.name+' 님의 연습 결과가 이 브라우저에 저장돼요'
    : '로그인 없이 저장한 연습 기록이에요';
  $('#sync-actions').hidden = !profile;
  $('#sync-sign-in').hidden = Boolean(profile);
  $('#sync-export').disabled = !records.length;
  $('#sync-guest').hidden = !profile || !practiceRecords(null).length;
  const groups = new Map();
  for(const record of records) {
    const key=historyKey(record);
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(record);
  }
  if (historyGroup!=='all' && !groups.has(historyGroup)) historyGroup='all';
  const filter = $('#history-filter');
  filter.hidden = groups.size<2;
  $('#history-group').innerHTML = option('all','전체 기록',historyGroup)+[...groups].map(([key,items])=>option(key,safe(historyLabel(items[0])),historyGroup)).join('');
  const shown = historyGroup==='all' ? records : groups.get(historyGroup);
  const trend = historyGroup==='all' ? (groups.values().next().value??[]) : shown;
  const microphoneCount = shown.filter(record=>record.mode==='microphone').length;
  $('#growth-stats').innerHTML = [
    ['저장한 연습',shown.length+'회'],
    ['마이크 연습',microphoneCount+'회'],
    ['최근 기록',shown.length?safe(historyTime(shown[0].date)):'기록 없음'],
  ].map(([label,value])=>'<div><dt>'+label+'</dt><dd>'+value+'</dd></div>').join('');
  $('#history-trend').innerHTML = records.length ? trendMarkup(trend) : '';
  $('#history-list').innerHTML = shown.length ? shown.map(record=>{
    const key=safe(record.id), before=pitchError(record.metrics.before.error), after=pitchError(record.metrics.after.error);
    const source = record.booth ? ' · 부스 QR · '+safe(places.find(place=>place.id===record.booth)?.title ?? record.booth) : '';
    return '<div class="history-entry"><div><strong>'+safe(historyLabel(record))+'</strong><p>'+safe(historyTime(record.date))+' · '+before+' → '+after+source+'</p></div>'+
      '<div class="history-actions"><button type="button" class="text-button" data-record="'+key+'">보기</button><button type="button" class="text-button" data-practice="'+key+'">이어 연습</button><button type="button" class="text-button" data-remove="'+key+'">삭제</button></div></div>';
  }).join('') : '<p class="empty">아직 저장한 연습 기록이 없어요 <a class="text-button" href="#coach">코칭 체험 시작</a></p>';
}
$('#open-history').addEventListener('click',openHistory);
$('#history-group').addEventListener('change',event=>{historyGroup=event.target.value;showHistory();});
$('#history-list').addEventListener('click',event=>{
  const target=event.target.closest('button');
  if(!target)return;
  const profile=activeProfile();
  const records=practiceRecords(profile);
  if(target.dataset.remove) {
    if (!storePracticeRecords(profile,records.filter(r=>r.id!==target.dataset.remove))) {
      $('#growth-status').textContent='연습 기록을 삭제할 수 없어요';
      return;
    }
    if (state.savedId===target.dataset.remove) {state.savedId=null;render();}
    showHistory();
    updateHistoryCount();
    scoreboard.refresh();
    $('#growth-status').textContent='연습 기록을 삭제했어요';
    $('#history-list button')?.focus();
    return;
  }
  const selected=records.find(r=>r.id===(target.dataset.record??target.dataset.practice));
  if(!selected || state.busy)return;
  applyRecord(selected,target.dataset.practice ? 0 : 3);
});

const syncForm = $('#sync-import');
const syncStatus = $('#sync-status');
function importRecords(profile, records) {
  const {added,skipped} = mergePracticeRecords(profile,records);
  historyGroup = 'all';
  showHistory();
  updateHistoryCount();
  scoreboard.refresh();
  syncStatus.textContent = skipped ? '중복된 기록 '+skipped+'개를 건너뛰고 '+added+'개를 가져왔어요' : added+'개를 가져왔어요';
}
syncForm.addEventListener('submit',async event=>{
  event.preventDefault();
  const profile = activeProfile();
  if (!profile) return openAccount();
  const submit = syncForm.querySelector('button');
  submit.disabled = true;
  syncStatus.textContent = '기록 파일을 읽는 중이에요';
  try {
    const records = await readPracticeFile(syncForm.elements.file.files[0]);
    if (activeProfile()?.id !== profile.id) return;
    importRecords(profile,records);
    syncForm.reset();
  } catch (error) {
    if (activeProfile()?.id === profile.id) syncStatus.textContent = error.message;
  } finally {
    submit.disabled = false;
  }
});
$('#sync-guest').addEventListener('click',()=>{
  const profile = activeProfile();
  if (!profile) return openAccount();
  try { importRecords(profile,practiceRecords(null)); }
  catch (error) { syncStatus.textContent = error.message; }
});
$('#sync-export').addEventListener('click',()=>{
  const profile = activeProfile();
  if (!profile) return openAccount();
  const records = practiceRecords(profile);
  if (!records.length) return;
  const url = URL.createObjectURL(new Blob([exportPracticeRecords(records)],{type:'application/json'}));
  const link = Object.assign(document.createElement('a'),{href:url,download:'voicelab-practice.json'});
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
  syncStatus.textContent = records.length+'개의 기록을 파일로 내보냈어요';
});
window.addEventListener('storage',event=>{
  if (event.key === null || event.key === practiceKey(activeProfile())) {
    showHistory();
    updateHistoryCount();
    scoreboard.refresh();
  }
});

function resultUrl(record) {
  const base=new URL(location.href);
  base.hash='result='+[record.song,record.phrase,record.shift,record.mode==='sample'?0:1,
    record.metrics.before.error??-1,record.metrics.after.error??-1,record.metrics.before.duration,record.metrics.after.duration].join(',');
  return base.href;
}
function sharedRecord() {
  if(!location.hash.startsWith('#result='))return null;
  const fields=location.hash.slice(8).split(',');
  if(fields.length!==8||!fields.every(value=>/^-?\d+$/.test(value)))return null;
  const [index,segment,shift,mode,oldError,newError,oldDuration,newDuration]=fields.map(Number);
  if(!songs[index]?.phrases[segment]||![-12,-5,0,3].includes(shift)||![0,1].includes(mode)||
    [oldError,newError].some(x=>x< -1||x>6000)||[oldDuration,newDuration].some(x=>x<0||x>100))return null;
  return {song:index,phrase:segment,shift,mode:mode?'microphone':'sample',metrics:{before:{error:oldError===-1?null:oldError,duration:oldDuration},after:{error:newError===-1?null:newError,duration:newDuration}}};
}
function shareResult() {
  openShare(resultUrl(recordFromState()),'연습 결과 공유','공유 링크에서 연습한 곡의 소절과 전후 결과를 확인할 수 있어요');
}
function openShare(url,title,description) {
  $('#share-title').textContent=title;
  $('#share-description').textContent=description;
  $('#share-url').value=url;
  $('#share-status').textContent=/^(localhost|127\.0\.0\.1)$/.test(new URL(url).hostname)?'로컬 주소는 이 서버를 실행 중인 기기에서 열 수 있어요':'';
  showQr($('#qr-image'),url,title+' 코드');
  $('#share-dialog').showModal();
}
async function copyText(text) {
  if(navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return; }
  const field=Object.assign(document.createElement('textarea'),{value:text});
  (document.querySelector('dialog[open]')??document.body).append(field);field.select();
  const copied=document.execCommand('copy');field.remove();
  if(!copied)throw new Error('복사할 수 없어요');
}
$('#copy-share').addEventListener('click',async()=>{
  try { await copyText($('#share-url').value);$('#share-status').textContent='공유 링크를 복사했어요'; }
  catch { $('#share-url').select();$('#share-status').textContent='선택된 주소를 직접 복사해 주세요'; }
});


const locateBooths = $('#locate-booths');
const locatorStatus = $('#locator-status');
const distanceFormat = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });
const foldPlace = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
let region = '전체';
let selectedPlace = places[0]?.id ?? '';
let boothDistances = new Map();

function straightLineDistance(origin, place) {
  const radians = Math.PI / 180;
  const latDelta = (place.latitude - origin.latitude) * radians;
  const lonDelta = (place.longitude - origin.longitude) * radians;
  const a = Math.sin(latDelta / 2) ** 2
    + Math.cos(origin.latitude * radians) * Math.cos(place.latitude * radians) * Math.sin(lonDelta / 2) ** 2;
  const earthRadiusKm = 6371;
  return 2 * earthRadiusKm * Math.asin(Math.sqrt(Math.min(1, a)));
}

function renderPlaces(focus = false) {
  const query = foldPlace($('#booth-search').value);
  const shown = places.filter(place =>
    (region === '전체' || place.region === region)
    && foldPlace([place.region, place.title, place.area, place.query].join(' ')).includes(query)
  );
  if (boothDistances.size) shown.sort((a, b) => boothDistances.get(a.id) - boothDistances.get(b.id));
  if (!shown.some(place => place.id === selectedPlace)) selectedPlace = shown[0]?.id ?? '';

  $('#location-results').innerHTML = shown.length ? shown.map(place => {
    const distance = boothDistances.get(place.id);
    const label = distance === undefined ? '예시' : distanceFormat.format(distance) + ' km · 예시';
    return '<button class="location-entry" type="button" data-place="'+place.id+'" aria-pressed="'+(place.id===selectedPlace)+'">'
      + icon('pin') + '<span><strong>'+place.title+'</strong><small>'+place.area+'</small></span><span class="tag">'+label+'</span></button>';
  }).join('') : '<p class="empty">검색 조건에 맞는 장소가 없어요</p>';

  const selected = shown.find(place => place.id === selectedPlace);
  const distance = boothDistances.get(selectedPlace);
  $('#map-label').hidden = !selected;
  $('#map-title').textContent = selected?.title ?? '검색 결과가 없어요';
  $('#map-address').textContent = selected?.area ?? '검색어나 지역을 바꿔 보세요';
  $('#map-distance').hidden = distance === undefined;
  $('#map-distance').textContent = distance === undefined ? '' : '내 위치에서 직선거리 약 ' + distanceFormat.format(distance) + ' km';

  const mapLink = $('#map-link');
  const marker = $('#map-card .map-marker');
  mapLink.hidden = !selected;
  marker.hidden = !selected;
  if (selected) {
    mapLink.href = 'https://map.naver.com/p/search/' + encodeURIComponent(selected.query);
    marker.style.left = selected.x + '%';
    marker.style.top = selected.y + '%';
  } else {
    mapLink.removeAttribute('href');
  }
  if (focus) $('[data-place="'+selectedPlace+'"]')?.focus({ preventScroll:true });
}

locateBooths.addEventListener('click', () => {
  const unavailable = '현재 위치를 확인할 수 없어요 지역이나 역 이름으로 찾아보세요';
  if (!navigator.geolocation) {
    locatorStatus.textContent = unavailable;
    return;
  }
  locateBooths.disabled = true;
  locatorStatus.textContent = '현재 위치를 확인하는 중이에요';
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    boothDistances = new Map(places.map(place => [place.id, straightLineDistance(coords, place)]));
    selectedPlace = '';
    renderPlaces();
    locatorStatus.textContent = '현재 검색 결과를 직선거리 기준으로 정렬했어요';
    locateBooths.disabled = false;
  }, error => {
    boothDistances.clear();
    renderPlaces();
    locatorStatus.textContent = error.code === 1
      ? '위치 접근이 꺼져 있어요 지역이나 역 이름으로 찾아보세요'
      : unavailable;
    locateBooths.disabled = false;
  }, { timeout:8000, maximumAge:60000 });
});

$('#booth-search').addEventListener('input', () => renderPlaces());
$('#booths .filter-row').addEventListener('click', event => {
  const target = event.target.closest('[data-region]');
  if (!target) return;
  region = target.dataset.region;
  $$('#booths [data-region]').forEach(element => element.setAttribute('aria-pressed', String(element === target)));
  renderPlaces();
});
$('#location-results').addEventListener('click', event => {
  const target = event.target.closest('[data-place]');
  if (target) {
    selectedPlace = target.dataset.place;
    renderPlaces(true);
  }
});

const contactForm=$('#contact-form');
const contactData=()=>Object.fromEntries(new FormData(contactForm));
$('#open-contact').addEventListener('click',()=>{
  const draft=read(contactKey,null);
  if(draft)Object.entries(draft).forEach(([key,value])=>{if(contactForm.elements.namedItem(key))contactForm.elements.namedItem(key).value=value;});
  $('#contact-status').textContent='';
  $('#contact-dialog').showModal();
});
contactForm.addEventListener('submit',event=>{
  event.preventDefault();
  $('#contact-status').textContent=write(contactKey,contactData())?'문의 초안을 이 브라우저에 저장했어요':'이 브라우저에 초안을 저장할 수 없어요';
});
$('#copy-contact').addEventListener('click',async()=>{
  if(!contactForm.reportValidity())return;
  const form=contactData();
  try {await copyText('['+form.category+'] '+form.subject+'\n\n'+form.message);$('#contact-status').textContent='문의 내용을 복사했어요';}
  catch {$('#contact-status').textContent='문의 내용을 직접 선택해 복사해 주세요';}
});

let breathTimers=[];
function stopBreath(){
  breathTimers.forEach(id=>clearTimeout(id));breathTimers=[];
  $('.breath-demo').classList.remove('inhale','exhale');
  $('#breath-state').textContent='준비';
}
$('#play-breath').addEventListener('click',()=>{
  stopBreath();
  $('.breath-demo').classList.add('inhale');$('#breath-state').textContent='편하게 들이쉬기';
  breathTimers.push(setTimeout(()=>{ $('.breath-demo').classList.remove('inhale');$('.breath-demo').classList.add('exhale');$('#breath-state').textContent='스 소리 내기'; },2100));
  breathTimers.push(setTimeout(stopBreath,6500));
});
$('#breath-dialog').addEventListener('close',stopBreath);
const menu=$('.menu-btn');
function toggleMenu(open) {
  $('#nav-links').classList.toggle('is-open',open);
  menu.setAttribute('aria-expanded',String(open));
  menu.setAttribute('aria-label',open?'메뉴 닫기':'메뉴 열기');
}
menu.addEventListener('click',()=>toggleMenu(menu.getAttribute('aria-expanded')==='false'));
$('#nav-links').addEventListener('click',event=>{if(event.target.closest('a'))toggleMenu(false);});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&menu.getAttribute('aria-expanded')==='true'){toggleMenu(false);menu.focus();}});
const pages = new Map($$('#main > [data-page]').map(page => [page.id,page]));
const sectionLinks = $$('[data-section-link]');
const siteTitle = document.title;
let currentPage = '';
let community = null;

function pageForHash(hash) {
  const id = hash.slice(1);
  if (pages.has(id)) return id;
  if (id.startsWith('community/')) return 'community';
  if (hash.startsWith('#result=') || ['#mr-coach','#reference-coach'].includes(hash)) return 'coach';
  if (/^#booth(?:-result)?=/.test(hash)) return 'booth-connect';
  return 'top';
}

function showPage(hash, focus = false) {
  const anchor = hash === '#booths' ? $('#booths') : null;
  const id = anchor ? 'top' : pageForHash(hash);
  const page = pages.get(id);
  if (id === 'community') community?.show(hash);
  const heading = document.getElementById((anchor ?? page).getAttribute('aria-labelledby'));
  if (id !== currentPage) {
    if (currentPage === 'coach') mrCoach.suspend();
    currentPage = id;
    for (const [key,view] of pages) view.hidden = key !== id;
    for (const link of sectionLinks) {
      if (link.hash === '#' + id) link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
    }
  }
  document.title = id === 'top' ? siteTitle : heading.textContent.trim() + ' | 보이스랩';
  if (anchor) anchor.scrollIntoView({block:'start',behavior:'instant'});
  else window.scrollTo({top:0,left:0,behavior:'instant'});
  if (focus) heading.focus({preventScroll:true});
}

function navigateTo(id) {
  const hash = '#' + id;
  if (location.hash !== hash && (id !== 'top' || location.hash)) history.pushState(null,'',hash);
  showPage(hash,true);
}

document.addEventListener('click', event => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target.closest('a[href^="#"]');
  if (!link || link.target || link.hasAttribute('download')) return;
  const id = link.hash.slice(1);
  if (id === 'main') {
    event.preventDefault();
    $('#main').focus();
  } else if (pages.has(id) || id === 'booths' || id.startsWith('community/')) {
    event.preventDefault();
    navigateTo(id);
  }
});
window.addEventListener('hashchange', () => {
  showPage(location.hash,true);
  const record = sharedRecord();
  if (record) applyRecord(record);
});
showPage(location.hash);
renderPlaces();
const studio = initStudio({
  profile:activeProfile,
  play:playStudio,
  train(index) {
    startScorePractice({song:state.song,phrase:index,shift:state.shift,mode:state.mode});
    if (matchMedia('(max-width: 760px)').matches) $('#coach-controls').scrollIntoView({block:'center'});
  },
  applyKey(shift) {
    if(state.busy || state.stage!==0 || state.duelId) return;
    state.shift=shift;
    render();
    signal('추천 키를 적용했어요');
    $('#key-picker').focus({preventScroll:true});
  },
  redraw:drawChart,
});
const mrCoach=initMrCoach();
const songLibrary=initSongLibrary((track,scroll)=>{
  if (state.busy) return false;
  if (Number.isInteger(track.original)) {
    showOriginal(track.original);
    resetCoach();
    state.song=track.original;
    go(0);
  } else {
    $('#reference-coach').hidden=true;
    mrCoach.show(track);
    if (scroll) $('#mr-title').focus({preventScroll:true});
  }
  if (scroll) $(Number.isInteger(track.original)?'#reference-coach':'#mr-coach').scrollIntoView({behavior:'smooth',block:'start'});
});
const scoreboard = initScoreboard(startScorePractice);
const booth = initBooth({
  copyText,
  onImport() { showHistory(); updateHistoryCount(); scoreboard.refresh(); },
  onTerminalChange() { if (state.stage===3) render(); },
});
const coachingReviews = initCoachingReviews(activeProfile);
community = initMember(previousProfile=>{
  historyGroup = 'all';
  syncForm.reset();
  syncStatus.textContent = '';
  $('#growth-status').textContent = '';
  if (previousProfile) {
    if (state.busy) resetAfterCapture = true;
    else resetCoach();
  } else state.savedId = null;
  if (!state.busy) render();
  showHistory();
  updateHistoryCount();
  booth.refresh();
},(title,view,screen)=>{
  coachingReviews.show(title,screen === 'song' && view === 'posts');
  scoreboard.update(title,view);
},navigateTo);
if (currentPage === 'community') showPage(location.hash);
showHistory();
const loaded=sharedRecord();
if(loaded)applyRecord(loaded);else songLibrary.openDemo();
