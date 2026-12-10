// ?v=는 배포 뒤 예전 파일을 쓰지 않게 한다. 같은 모듈은 어디서 불러오든 같은 값이어야 하나로 돈다(member.js는 booth.js, scoreboard.js도, catalog.js는 member.js도 불러온다)
import { currentScreen, navigate, refreshTitle } from './screens.js?v=20261209-3';
import { songs, listen, capture, demoPoints, summarize, noteLabel, stamp } from './audio.js';
import { activeProfile, initMember, openAccount, safe } from './member.js?v=20261209-3';
import {
  exportPracticeRecords, makeId, mergePracticeRecords, practiceKey, practiceRecords,
  readLocal as read, readPracticeFile, storePracticeRecords, writeLocal as write,
} from './practice-data.js';
import { canSendBoothResult, initBooth, places, showQr } from './booth.js?v=20261209-3';
import { conditionLabel, finishDuel, initScoreboard } from './scoreboard.js?v=20261209-3';
import { initStudio } from './studio.js?v=20261209-3';
import { initSongLibrary } from './catalog.js?v=20261209-3';
import { initMrCoach } from './mr-coach.js?v=20261209-3';
import { initCoachingReviews } from './coaching-reviews.js';

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
// 'main'은 화면마다 하나인 검은 주 버튼이고, 나머지는 테두리 없는 글자 버튼이다(docs/design/DESIGN.md 5절)
const button = (action,label,style='main') =>
  '<button type="button" class="btn'+(style==='main'?' btn-main':'')+'" data-action="'+action+'">'+label+'</button>';
const contactKey = 'hansodjeol.contact.v1';
const summaries = {low:'목표 음보다 낮아요',short:'음이 짧게 끊겼어요',high:'목표 음보다 높아요',steady:'음정이 비교적 안정적이에요'};
const state = {
  mode:'sample',song:0,shift:0,stage:0,phrase:1,before:[],after:[],ready:false,hums:0,busy:false,
  metrics:null,savedId:null,entry:'song',rate:.75,loops:2,recordId:null,recordedAt:null,duelId:null,duelResult:null,
};
let resetAfterCapture = false;
let studioLive = null;
const rangeLine = $('.studio-range');

const song = () => songs[state.song];
const phrase = () => song().phrases[state.phrase];
const sampleMode = () => state.mode === 'sample';
const isQuick = () => state.entry === 'phrase';
const option = (value,label,selected) => '<option value="'+value+'"'+(value===selected?' selected':'')+'>'+label+'</option>';
// 음정은 센트 대신 '음정 정확도'로 보인다. 100에서 평균 센트 차이를 뺀 값이고 0% 아래로 내려가지 않는다(채점식의 음정 항목과 같은 셈)
const accuracy = error => error === null ? '측정값 없음' : Math.max(0,100-error)+'%';
const accuracyValue = error => error === null ? null : Math.max(0,100-error);
// 수치 칸(이름 위, 값 아래)
const facts = rows => '<dl class="facts">'+rows.map(([label,value])=>'<div><dt>'+label+'</dt><dd>'+value+'</dd></div>').join('')+'</dl>';
// 고르기 한 줄: 이름은 왼쪽, 고르는 글자는 오른쪽(10차 시안의 line + seg). items는 [동작, 글자, 고름]
const choiceLine = (id,label,items,locked='') => '<div class="line"><span class="lab" id="'+id+'">'+label+'</span><div class="seg" role="group" aria-labelledby="'+id+'">'+
  items.map(([action,text,pressed])=>'<button type="button" data-action="'+action+'" aria-pressed="'+pressed+'"'+locked+'>'+text+'</button>').join('')+'</div></div>';
// 전과 후를 한 줄에: 이름 왼쪽, '전 →' 흐리게 다음 후
const compareLine = (label,before,after) => '<div class="line"><span class="lab">'+label+'</span><span class="compare"><span>'+before+' →</span> '+after+'</span></div>';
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
function secondary(action,label) { return '<button type="button" class="btn" data-action="'+action+'">'+label+'</button>'; }

function beginView() {
  const quick = isQuick();
  const title = state.duelId ? '대결 조건으로 연습해요' : quick ? '연습할 소절부터 시작해요' : '먼저 한 곡을 골라요';
  const locked = state.duelId ? ' data-duel-locked disabled' : '';
  const startLabel = sampleMode() ? (quick ? '샘플 소절 분석' : '샘플 분석 보기') : (quick ? '마이크로 소절 부르기' : '마이크로 부르기');
  return '<h3 id="stage-title" class="'+(state.duelId?'ttl':'sr-only')+'">'+title+'</h3>'+
    (state.duelId?'<p class="sub">'+song().title+' · '+conditionLabel(state)+'</p>':'')+
    choiceLine('mode-label','체험 방식',[['sample','샘플 체험',sampleMode()],['microphone','마이크 체험',!sampleMode()]],locked)+
    choiceLine('key-label','키',[[-12,'−12'],[-5,'−5'],[0,'기본'],[3,'+3']].map(([key,label])=>['key:'+key,label,key===state.shift]),locked)+
    (quick?choiceLine('phrase-label','연습할 소절',song().phrases.map((p,i)=>['pick:'+i,p.title,state.phrase===i]),locked):'')+
    '<div data-slot="range"></div>'+
    actionRow(button('analyze',startLabel),button('listen-song',quick?'소절 들어보기':'멜로디 듣기','outline'),
      state.duelId?secondary('restart','대결 연습 나가기'):secondary('entry-toggle',quick?'전곡 분석으로 돌아가기':'소절 바로 연습'));
}
function chooseView() {
  const result = summarize(state.before,song(),state.shift);
  const values = stats();
  return '<h3 id="stage-title" class="sr-only">연습할 소절을 골라요</h3>'+
    '<p class="hero-number">'+result.score+'<small>점</small></p>'+
    facts([['음정 정확도',accuracy(result.error)],['박자',result.timing+'점'],['음 유지',result.duration+'%']])+
    '<div class="phrase-picker" role="group" aria-label="녹음 타임라인">'+song().phrases.map((p,i)=>
      '<button type="button" class="phrase" data-action="phrase-'+i+'" aria-pressed="'+(state.phrase===i)+'"><strong>'+stamp(p.first*song().beat)+' · '+p.title+'</strong><small>'+p.lyric+' · '+summaries[values[i].kind]+'</small></button>').join('')+'</div>'+
    actionRow(button('train','이 소절 연습하기'),secondary('pick-song','다른 곡 고르기'));
}
function trainView() {
  const issue = stats()[state.phrase];
  const voice = issue.kind === 'low' || issue.kind === 'high';
  const shortened = issue.kind === 'short';
  const ready = state.ready || !voice;
  return '<h3 id="stage-title" class="ttl">'+phrase().title+' · '+summaries[issue.kind]+'</h3><p class="sub">'+stamp(phrase().first*song().beat)+'–'+stamp(phrase().last*song().beat)+' · '+(shortened?'숨표 ♪ ':'')+phrase().lyric+'</p>'+
    choiceLine('speed-label','재생 속도',[[1,'원래 속도'],[.75,'75%'],[.5,'50%']].map(([rate,label])=>['speed:'+rate,label,rate===state.rate]))+
    choiceLine('loops-label','반복',[1,2,3].map(n=>['loops:'+n,n+'회',n===state.loops]))+
    actionRow(ready?button('repeat',sampleMode()?'샘플 다시 부르기':'같은 소절 다시 부르기'):
      button('hum',sampleMode()?'샘플 허밍 결과':'허밍하기'),
      shortened?button('breath','호흡 시범','outline'):button('listen-target',voice?'목표 음 듣기':'소절 듣기','outline'),secondary('back','소절 다시 선택'));
}
function resultView() {
  const a=state.metrics.before, b=state.metrics.after;
  return '<h3 id="stage-title" class="lab">'+phrase().title+' 연습 결과</h3>'+
    (Number.isInteger(b.score) ? '<p class="hero-number">'+b.score+'<small>점</small></p>' : '')+
    compareLine('음정 정확도',accuracy(a.error),accuracy(b.error))+compareLine('음 유지',a.duration+'%',b.duration+'%')+
    actionRow(button('save',state.savedId?'기록 저장됨':'기록 저장'),button('share','결과 공유','outline'),
      state.before.length && canSendBoothResult() ? button('booth-result','부스 결과 QR','outline') : '',
      state.duelResult ? button('duel-result','대결 결과 보기','outline') : '',
      secondary('again',state.before.length?'다시 연습':'이어서 연습'));
}
function render() {
  const views = [beginView,chooseView,trainView,resultView];
  $('#stage-content').innerHTML=views[state.stage]();
  const slot=$('#stage-content [data-slot="range"]');
  if (slot) slot.replaceWith(rangeLine);
  else $('#range-holder').append(rangeLine);
  const labels = isQuick()?['소절 선택','소절 분석','따라 부르기','전후 비교']:['곡 분석','소절 선택','따라 부르기','전후 비교'];
  $$('.stepper li').forEach((li,index)=>{
    li.querySelector('.step-label').textContent=labels[index];
    li.classList.toggle('is-active',index===state.stage);
    li.classList.toggle('is-done',index<state.stage);
    if (index===state.stage) li.setAttribute('aria-current','step');
    else li.removeAttribute('aria-current');
  });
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
  const choice = /^(key|pick|speed|loops):(.+)$/.exec(action);
  if (choice) {
    const value = Number(choice[2]);
    if (choice[1]==='key') state.shift=value;
    if (choice[1]==='pick') state.phrase=value;
    if (choice[1]==='speed') state.rate=value;
    if (choice[1]==='loops') state.loops=value;
    render();
    $('#stage-content [data-action="'+action+'"]')?.focus({preventScroll:true});
    return;
  }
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
  if (action==='pick-song') { resetCoach(); go(0); return openLibrary(); }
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
    signal(state.ready?'목표 음에 가까워졌으니 가사를 붙여 불러 보세요':('목표 음보다 '+(cents<0?'낮아요':'높아요')+' 다음에는 목표 음을 다시 듣고 맞춰 보세요'));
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
  if (action==='duel-result') { navigate('community'); return scoreboard.showDuel(state.duelResult); }
  if (action==='history') return openHistory();
}
$('#stage-content').addEventListener('click',event=>{
  const action=event.target.closest('[data-action]')?.dataset.action;
  if(action)onAction(action);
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
function applyRecord(record,step=3) {
  if (state.busy) return;
  showOriginal(record.song);
  Object.assign(state,{song:record.song,shift:record.shift,phrase:record.phrase,mode:record.mode,metrics:record.metrics,
    savedId:record.id||null,recordedAt:record.date??null,recordId:null,duelId:null,duelResult:null,before:[],after:[],entry:'phrase'});
  go(step);
  navigate('coach',{target:$('#reference-coach')});
}
function startScorePractice(condition,duelId=null) {
  if (state.busy) {
    $('#scoreboard-status').textContent='진행 중인 코칭을 마치면 이 조건으로 연습할 수 있어요';
    return;
  }
  showOriginal(condition.song);
  resetCoach();
  Object.assign(state,condition,{entry:'phrase',duelId});
  go(0);
  navigate('coach',{target:$('#reference-coach')});
}

function showOriginal(index) {
  mrCoach.hide();
  $('#reference-coach').hidden=false;
  songLibrary.markOriginal(index);
  markSong();
}

// 연습실의 보기: library(곡 찾기)와 song(고른 곡). 1000 아래는 둘 중 하나만 보인다.
// 컴퓨터는 반주 곡이면 곡 찾기 옆에 두고, 기준 멜로디 곡이면 곡 찾기를 접고 두 칸으로 보인다(10차 시안 2·3).
// 곡을 고를 때 기록을 하나 쌓아 뒤로 가기, 메뉴의 연습실 다시 누르기, 다른 곡 고르기로 곡 찾기에 돌아온다
const workspace=$('.practice-workspace');
const narrow=matchMedia('(max-width:1000px)');
let mrTrack='';
// 이 페이지에서 쌓은 기록만 뒤로 가기로 돌아간다. 새로 고친 뒤 남은 옛 기록은 표시가 달라 건너뛴다
const pageMark=String(Date.now());
function markSong() { workspace.dataset.song=$('#reference-coach').hidden?'mr':'original'; }
function rememberView(extra={}) { history.replaceState({...history.state,...extra,practice:workspace.dataset.view},'',location.href); }
function focusPractice() {
  const view=workspace.dataset.view;
  const title=view==='library'?'#coach-title':workspace.dataset.song==='mr'?'#mr-title':'#studio-title';
  $(title).focus({preventScroll:true});
}
function openPicked() {
  markSong();
  // 컴퓨터에서 반주 곡은 곡 찾기 옆에 그대로 보여 보기를 바꾸지 않는다
  if (!narrow.matches && workspace.dataset.song==='mr') {
    workspace.dataset.view='library';
    rememberView();
  } else if (workspace.dataset.view!=='song') {
    workspace.dataset.view='song';
    history.pushState({practice:'song',fromLibrary:pageMark},'',location.href);
  }
  window.scrollTo(0,0);
  focusPractice();
}
function openLibrary() {
  if (workspace.dataset.view==='library') return;
  if (history.state?.fromLibrary===pageMark) return history.back();
  workspace.dataset.view='library';
  rememberView();
  window.scrollTo(0,0);
  focusPractice();
}
window.addEventListener('popstate',()=>{
  const view=history.state?.practice;
  if (!view || view===workspace.dataset.view) return;
  workspace.dataset.view=view;
  if (currentScreen()!=='coach') return;
  window.scrollTo(0,0);
  focusPractice();
});
// 화면이 바뀔 때: 연습실을 떠나면 반주와 마이크를 멈추고, 커뮤니티는 주소에 맞는 곡 게시판이나 게시글을 보인다.
// #main처럼 커뮤니티 주소가 아닌 이름으로 다시 보일 때는 보던 곡 게시판을 그대로 둔다
let community = null;
let shownScreen = currentScreen();
document.addEventListener('screen:change',({detail:{name,target}})=>{
  if (shownScreen==='coach' && name!=='coach') mrCoach.suspend();
  shownScreen = name;
  if (name==='community' && /^#community(\/|$)/.test(location.hash)) community?.show(location.hash);
  if (name!=='coach') return;
  if (target?.closest('#mr-coach,#reference-coach')) {
    markSong();
    workspace.dataset.view='song';
  }
  if (history.state?.practice!==workspace.dataset.view) rememberView();
});
document.addEventListener('screen:reselect',({detail})=>{ if (detail==='coach') openLibrary(); });
let historyGroup = 'all';
const historyKey = record => [record.song,record.phrase,record.shift,record.mode].join('/');
const formatKey = shift => shift===0?'기본 키':(shift>0?'+':'')+shift+'키';
const historyLabel = record => [
  songs[record.song].title,songs[record.song].phrases[record.phrase].title,formatKey(record.shift),record.mode==='sample'?'샘플':'마이크'
].join(' · ');
const historyDate = new Intl.DateTimeFormat('ko-KR',{dateStyle:'long',timeStyle:'short'});
const dayFormat = new Intl.DateTimeFormat('ko-KR',{month:'long',day:'numeric'});
function historyDay(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())?'시각 정보 없음':dayFormat.format(date);
}
function historyTime(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())?'시각 정보 없음':historyDate.format(date);
}
function openHistory() {
  if(state.busy)return;
  navigate('growth',{focus:true});
}
// 성장기록의 주인공: 같은 조건으로 연습한 뒤의 음정 정확도. 큰 숫자는 가장 최근 값, 선은 최근 8회(높을수록 목표 음에 가깝다)
function trendMarkup(records,condition) {
  const points = records.filter(r=>Number.isFinite(r.metrics.after.error)).slice(0,8).reverse();
  if (!points.length) return '';
  const values = points.map(r=>accuracyValue(r.metrics.after.error));
  const first = values[0], latest = values.at(-1);
  const head = '<p class="lab">연습 후 음정 정확도</p><p class="hero-number">'+latest+'<small>%</small></p>'+
    (condition ? '<p class="sub">'+safe(condition)+'</p>' : '')+
    (values.length>1 ? '<p class="sub">최근 '+values.length+'회 · '+first+'% → '+latest+'%</p>' : '');
  if (values.length<2) return head;
  // 세로 눈금은 가장 낮은 값보다 10 아래의 10 단위부터 100까지. 눈금 선은 10·50·90 자리
  const low = Math.max(0,Math.floor((Math.min(...values)-10)/10)*10);
  const coords = values.map((v,i)=>({x:4+i/(values.length-1)*92,y:90-(v-low)/(100-low)*80}));
  const label = '최근 '+values.length+'회 연습 후 음정 정확도: '+values.map(v=>v+'%').join(' ');
  return head+'<div class="trend"><div class="trend-plot"><svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="'+safe(label)+'">'+
    '<path class="trend-grid" d="M0 10H100M0 50H100M0 90H100"/><path class="trend-line" d="M'+coords.map(({x,y})=>x.toFixed(2)+' '+y.toFixed(2)).join(' L')+'"/></svg>'+
    coords.map(({x,y})=>'<i style="left:'+x.toFixed(2)+'%;top:'+y.toFixed(2)+'%"></i>').join('')+'</div>'+
    '<p class="trend-cap" aria-hidden="true"><span>첫 기록</span><span>최근 기록</span></p></div>';
}
function showHistory() {
  const profile = activeProfile();
  const records = practiceRecords(profile);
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
  const empty = !records.length;
  for (const id of ['#growth-stats','#history-trend','#history-title','#history-list']) $(id).hidden = empty;
  $('#growth-empty').hidden = !empty;
  $('#growth-stats').innerHTML = facts([
    ['저장한 연습',shown.length+'회'],
    ['마이크 연습',microphoneCount+'회'],
    ['최근 기록',shown.length?safe(historyDay(shown[0].date)):'기록 없음'],
  ]).replace(/^<dl class="facts">|<\/dl>$/g,'');
  // 전체 기록을 볼 때 선은 가장 최근에 연습한 조건의 것이라 그 조건을 함께 적는다
  $('#history-trend').innerHTML = empty ? '' : trendMarkup(trend,historyGroup==='all' && groups.size>1 ? historyLabel(trend[0]) : '');
  $('#history-list').innerHTML = shown.map(record=>{
    const key=safe(record.id), before=accuracy(record.metrics.before.error), after=accuracy(record.metrics.after.error);
    const source = record.booth ? ' · 부스 QR · '+safe(places.find(place=>place.id===record.booth)?.title ?? record.booth) : '';
    return '<div class="history-entry"><p class="ttl">'+safe(historyLabel(record))+'</p><p class="sub">'+safe(historyTime(record.date))+' · '+before+' → '+after+source+'</p>'+
      '<div class="pair history-actions"><button type="button" class="btn btn-small" data-record="'+key+'">보기</button><button type="button" class="btn btn-small" data-practice="'+key+'">이어 연습</button><button type="button" class="btn btn-small muted" data-remove="'+key+'">삭제</button></div></div>';
  }).join('');
}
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
$('#sync-pick').addEventListener('click',()=>syncForm.elements.file.click());
syncForm.elements.file.addEventListener('change',()=>{ if (syncForm.elements.file.files.length) syncForm.requestSubmit(); });
function importRecords(profile, records) {
  const {added,skipped} = mergePracticeRecords(profile,records);
  historyGroup = 'all';
  showHistory();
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
  openShare(resultUrl(recordFromState()),'연습 결과 공유');
}
function openShare(url,title,description='') {
  $('#share-title').textContent=title;
  // 설명 줄은 부스 결과 QR에서만 보인다(10차 시안의 연습 결과 공유 창에는 설명이 없다)
  $('#share-description').textContent=description;
  $('#share-description').hidden=!description;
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

// 내 주변 부스 찾기(#booths): 예시 장소를 지역과 검색어로 거르고, 위치를 허락하면 직선거리 순으로 보인다.
// 왼쪽은 목록의 한 줄(고른 줄은 왼쪽 세로줄), 오른쪽은 고른 장소와 지도 링크. 태그는 두지 않아 거리는 장소 아래 보조 글자에 붙인다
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
    const area = distance === undefined ? place.area : place.area + ' · ' + distanceFormat.format(distance) + ' km';
    return '<button class="phrase location-entry" type="button" data-place="'+place.id+'" aria-pressed="'+(place.id===selectedPlace)+'">'
      + '<strong>'+safe(place.title)+'</strong><small>'+safe(area)+'</small></button>';
  }).join('') : '<p class="empty">검색 조건에 맞는 장소가 없어요</p>';

  const selected = shown.find(place => place.id === selectedPlace);
  const distance = boothDistances.get(selectedPlace);
  $('#map-label').hidden = !selected;
  $('#map-title').textContent = selected?.title ?? '검색 결과가 없어요';
  $('#map-address').textContent = selected?.area ?? '검색어나 지역을 바꿔 보세요';
  $('#map-distance').hidden = distance === undefined;
  $('#map-distance').textContent = distance === undefined ? '' : '내 위치에서 직선거리 약 ' + distanceFormat.format(distance) + ' km';

  const mapLink = $('#map-link');
  mapLink.hidden = !selected;
  if (selected) mapLink.href = 'https://map.naver.com/p/search/' + encodeURIComponent(selected.query);
  else mapLink.removeAttribute('href');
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
$('#booth-regions').addEventListener('click', event => {
  const target = event.target.closest('[data-region]');
  if (!target) return;
  region = target.dataset.region;
  $$('#booth-regions [data-region]').forEach(element => element.setAttribute('aria-pressed', String(element === target)));
  renderPlaces();
});
$('#location-results').addEventListener('click', event => {
  const target = event.target.closest('[data-place]');
  if (target) {
    selectedPlace = target.dataset.place;
    renderPlaces(true);
  }
});
renderPlaces();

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
window.addEventListener('hashchange',()=>{const record=sharedRecord();if(record)applyRecord(record);});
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
    $('#stage-content [data-action="key:'+shift+'"]')?.focus({preventScroll:true});
  },
  redraw:drawChart,
});
const mrCoach=initMrCoach();
const songLibrary=initSongLibrary((track,picked)=>{
  const original=Number.isInteger(track.original);
  // 곡 찾기에서 지금 곡을 다시 고르면 하던 연습을 그대로 다시 보인다
  const same=original ? !$('#reference-coach').hidden && state.song===track.original : $('#reference-coach').hidden && mrTrack===track.id;
  if (!same) {
    if (state.busy) return false;
    if (original) {
      showOriginal(track.original);
      resetCoach();
      state.song=track.original;
      go(0);
    } else {
      $('#reference-coach').hidden=true;
      mrCoach.show(track);
      mrTrack=track.id;
      markSong();
    }
  }
  if (picked) openPicked();
});
$('#open-demo-song').addEventListener('click',()=>songLibrary.openDemo());
const scoreboard = initScoreboard(startScorePractice);
const booth = initBooth({
  copyText,
  onImport() { showHistory(); scoreboard.refresh(); },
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
  booth.refresh();
},(title,view,screen)=>{
  // 코칭 후기는 곡 게시판의 게시글 보기에서만 보인다
  coachingReviews.show(title,screen==='song' && view==='posts');
  scoreboard.update(title,view);
},navigate);
// 처음 열 때의 화면은 screens.js가 이 파일보다 먼저 보였다. 커뮤니티 주소로 열었으면 여기서 곡 게시판이나 게시글을 맞추고 탭 제목을 다시 쓴다
if (currentScreen()==='community' && /^#community(\/|$)/.test(location.hash)) {
  community.show(location.hash);
  refreshTitle();
}
showHistory();
const loaded=sharedRecord();
if(loaded)applyRecord(loaded);else songLibrary.openDemo();
// 시연곡 링크(#mr-coach)로 바로 열면 곡 찾기 대신 그 곡을 보인다. 첫 기록에도 보기를 적어 뒤로 가기가 맞게 한다
if(/^#(mr-coach|reference-coach)$/.test(location.hash))workspace.dataset.view='song';
rememberView();
