import { songs } from './audio.js';
import { makeId, practiceRecords, readLocal, writeLocal } from './practice-data.js';
import { activeProfile, openAccount, safe } from './member.js?v=20261209-1';

const scoreKey = 'voicelab.song-scores.v1';
const duelKey = 'voicelab.duels.v1';
const sampleScores = [
  { id:'demo-wave', name:'파도', points:[83,79] },
  { id:'demo-beat', name:'박자친구', points:[76,82] },
  { id:'demo-light', name:'새벽별', points:[69,71] },
];

const rows = key => {
  const value = readLocal(key,[]);
  return Array.isArray(value) ? value : [];
};
const duels = () => rows(duelKey);
const isScore = value => Number.isInteger(value) && value >= 0 && value <= 100;
export const sameCondition = (a,b) => a.song === b.song && a.phrase === b.phrase && a.shift === b.shift && a.mode === b.mode;
export const conditionLabel = ({song,phrase,shift,mode}) => [
  songs[song].phrases[phrase].title,
  shift ? (shift > 0 ? '+' : '')+shift+'키' : '기본 키',
  mode === 'sample' ? '샘플' : '마이크',
].join(' · ');

export function bestScore(profile,condition) {
  if (!profile) return null;
  return practiceRecords(profile)
    .filter(record => sameCondition(record,condition) && isScore(record.metrics.after.score) && record.metrics.after.error !== null)
    .sort((a,b) => b.metrics.after.score - a.metrics.after.score)[0] ?? null;
}

export function songRanking(condition) {
  const scores = rows(scoreKey).filter(score => sameCondition(score,condition));
  if (condition.mode === 'sample' && condition.phrase === 1 && condition.shift === 0) {
    scores.push(...sampleScores.map(player => ({
      ...condition, player:player.id, name:player.name, score:player.points[condition.song], sample:true,
    })));
  }
  return scores.sort((a,b) => b.score - a.score || a.name.localeCompare(b.name,'ko'));
}

export function publishScore(profile,record) {
  const scores = rows(scoreKey);
  const {song,phrase,shift,mode,metrics:{after}} = record;
  const current = scores.find(score => score.player === profile.id && sameCondition(score,record));
  if (current && current.score >= after.score) return false;
  const score = {player:profile.id,name:profile.name,song,phrase,shift,mode,score:after.score,booth:record.booth ?? null};
  if (!writeLocal(scoreKey,[...scores.filter(item => item !== current),score])) throw new Error('점수를 등록할 수 없어요');
  return true;
}

export function finishDuel(profile,id,record) {
  if (!profile || !id || !isScore(record.metrics.after.score) || record.metrics.after.error === null) return null;
  const current = duels();
  const duel = current.find(item => item.id === id && item.profile === profile.id);
  if (!duel || duel.result || !sameCondition(duel.condition,record) || Date.parse(record.date) < Date.parse(duel.started)) return null;
  duel.result = {score:record.metrics.after.score,date:record.date};
  if (!writeLocal(duelKey,current)) throw new Error('대결 결과를 저장할 수 없어요');
  return duel;
}

const select = selector => document.querySelector(selector);

export function initScoreboard(startPractice) {
  const status = select('#scoreboard-status');
  const table = select('#score-ranking');
  const matches = select('#duel-list');
  const tools = select('#score-controls');
  const mode = select('#score-mode');
  const phrase = select('#score-phrase');
  const shift = select('#score-key');
  let song = -1;
  let view = 'scores';

  const condition = () => ({song,phrase:Number(phrase.value),shift:Number(shift.value),mode:mode.value});

  function render() {
    const profile = activeProfile();
    const found = Boolean(songs[song]);
    select('#scoreboard-empty').hidden = found;
    tools.hidden = !found;
    select('#score-content').hidden = !found || view !== 'scores';
    select('#duel-content').hidden = !found || view !== 'duels';
    if (!found) {
      select('#score-selection-label').textContent = '';
      return;
    }
    const selected = condition();
    const ranking = songRanking(selected);
    const best = bestScore(profile,selected);
    const pending = duels().find(item => item.profile === profile?.id && !item.result);
    select('#score-selection-label').textContent = songs[song].title+' · '+conditionLabel(selected);
    select('#my-song-score').textContent = best ? best.metrics.after.score+'점' : '기록 없음';
    select('#my-song-help').textContent = !profile ? '로그인하면 내 기록을 볼 수 있어요'
      : best ? (best.booth ? '부스에서 가져온 연습 기록 포함' : '내 성장기록의 최고 점수')
        : '이 조건으로 연습하고 결과를 저장해 보세요';
    select('#publish-score').hidden = !best;
    select('#practice-score').hidden = !profile || Boolean(best);
    select('#scores-login').hidden = Boolean(profile);
    let rank = 0;
    table.innerHTML = ranking.length ? ranking.map((row,index) => {
      const own = row.player === profile?.id;
      if (row.score !== ranking[index-1]?.score) rank = index+1;
      return '<li><span class="rank-number">'+rank+'</span><div><strong>'+safe(row.name)+'</strong>'+
        '<small>'+(own ? '내 기록' : row.sample ? '샘플 상대' : row.booth ? '부스 기록' : '웹 코칭 기록')+'</small></div>'+
        '<b>'+row.score+'<small>점</small></b>'+(own ? '' :
        '<button class="btn btn-outline" type="button" data-challenge="'+safe(row.player)+'">대결</button>')+'</li>';
    }).join('') : '<li class="rank-empty">이 조건의 공개 점수가 없어요</li>';

    const history = duels().filter(item => item.profile === profile?.id && sameCondition(item.condition,selected));
    const note = !profile ? '로그인하고 점수 비교에서 상대를 골라 보세요'
      : pending && !sameCondition(pending.condition,selected) ? '다른 조건의 대결을 진행 중이에요' : '';
    select('#duel-note').textContent = note;
    select('#duel-note').hidden = !note;
    const listed = pending && !sameCondition(pending.condition,selected) ? [pending,...history] : history;
    matches.innerHTML = listed.length ? listed.map(duel => {
      const result = duel.result;
      const outcome = !result ? '연습 대기' : result.score === duel.target ? '무승부' : result.score > duel.target ? '승리' : '패배';
      return '<li class="duel-card"><div class="duel-card-heading"><strong>'+safe(duel.name)+' 님과 대결</strong>'+
        '<span class="post-category">'+outcome+'</span></div><p>'+safe(songs[duel.condition.song].title+' · '+conditionLabel(duel.condition))+'</p>'+
        '<div class="duel-points"><div><span>내 점수</span><b>'+(result ? result.score+'점' : '기록 없음')+'</b></div>'+
        '<div><span>상대 점수'+(duel.sample ? ' · 샘플' : '')+'</span><b>'+duel.target+'점</b></div></div>'+
        (result ? '' : '<div class="form-actions"><button type="button" class="btn btn-dark" data-resume-duel="'+safe(duel.id)+'">이 조건으로 도전</button>'+
        '<button type="button" class="btn btn-outline" data-cancel-duel="'+safe(duel.id)+'">대결 취소</button></div>')+'</li>';
    }).join('') : '<li class="rank-empty">점수 비교에서 상대를 선택하면 대결을 시작할 수 있어요</li>';
  }

  tools.addEventListener('change', () => {
    status.textContent = '';
    render();
  });
  select('#publish-score').addEventListener('click', () => {
    const profile = activeProfile();
    if (!profile) return openAccount();
    const record = bestScore(profile,condition());
    if (!record) return;
    try {
      status.textContent = publishScore(profile,record) ? '이 곡의 최고 점수를 등록했어요' : '같거나 더 높은 점수를 이미 등록했어요';
      render();
    } catch (error) { status.textContent = error.message; }
  });
  select('#practice-score').addEventListener('click', () => startPractice(condition()));
  table.addEventListener('click', event => {
    const player = event.target.closest('[data-challenge]')?.dataset.challenge;
    if (!player) return;
    const profile = activeProfile();
    if (!profile) return openAccount();
    const current = duels();
    if (current.some(item => item.profile === profile.id && !item.result)) {
      select('#community-view-duels').click();
      status.textContent = '진행 중인 대결을 이어서 하거나 취소해 주세요';
      return;
    }
    const selected = condition();
    const opponent = songRanking(selected).find(item => item.player === player && item.player !== profile.id);
    if (!opponent) return;
    const duel = {
      id:makeId(), profile:profile.id, condition:selected, name:opponent.name,
      target:opponent.score, sample:Boolean(opponent.sample), started:new Date().toISOString(),
    };
    if (!writeLocal(duelKey,[duel,...current])) {
      status.textContent = '대결을 만들 수 없어요';
      return;
    }
    select('#community-view-duels').click();
    select('[data-resume-duel]')?.focus();
  });
  matches.addEventListener('click', event => {
    const button = event.target.closest('button');
    const profile = activeProfile();
    if (!button || !profile) return;
    const current = duels();
    const duel = current.find(item => item.profile === profile.id &&
      item.id === (button.dataset.resumeDuel ?? button.dataset.cancelDuel) && !item.result);
    if (!duel) return;
    if (button.dataset.resumeDuel) {
      startPractice(duel.condition,duel.id);
    } else {
      status.textContent = writeLocal(duelKey,current.filter(item => item !== duel)) ? '대결을 취소했어요' : '대결을 취소할 수 없어요';
      render();
    }
  });
  window.addEventListener('storage',event => {
    if ([scoreKey,duelKey].includes(event.key)) render();
  });

  return {
    update(title,nextView) {
      const nextSong = songs.findIndex(track => track.title === title);
      if (song !== nextSong) {
        phrase.value = '1';
        shift.value = '0';
        mode.value = 'sample';
      }
      if (song !== nextSong || view !== nextView) status.textContent = '';
      song = nextSong;
      view = nextView;
      render();
    },
    refresh:render,
    showDuel(duel) {
      const settings = duel.condition;
      select('#community-song-search').value = songs[settings.song].title;
      select('#community-song-search').dispatchEvent(new Event('input'));
      select('#community-search-form').requestSubmit();
      phrase.value = String(settings.phrase);
      shift.value = String(settings.shift);
      mode.value = settings.mode;
      select('#community-view-duels').click();
      select('#community').scrollIntoView();
    },
  };
}
