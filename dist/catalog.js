import { songs } from './audio.js';
import { koreanBallads } from './ballads.js';

export const demoSong = {
  id:'mc-the-max-haengbokhaji-marayo',
  title:'행복하지 말아요',
  artist:'MC THE MAX',
  year:2004,
  genre:'한국 발라드',
  artistAliases:['M.C the MAX!','엠씨더맥스'],
  aliases:['45046'],
  video:'zGoP2GQor3k',
  videoSource:'금영 노래방 · 45046',
  suppliedVideo:'J0TwJpMmbwc',
  coachingExamples:[
    {title:'도입 · 첫 음 잡기', tip:'첫 소절이 들어오는 부분을 반복하고 작은 소리로 허밍해 보세요 음정 그래프에서 첫 음이 안정되는 지점을 확인해요'},
    {title:'후렴 · 고음 연결', tip:'높아지기 직전 음부터 고음까지 짧게 반복해 보세요 한 번에 세게 밀어 올리기보다 앞 음에서 부드럽게 연결해요'},
    {title:'마무리 · 긴 음 유지', tip:'끝부분의 긴 음을 반복하며 음량을 자연스럽게 줄여 보세요 음정 그래프와 최장 지속 시간으로 두 번의 연습을 비교해요'},
  ],
};

const catalog = [demoSong,...songs.map((song,original) => ({
  id:song.id,title:song.title,artist:'보이스랩 창작 연습곡',original,
})),...koreanBallads.slice().sort((a,b) => b.year-a.year)];
const yearOptions = [...new Set(koreanBallads.map(song => song.year))].sort((a,b) => b-a);
const pageSize = 24;
const select = selector => document.querySelector(selector);
const fold = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
let searchSequence = 0;

export function findBuiltInSongs(query, {genre = '', period = ''} = {}) {
  const words = query.trim().split(/\s+/).map(fold).filter(Boolean);
  const firstYear = Number.parseInt(period,10);
  const lastYear = firstYear + (period.endsWith('s') ? 9 : 0);
  return catalog.filter(song => {
    if (genre && song.genre !== genre) return false;
    if (period && !(song.year >= firstYear && song.year <= lastYear)) return false;
    const artists = [song.artist,...(song.artistAliases ?? [])];
    const names = fold([song.title,...artists,song.year,song.genre,...(song.aliases ?? [])].join(' '));
    return words.every(word => names.includes(word) || artists.some(artist => fold(artist+song.title).includes(word)));
  });
}

function searchApple(query) {
  return new Promise((resolve,reject) => {
    const callback = 'voicelabCatalog'+(++searchSequence);
    const url = new URL('https://itunes.apple.com/search');
    url.search = new URLSearchParams({term:query,country:'KR',media:'music',entity:'song',limit:'20',callback});
    const script = document.createElement('script');
    const timer = setTimeout(() => finish(new Error('검색 응답이 늦어지고 있어요')),6500);
    function finish(error,response) {
      script.remove();
      clearTimeout(timer);
      delete window[callback];
      if (error) reject(error);
      else resolve((Array.isArray(response?.results) ? response.results : []).flatMap(song => (
        typeof song.trackName==='string' && typeof song.artistName==='string' && Number.isSafeInteger(song.trackId)
          ? [{id:'apple-'+song.trackId,title:song.trackName.slice(0,150),artist:song.artistName.slice(0,150)}] : []
      )));
    }
    window[callback] = response => finish(null,response);
    script.onerror = () => finish(new Error('곡 목록에 연결할 수 없어요'));
    script.src = url.href;
    document.head.append(script);
  });
}

export function initSongLibrary(onSelect) {
  const form = select('#song-library-form');
  const input = select('#song-library-query');
  const results = select('#song-library-results');
  const status = select('#song-library-status');
  const genre = select('#song-library-genre');
  const year = select('#song-library-year');
  const more = select('#song-library-more');
  const coverage = select('#song-library-coverage');
  const cache = new Map();
  let shown = catalog;
  let visible = pageSize;
  let selected = '';
  let searchId = 0;

  const decades = new Map();
  for (const releaseYear of yearOptions) {
    const decade = Math.floor(releaseYear / 10) * 10;
    if (!decades.has(decade)) {
      const group = document.createElement('optgroup');
      group.label = decade+'년대';
      group.append(new Option(decade+'년대 전체',decade+'s'));
      decades.set(decade,group);
      year.append(group);
    }
    decades.get(decade).append(new Option(releaseYear+'년',String(releaseYear)));
  }
  coverage.textContent = yearOptions.at(-1)+'–'+yearOptions[0]+'년 한국 발라드 대표곡 '+(koreanBallads.length+1)+'곡';

  function render(list,message = '',limit = pageSize) {
    shown = list;
    visible = limit;
    results.replaceChildren(...list.slice(0,visible).map(song => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      const title = document.createElement('strong');
      const artist = document.createElement('small');
      const badges = document.createElement('span');
      const accompaniment = document.createElement('span');
      const scoring = document.createElement('span');
      const hasScoring = Number.isInteger(song.original);
      title.textContent = song.title;
      artist.textContent = [song.artist || '제목으로 연습 시작',song.year && song.year+'년'].filter(Boolean).join(' · ');
      accompaniment.textContent = song.video || hasScoring ? '반주 연결' : '반주 찾아 연습';
      accompaniment.classList.toggle('is-supported',Boolean(song.video) || hasScoring);
      scoring.textContent = hasScoring ? '음정 채점' : '채점 미지원';
      scoring.classList.toggle('is-supported',hasScoring);
      badges.className = 'song-library-badges';
      badges.append(accompaniment,scoring);
      button.append(title,artist,badges);
      button.type = 'button';
      button.dataset.song = song.id;
      button.setAttribute('aria-pressed',String(song.id===selected));
      item.append(button);
      return item;
    }));
    if (limit===pageSize) results.scrollTop = 0;
    more.hidden = list.length <= visible;
    status.textContent = [list.length ? '검색 결과 '+list.length+'곡' : '',message].filter(Boolean).join(' · ');
  }

  function currentFilters() {
    return {genre:genre.value,period:year.value};
  }

  function updateResults() {
    searchId++;
    const filters = currentFilters();
    const local = findBuiltInSongs(input.value,filters);
    const emptyMessage = filters.genre || filters.period
      ? '선택한 조건에 해당하는 곡이 없어요'
      : '검색을 누르면 외부 곡 목록에서 찾아요';
    render(local,local.length ? '' : emptyMessage);
  }

  function updateSelection(id) {
    selected = id;
    for (const button of results.querySelectorAll('button')) {
      button.setAttribute('aria-pressed',String(button.dataset.song===selected));
    }
  }

  function activate(song,scroll=false) {
    if (onSelect(song,scroll)===false) {
      status.textContent = '진행 중인 연습이 끝나면 다른 곡을 선택할 수 있어요';
      return;
    }
    updateSelection(song.id);
  }
  results.addEventListener('click',event => {
    const button = event.target.closest('button[data-song]');
    const song = shown.find(item => item.id===button?.dataset.song);
    if (song) activate(song,true);
  });
  input.addEventListener('input',updateResults);
  genre.addEventListener('change',updateResults);
  year.addEventListener('change',updateResults);
  more.addEventListener('click',() => {
    const firstNew = visible;
    render(shown,'',visible+pageSize);
    results.children[firstNew]?.querySelector('button').focus();
  });
  form.addEventListener('submit',async event => {
    event.preventDefault();
    const query = input.value.trim();
    const id = ++searchId;
    const filters = currentFilters();
    if (!query || filters.genre || filters.period) return updateResults();
    const local = findBuiltInSongs(query,filters);
    const custom = {id:'custom-'+query,title:query,artist:''};
    render(local,'외부 음원 목록에서 찾는 중');
    try {
      if (!cache.has(query)) {
        if (cache.size>=25) cache.delete(cache.keys().next().value);
        const request = searchApple(query).catch(error => {
          cache.delete(query);
          throw error;
        });
        cache.set(query,request);
      }
      const found = await cache.get(query);
      if (id!==searchId) return;
      const seen = new Set(local.flatMap(song =>
        [song.artist,...(song.artistAliases ?? [])].map(artist => fold(song.title+artist))
      ));
      const all = [...local,...found.filter(song => {
        const key = fold(song.title+song.artist);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })];
      render(all.length ? all : [custom],all.length
        ? '곡을 선택하면 연습할 수 있어요'
        : '검색 결과가 없으면 입력한 제목으로 연습을 시작할 수 있어요');
    } catch {
      if (id!==searchId) return;
      render(local.length ? local : [custom],'외부 목록에 연결되지 않아 기본 곡 또는 입력한 제목으로 연습할 수 있어요');
    }
  });
  render(catalog);
  return {
    openDemo:() => activate(demoSong),
    markOriginal:index => updateSelection(songs[index].id),
  };
}
