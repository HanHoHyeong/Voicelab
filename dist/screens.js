// 메인 사이트는 메뉴 하나에 화면 하나를 보인다. 주소의 # 뒤 이름이 화면이나 화면 안의 요소를 가리킨다
// 화면은 data-screen이 붙은 구역이다(home, coach, growth, community, about, booth-connect, booths, updates)
// 커뮤니티는 화면 안에서도 주소로 곡 게시판(#community/song/곡)과 게시글(#community/post/글)을 오간다(member.js)
const screens = [...document.querySelectorAll('[data-screen]')];
const links = [...document.querySelectorAll('[data-section-link]')];
const query = new URLSearchParams(location.search);
const siteTitle = document.title;

// 설치한 웹앱으로 열면 소개 홈 없이 연습실부터 보인다. ?app=1은 컴퓨터에서 확인할 때 쓴다
export const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true || query.get('app') === '1';
if (installed) document.documentElement.classList.add('is-app');
const start = installed ? 'coach' : 'home';
let current = '';

function resolve(hash) {
  if (hash.startsWith('#community/')) return {screen:'community',target:null};
  let name = '';
  try { name = decodeURIComponent(hash.replace(/^#/,'')); }
  catch { return {screen:start,target:null}; }
  if (!name || name === 'top') return {screen:start,target:null};
  if (name.startsWith('result=')) return {screen:'coach',target:null};
  if (/^booth(-result)?=/.test(name)) return {screen:'booth-connect',target:null};
  const element = document.getElementById(name);
  const screen = element?.closest('[data-screen]');
  if (!screen || (installed && screen.id === 'home')) return {screen:start,target:null};
  return {screen:screen.id,target:element === screen ? null : element};
}

function focusTitle(screen) {
  const title = screen.querySelector('h1');
  if (!title) return;
  if (!title.hasAttribute('tabindex')) title.setAttribute('tabindex','-1');
  title.focus({preventScroll:true});
}

function show(name,{target = null,focus = false} = {}) {
  current = name;
  for (const screen of screens) screen.hidden = screen.id !== name;
  document.documentElement.dataset.currentScreen = name;
  for (const link of links) {
    if (resolve(link.hash).screen === name) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  // 화면 안의 보기를 맞출 기회를 준다(연습실의 곡 찾기와 고른 곡, 커뮤니티의 곡 게시판과 게시글). 내리기 전에 알려야 고른 곡으로 내려간다
  document.dispatchEvent(new CustomEvent('screen:change',{detail:{name,target}}));
  refreshTitle();
  if (target && !target.hidden) target.scrollIntoView();
  else window.scrollTo(0,0);
  if (focus) focusTitle(document.getElementById(name));
}

// 스크립트가 화면을 바꿀 때 쓴다(기록 보기, 대결 이어 하기, 커뮤니티의 곡 검색 등). 주소도 바꿔 뒤로 가기가 맞게 한다.
// 화면 이름만 주면 이미 그 화면일 때 주소를 그대로 둔다(#result= 공유 주소, #mr-coach 등). 다만 커뮤니티의 곡 게시판이나
// 게시글에서 'community'를 주면 커뮤니티 홈으로 간다. 'community/song/곡'처럼 화면 안의 주소를 주면 그 주소로 간다
export function navigate(name,{target = null,focus = false} = {}) {
  if (installed && name === 'home') name = start;
  const hash = name === 'home' ? '' : '#'+name;
  const {screen} = resolve(hash);
  const here = screen === name
    ? resolve(location.hash).screen === name && !location.hash.startsWith(hash+'/')
    : location.hash === hash;
  if (!here) history.pushState(null,'',hash || location.pathname+location.search);
  show(screen,{target,focus});
}

export const currentScreen = () => current;

// 탭 제목은 화면 제목을 쓴다(커뮤니티는 곡이나 글 제목). 홈은 사이트 이름 그대로.
// 화면 안의 내용이 제목을 바꾼 뒤에도 부른다(처음 열 때 커뮤니티의 곡 게시판 등)
export function refreshTitle() {
  const title = document.getElementById(current)?.querySelector('h1')?.textContent.trim();
  document.title = current === 'home' || !title ? siteTitle : title + ' | 보이스랩';
}

history.scrollRestoration = 'manual';
window.addEventListener('hashchange',() => show(resolve(location.hash).screen,{target:resolve(location.hash).target,focus:true}));
// 지금 주소와 같은 링크를 누르면 주소가 바뀌지 않아 hashchange가 오지 않는다. 그때는 여기서 화면을 맞춘다
document.addEventListener('click',event => {
  const link = event.target.closest('a[href^="#"]');
  if (!link || event.defaultPrevented) return;
  // 본문 바로가기는 주소를 바꾸지 않고 지금 화면의 제목으로 간다(화면 밖의 #main을 주소에 두면 다른 화면으로 바뀐다)
  if (link.hash === '#main') {
    event.preventDefault();
    window.scrollTo(0,0);
    focusTitle(document.getElementById(current));
    return;
  }
  const {screen,target} = resolve(link.hash);
  // 메뉴에서 지금 화면을 다시 누르면 그 화면의 처음으로 간다(연습실은 곡 찾기로, 커뮤니티는 커뮤니티 홈으로)
  if (link.hasAttribute('data-section-link') && screen === current) {
    event.preventDefault();
    window.scrollTo(0,0);
    document.dispatchEvent(new CustomEvent('screen:reselect',{detail:screen}));
    return;
  }
  if (link.hash !== location.hash) return;
  event.preventDefault();
  show(screen,{target,focus:screen !== current || !target});
});
show(resolve(location.hash).screen,{target:resolve(location.hash).target});
