import { songs } from './audio.js';

export const demoSong = {
  id:'parc-jae-jung-lets-say-goodbye',
  title:'헤어지자 말해요',
  artist:'박재정',
  aliases:['Parc Jae Jung','Let’s Say Goodbye','Lets Say Goodbye','83490'],
  video:'hEQyYQUOBMU',
  suppliedVideo:'SrQzxD8UFdM',
};

const catalog = [demoSong,...songs.map((song,original) => ({
  id:song.id,title:song.title,artist:'보이스랩 창작 연습곡',original,
}))];
const select = selector => document.querySelector(selector);
const fold = text => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
let searchSequence = 0;

export function findBuiltInSongs(query) {
  const words = query.trim().split(/\s+/).map(fold).filter(Boolean);
  return catalog.filter(song => {
    const names = fold([song.title,song.artist,...(song.aliases ?? [])].join(' '));
    const artistFirst = fold(song.artist+song.title);
    return words.every(word => names.includes(word) || artistFirst.includes(word));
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
  const cache = new Map();
  let shown = catalog;
  let selected = '';
  let searchId = 0;

  function render(list,message = '') {
    shown = list;
    results.replaceChildren(...list.map(song => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      const title = document.createElement('strong');
      const artist = document.createElement('small');
      title.textContent = song.title;
      artist.textContent = song.artist || '제목으로 연습 시작';
      button.append(title,artist);
      button.type = 'button';
      button.dataset.song = song.id;
      button.setAttribute('aria-pressed',String(song.id===selected));
      item.append(button);
      return item;
    }));
    status.textContent = message;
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
  input.addEventListener('input',() => {
    searchId++;
    const local = findBuiltInSongs(input.value);
    render(local,local.length ? '' : '검색을 누르면 외부 음원 목록에서 찾아요');
  });
  form.addEventListener('submit',async event => {
    event.preventDefault();
    const query = input.value.trim();
    const id = ++searchId;
    const local = findBuiltInSongs(query);
    if (!query) return render(local);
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
      const seen = new Set(local.map(song => fold(song.title+song.artist)));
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
