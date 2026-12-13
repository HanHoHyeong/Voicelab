import { demoSong } from './catalog.js?v=20261209-3';
import { makeId, readLocal, writeLocal } from './practice-data.js';
import { songs } from './audio.js';

const profileKey = 'voicelab.demo-profiles.v1';
const sessionKey = 'voicelab.demo-session.v1';
const authChangeKey = 'voicelab.auth-change.v1';
const communityKey = 'voicelab.community.v1';
const loginLabels = {kakao:'카카오',naver:'네이버',google:'Google',account:'보이스랩'};
const accountPopup = new URLSearchParams(location.search).get('account')==='popup';
let signedInAccount = null;
const categories = ['연습 질문', '노래 추천', '연습 후기'];
const dateFormat = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'long', timeStyle: 'short' });
const initialPosts = [
  {
    id: 'example-humming', category: '연습 질문', author: '보이스랩', song: demoSong.title,
    title: '도입부 첫 음은 어떻게 맞추나요?',
    body: '첫 소절이 들어오는 부분을 반복하고 허밍으로 첫 음을 맞춰 보세요 반주를 켰을 때 첫 음을 놓치는 분들은 어떤 방법으로 연습하시나요?',
    likes: [], comments: [],
  },
  {
    id: 'example-soft-wave', category: '노래 추천', author: '보이스랩', song: demoSong.title,
    title: '후렴 고음과 끝부분 긴 음 연습',
    body: '후렴은 고음 직전부터 짧게 반복하고 마무리는 끝 음이 얼마나 유지되는지 확인해 보세요 도움이 된 연습 구간을 공유해 주세요',
    likes: [], comments: [],
  },
];

export const safe = value => String(value).replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);

const select = selector => document.querySelector(selector);
const list = (key, fallback) => {
  const value = readLocal(key, fallback);
  return Array.isArray(value) ? value : fallback;
};
const profiles = () => list(profileKey, []);
function posts() {
  const saved = list(communityKey, null);
  if (!saved) return structuredClone(initialPosts);
  return saved.map(post => {
    const example = initialPosts.find(item => item.id === post.id);
    return example ? { ...post, song:example.song, title:example.title, body:example.body } : post;
  });
}
const nicknameKey = value => value.normalize('NFKC').toLocaleLowerCase('ko-KR');

export function activeProfile() {
  if (signedInAccount) return signedInAccount;
  const id = readLocal(sessionKey, null);
  return profiles().find(profile => profile.id === id) ?? null;
}

function showAccountDialog() {
  const dialog = select('#account-dialog');
  if (!dialog.open) {
    select('#account-status').textContent = '';
    if (accountPopup) dialog.show();
    else dialog.showModal();
  }
}

export function openAccount() {
  if (!accountPopup && !activeProfile()) {
    const url = new URL(location.href);
    url.search = '?account=popup';
    url.hash = '';
    const popup = window.open(url.href,'_blank','popup,width=480,height=660');
    if (popup) {
      popup.opener = null;
      return;
    }
  }
  showAccountDialog();
}

function renderAccount(profile) {
  const button = select('#account-button');
  button.textContent = profile ? '내 계정' : '로그인';
  button.setAttribute('aria-label',profile ? '내 계정' : '로그인 새 창 열기');
  if (profile) button.setAttribute('aria-haspopup','dialog');
  else button.removeAttribute('aria-haspopup');
  select('#profile-name').textContent = profile?.name ?? '';
  select('#account-sign-in').hidden = Boolean(profile);
  select('#local-account').hidden = !profiles().length;
  select('#account-signed-in').hidden = !profile;
  const provider = loginLabels[profile?.provider];
  select('#profile-provider').hidden = !provider;
  select('#profile-provider').textContent = provider ? provider+' 계정으로 연결됨' : '';
}

function communityPost(post, profile, isOpen) {
  const id = safe(post.id);
  const liked = post.likes.includes(likeOwner(profile));
  const comments = post.comments.map(comment =>
    '<li><b>' + safe(comment.author) + '</b><p>' + safe(comment.body) + '</p></li>').join('');
  const prompt = profile
    ? '<form class="community-comment" data-comment-form="' + id + '"><label class="sr-only" for="comment-' + id + '">댓글 내용</label><input id="comment-' + id + '" name="body" maxlength="300" placeholder="댓글을 남겨보세요" required><button class="btn btn-end" type="submit">등록</button></form>'
    : '<button type="button" class="text-button" data-community-login>로그인하고 댓글 달기</button>';
  const time = post.createdAt
    ? '<time datetime="' + safe(post.createdAt) + '">' + dateFormat.format(new Date(post.createdAt)) + '</time>'
    : '예시 글';
  // 10차 시안: 분류 · 곡 · 글쓴이와 때를 한 줄에, 본문, 그 아래 좋아요와 댓글. 글 제목은 게시글 화면의 제목으로 보인다
  return '<article class="community-post" data-post="' + id + '"><p class="post-meta"><span>' + safe(post.category) + '</span>' +
    (post.song ? '<span>' + safe(post.song) + '</span>' : '') + '<span>' + safe(post.author) + ' · ' + time + '</span></p>' +
    '<p class="post-body">' + safe(post.body) + '</p>' +
    '<div class="post-foot"><button class="post-like" type="button" data-like="' + id + '" aria-pressed="' + liked + '">좋아요 <span>' +
    post.likes.length + '</span></button><details class="post-comments" data-comments' + (isOpen ? ' open' : '') + '><summary>댓글 ' +
    post.comments.length + '</summary>' + (comments ? '<ul>' + comments + '</ul>' : '<p>아직 댓글이 없어요</p>') + prompt + '</details></div></article>';
}

const songKey = title => title.normalize('NFKC').replace(/\s+/g,'').toLocaleLowerCase('ko-KR');
const songRoute = title => 'community/song/' + encodeURIComponent(title);
const postRoute = id => 'community/post/' + encodeURIComponent(id);
const likeOwner = profile => profile?.id ?? 'browser-guest';

function communityRoute(hash) {
  const match = /^#community\/(song|post)\/([^/]+)$/.exec(hash);
  if (match) {
    try {
      const value = decodeURIComponent(match[2]).trim();
      if (value && value.length <= (match[1] === 'song' ? 60 : 128)) return {screen:match[1],value};
    } catch {
      return {screen:'home',value:''};
    }
  }
  return {screen:'home',value:''};
}

function postTitles(entries, empty, showLikes = false) {
  if (!entries.length) return '<p class="empty">' + empty + '</p>';
  return '<ul class="community-post-list">' + entries.map(post =>
    '<li><a href="#' + postRoute(post.id) + '"><strong>' + safe(post.title) + '</strong>' +
    (showLikes ? '<span>좋아요 ' + post.likes.length + '</span>' : '') + '</a></li>'
  ).join('') + '</ul>';
}

function initCommunity(onBrowse,navigateTo) {
  const feed = select('#community-feed');
  const filters = select('#community-filters');
  const composer = select('#community-form');
  const status = select('#community-status');
  const detail = select('#community-detail');
  const detailBody = select('#community-detail-body');
  const detailStatus = select('#community-detail-status');
  const searchForm = select('#community-search-form');
  const songSearch = select('#community-song-search');
  const songResults = select('#community-song-results');
  const views = select('#community-views');
  const recommendations = select('#community-recommendations');
  const back = select('#community-back');
  // 1000 아래는 글 쓰기를 따로 연다(10차 시안 '폰 · 글 쓰기'). 연 상태는 이 페이지에서 쌓은 기록의 표시로 안다
  const page = select('#community');
  const pageMark = String(Date.now());
  const composeOpen = () => history.state?.community === pageMark;
  let currentHash = '';
  let screen = 'home';
  let category = '';
  let selectedSong = '';
  let selectedPost = '';
  let view = 'posts';

  function catalog() {
    const titles = new Map([demoSong,...songs].map(track => [songKey(track.title),track.title]));
    for (const post of posts()) {
      if (post.song && !titles.has(songKey(post.song))) titles.set(songKey(post.song),post.song);
    }
    return [...titles.values()];
  }
  const matches = () => catalog().filter(title => songKey(title).includes(songKey(songSearch.value)));
  // 찾은 곡은 곡 게시판으로 가는 글자 링크를 고르기 줄처럼 나란히 둔다
  function renderSearch() {
    const visible = matches();
    songResults.innerHTML = visible.length
      ? visible.map(title => '<a href="#'+songRoute(title)+'">'+safe(title)+'</a>').join('')
      : '<span class="empty">이 제목의 게시판을 열려면 곡 검색을 눌러 주세요</span>';
  }

  function renderDetail(post,profile) {
    const draft = detailBody.querySelector('[data-comment-form]')?.elements.body.value;
    const isOpen = detailBody.querySelector('details')?.open ?? false;
    detailBody.innerHTML = post
      ? communityPost(post,profile,isOpen)
      : '<p class="empty">이 브라우저에서 게시글을 찾을 수 없어요</p>';
    const commentForm = detailBody.querySelector('[data-comment-form]');
    if (commentForm) commentForm.elements.body.value = draft ?? '';
  }

  function render(profile = activeProfile()) {
    const all = posts();
    const post = screen === 'post' ? all.find(item => item.id === selectedPost) : null;
    const atHome = screen === 'home';
    const inSong = screen === 'song';
    select('#community-title').textContent = post?.title ?? (inSong ? selectedSong : atHome ? '노래 커뮤니티' : '게시글');
    back.hidden = atHome;
    back.href = post?.song ? '#' + songRoute(post.song) : '#community';
    back.textContent = post?.song ? '곡별 게시글 목록' : '커뮤니티 홈';
    select('#community-search-panel').hidden = !atHome;
    select('#community-song-menu').hidden = !inSong;
    recommendations.hidden = !atHome;
    select('#community-posts').hidden = screen === 'post' || view !== 'posts';
    select('#community-scoreboard').hidden = !inSong || view === 'posts';
    detail.hidden = screen !== 'post';

    if (atHome) {
      const popular = all.filter(item => item.likes.length > 0)
        .sort((a,b) => b.likes.length - a.likes.length).slice(0,5);
      select('#community-recommended-list').innerHTML = postTitles(popular,'좋아요를 받은 게시물이 여기에 표시돼요',true);
      renderSearch();
    }
    if (screen === 'post') {
      renderDetail(post,profile);
    } else {
      const visible = atHome ? all : all.filter(item => songKey(item.song ?? '') === songKey(selectedSong) &&
        (!category || item.category === category));
      select('#community-list-title').textContent = atHome ? '최근 게시글' : '곡별 게시글';
      feed.innerHTML = postTitles(visible,atHome ? '아직 등록된 게시글이 없어요' : '이 곡과 분류에 등록된 글이 없어요');
    }
    filters.hidden = !inSong;
    for (const button of filters.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.category === category));
    }
    composer.hidden = !profile;
    select('#community-sign-in').hidden = Boolean(profile);
    composer.elements.song.readOnly = inSong;
    if (inSong) composer.elements.song.value = selectedSong;
    for (const button of views.querySelectorAll('button')) {
      button.setAttribute('aria-pressed',String(button.dataset.communityView === view));
    }
    onBrowse(selectedSong,view,screen);
  }

  function show(hash) {
    // 다른 화면에 갔다가 돌아오면 글 쓰기를 연 상태도 기록에 맞춘다
    page.dataset.view = composeOpen() ? 'write' : 'feed';
    if (hash === currentHash) return;
    currentHash = hash;
    const route = communityRoute(hash);
    screen = route.screen;
    selectedSong = screen === 'song'
      ? (catalog().find(title => songKey(title) === songKey(route.value)) ?? route.value) : '';
    selectedPost = screen === 'post' ? route.value : '';
    category = '';
    view = 'posts';
    songSearch.value = '';
    composer.reset();
    status.textContent = '';
    detailStatus.textContent = '';
    detailBody.replaceChildren();
    render();
  }

  songSearch.addEventListener('input',renderSearch);
  searchForm.addEventListener('submit',event => {
    event.preventDefault();
    const query = songSearch.value.trim();
    if (!query) return;
    const results = matches();
    const exact = results.find(title => songKey(title) === songKey(query));
    if (exact || results.length <= 1) {
      navigateTo(songRoute(exact ?? results[0] ?? query));
      return;
    }
    songResults.querySelector('a')?.focus();
  });
  views.addEventListener('click',event => {
    const next = event.target.closest('[data-community-view]')?.dataset.communityView;
    if (!next) return;
    view = next;
    render();
  });

  // 글 쓰기는 뒤로 가기, 글 등록, 메뉴의 커뮤니티 다시 누르기로 닫는다
  function openCompose() {
    if (page.dataset.view === 'write') return;
    page.dataset.view = 'write';
    history.pushState({...history.state, community:pageMark}, '', location.href);
    window.scrollTo(0,0);
    select('#compose-title').focus({preventScroll:true});
  }
  function closeCompose() {
    if (page.dataset.view !== 'write') return;
    if (composeOpen()) return history.back();
    page.dataset.view = 'feed';
  }
  select('#community-write').addEventListener('click', openCompose);
  window.addEventListener('popstate', () => {
    const next = composeOpen() ? 'write' : 'feed';
    if (page.dataset.view === next) return;
    page.dataset.view = next;
    if (page.hidden) return;
    window.scrollTo(0,0);
    select(next === 'write' ? '#compose-title' : '#community-title').focus({preventScroll:true});
  });
  // 메뉴의 커뮤니티를 다시 누르면 글 쓰기를 닫고, 글 목록에서는 곡 게시판이나 게시글에서 커뮤니티 홈으로 간다
  document.addEventListener('screen:reselect', event => {
    if (event.detail !== 'community') return;
    if (page.dataset.view === 'write') closeCompose();
    else if (screen !== 'home') navigateTo('community');
  });

  function save(next, message, feedback = status) {
    if (!writeLocal(communityKey, next)) {
      feedback.textContent = '브라우저에 저장할 수 없어요';
      return false;
    }
    feedback.textContent = message;
    return true;
  }

  filters.addEventListener('click', event => {
    const button = event.target.closest('[data-category]');
    if (!button) return;
    category = button.dataset.category;
    render();
  });

  composer.addEventListener('submit', event => {
    event.preventDefault();
    const profile = activeProfile();
    if (!profile) return openAccount();
    const data = new FormData(composer);
    const kind = data.get('category');
    const title = data.get('title').trim();
    const song = data.get('song').trim();
    const body = data.get('body').trim();
    if (!categories.includes(kind) || !title || !body || title.length > 80 || body.length > 1200 || song.length > 60) {
      status.textContent = '분류와 제목 그리고 내용을 확인해 주세요';
      return;
    }
    const post = {
      id: makeId(), category: kind, title, song, body, author: profile.name,
      createdAt: new Date().toISOString(), likes: [], comments: [],
    };
    if (!save([post, ...posts()], '글을 등록했어요')) return;
    composer.reset();
    category = '';
    render(profile);
    closeCompose();
  });

  detailBody.addEventListener('click', event => {
    if (event.target.closest('[data-community-login]')) return openAccount();
    const button = event.target.closest('[data-like]');
    if (!button) return;
    const profile = activeProfile();
    const owner = likeOwner(profile);
    const current = posts();
    const post = current.find(item => item.id === button.dataset.like);
    if (!post) return;
    const liked = post.likes.includes(owner);
    post.likes = liked ? post.likes.filter(id => id !== owner) : [...post.likes, owner];
    if (!save(current, liked ? '좋아요를 취소했어요' : '좋아요를 눌렀어요',detailStatus)) return;
    render(profile);
    detailBody.querySelector('[data-like]')?.focus();
  });

  detailBody.addEventListener('submit', event => {
    const form = event.target.closest('[data-comment-form]');
    if (!form) return;
    event.preventDefault();
    const profile = activeProfile();
    if (!profile) return openAccount();
    const body = form.elements.body.value.trim();
    if (!body || body.length > 300) {
      detailStatus.textContent = '댓글을 1~300자로 입력해 주세요';
      return;
    }
    const current = posts();
    const post = current.find(item => item.id === form.dataset.commentForm);
    if (!post) return;
    post.comments.push({ author: profile.name, body });
    if (!save(current, '댓글을 등록했어요',detailStatus)) return;
    form.reset();
    render(profile);
    detailBody.querySelector('[data-comment-form]')?.elements.body.focus();
  });

  return {render,show};
}


function initOwnAccount(status,onSuccess) {
  const panel = select('#own-account');
  const form = select('#own-account-form');
  const submit = form.querySelector('[type="submit"]');
  const retry = select('#own-account-retry');
  const back = select('#own-account-back');
  const modes = [...panel.querySelectorAll('[data-account-mode]')];
  const {contact,name,code} = form.elements;
  let mode = 'register';
  let awaitingCode = false;
  let busy = false;
  let available = false;

  function render() {
    const registering = mode==='register';
    select('#own-account-name').hidden = !registering;
    select('#own-account-code').hidden = !awaitingCode;
    name.required = registering;
    code.required = awaitingCode;
    contact.readOnly = awaitingCode || busy;
    name.readOnly = awaitingCode || busy;
    back.disabled = busy;
    submit.disabled = busy || !available;
    retry.disabled = busy || !available;
    retry.hidden = !awaitingCode;
    submit.textContent = awaitingCode ? '인증하고 '+(registering ? '가입하기' : '로그인') : '인증 코드 받기';
    for (const button of modes) {
      button.disabled = busy;
      button.setAttribute('aria-pressed',String(button.dataset.accountMode===mode));
    }
  }

  function resetStep() {
    awaitingCode = false;
    code.value = '';
    render();
  }

  for (const button of modes) {
    button.addEventListener('click',() => {
      mode = button.dataset.accountMode;
      status.textContent = available ? '' : '인증 서비스가 연결되면 코드를 받을 수 있어요';
      resetStep();
    });
  }
  back.addEventListener('click',() => {
    panel.hidden = true;
    status.textContent = '';
    resetStep();
    select('[data-login-provider="account"]').focus();
  });
  retry.addEventListener('click',() => {
    resetStep();
    form.requestSubmit();
  });

  form.addEventListener('submit',async event => {
    event.preventDefault();
    if (busy || !available) return;
    const finishing = awaitingCode;
    const fields = finishing ? {code:code.value} : {mode,contact:contact.value,name:name.value};
    busy = true;
    render();
    status.textContent = finishing ? '인증 코드를 확인하고 있어요' : '인증 코드를 보내고 있어요';
    try {
      const response = await fetch('/auth/account/'+(finishing ? 'finish' : 'start'),{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(fields),
      });
      const {result} = await response.json();
      if (result==='sent') {
        awaitingCode = true;
        status.textContent = '받은 인증 코드를 입력해 주세요';
        render();
        code.focus();
        return;
      }
      if (result==='success') {
        form.reset();
        resetStep();
        panel.hidden = true;
        await onSuccess();
        return;
      }
      if (['exists','notFound','expired'].includes(result)) resetStep();
      if (result==='exists') mode = 'login';
      if (result==='notFound') mode = 'register';
      const messages = {
        invalid:'이메일 주소나 번호와 닉네임을 확인해 주세요',
        invalidCode:'인증 코드가 맞는지 확인해 주세요',
        unavailable:'인증 서비스가 아직 연결되지 않았어요',
        rateLimited:'요청이 많아요 잠시 후 다시 시도해 주세요',
        deliveryFailed:'인증을 진행하지 못했어요 잠시 후 다시 시도해 주세요',
        expired:'인증 코드가 만료됐어요 새 코드를 받아 주세요',
        exists:'이미 가입된 계정이에요 로그인으로 진행해 주세요',
        notFound:'가입된 계정이 없어요 회원가입으로 진행해 주세요',
      };
      status.textContent = Object.hasOwn(messages,result) ? messages[result] : messages.deliveryFailed;
    } catch {
      status.textContent = '인증 서비스에 연결할 수 없어요';
    } finally {
      busy = false;
      render();
    }
  });
  render();
  return {
    show() {
      panel.hidden = false;
      status.textContent = available ? '' : '인증 서비스가 연결되면 코드를 받을 수 있어요';
      contact.focus();
    },
    setAvailable(enabled) {
      available = enabled;
      render();
    },
  };
}

export function initMember(onProfileChange,onBrowse,navigateTo) {
  const dialog = select('#account-dialog');
  const form = select('#account-form');
  const status = select('#account-status');
  const providerNote = select('#account-provider-note');
  const loginButtons = [...document.querySelectorAll('[data-login-provider]')];
  const logout = select('#logout');
  const serverAvailable = ['http:','https:'].includes(location.protocol);
  const community = initCommunity(onBrowse,navigateTo);
  let previousProfile = activeProfile();
  let authRequest = 0;
  const ownAccount=initOwnAccount(status,async () => {
    await refreshAuthentication();
    status.textContent = signedInAccount ? '보이스랩 계정으로 로그인했어요' : '로그인 상태를 확인할 수 없어요';
    if (signedInAccount) completeLogin();
  });

  function notifyAuthChange() {
    if (serverAvailable) writeLocal(authChangeKey,makeId());
  }

  function completeLogin() {
    notifyAuthChange();
    if (accountPopup) window.close();
  }

  function refresh() {
    const profile = activeProfile();
    const previous = previousProfile;
    const changed = profile?.id !== previous?.id;
    previousProfile = profile;
    if (changed) {
      select('#community-form').reset();
      for (const form of select('#community-detail-body').querySelectorAll('[data-comment-form]')) form.reset();
      select('#community-status').textContent = '';
    }
    renderAccount(profile);
    community.render(profile);
    if (changed) onProfileChange(previous);
  }

  function showProviders(available, note = '') {
    for (const button of loginButtons) {
      const provider = button.dataset.loginProvider;
      button.disabled = provider!=='account' && !available.includes(provider);
    }
    ownAccount.setAvailable(available.includes('account'));
    providerNote.textContent = note || (available.length < loginButtons.length ? '연결이 완료된 계정으로 로그인할 수 있어요' : '');
    providerNote.hidden = !providerNote.textContent;
  }

  async function refreshAuthentication() {
    if (!serverAvailable) {
      showProviders([],'소셜 로그인은 서버에 연결된 웹앱에서 사용할 수 있어요');
      return;
    }
    const request = ++authRequest;
    try {
      const response = await fetch('/auth/session',{cache:'no-store'});
      if (!response.ok) throw new Error('Cannot read session');
      const data = await response.json();
      if (!Array.isArray(data.providers)) throw new Error('Invalid login response');
      if (request!==authRequest) return;
      const profile = data.profile;
      signedInAccount = Object.hasOwn(loginLabels,profile?.provider) &&
        typeof profile.id==='string' && typeof profile.name==='string' ? profile : null;
      showProviders(data.providers,data.providers.length ? '' : '로그인 서비스가 아직 연결되지 않았어요');
      refresh();
    } catch {
      if (request!==authRequest) return;
      signedInAccount = null;
      showProviders([],'로그인 서비스에 연결할 수 없어요');
      refresh();
    }
  }

  for (const button of loginButtons) {
    button.addEventListener('click',() => {
      const provider = button.dataset.loginProvider;
      if (provider==='account') ownAccount.show();
      else if (!button.disabled) location.assign('/auth/'+provider+'/start'+(accountPopup ? '?mode=popup' : ''));
    });
  }
  for (const trigger of document.querySelectorAll('[data-account-open]')) trigger.addEventListener('click', openAccount);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const name = form.elements.nickname.value.trim().normalize('NFKC');
    if (name.length < 2 || name.length > 20) {
      status.textContent = '닉네임은 2~20자로 입력해 주세요';
      return;
    }
    const profile = profiles().find(profile => nicknameKey(profile.name) === nicknameKey(name));
    if (!profile) {
      status.textContent = '이 기기에 저장된 닉네임을 입력해 주세요';
      return;
    }
    if (!writeLocal(sessionKey, profile.id)) {
      status.textContent = '기기 내 로그인 상태를 저장할 수 없어요';
      return;
    }
    form.reset();
    refresh();
    if (accountPopup) window.close();
    else dialog.close();
  });

  logout.addEventListener('click', async () => {
    if (signedInAccount) {
      logout.disabled = true;
      authRequest++;
      try {
        const response=await fetch('/auth/logout',{method:'POST'});
        if (!response.ok) throw new Error('Cannot end session');
        signedInAccount = null;
        notifyAuthChange();
      } catch {
        status.textContent = '로그아웃하지 못했어요 다시 시도해 주세요';
        return;
      } finally {
        logout.disabled = false;
      }
    }
    if (!writeLocal(sessionKey, null)) {
      refresh();
      status.textContent = '로그아웃 상태를 저장할 수 없어요';
      return;
    }
    refresh();
    if (accountPopup) status.textContent = '';
    else dialog.close();
  });
  window.addEventListener('storage', event => {
    if (event.key === null || [profileKey, sessionKey, communityKey].includes(event.key)) refresh();
    if (!accountPopup && (event.key === null || event.key===authChangeKey)) refreshAuthentication();
  });
  if (!accountPopup) window.addEventListener('focus',refreshAuthentication);
  refresh();
  const url = new URL(location.href);
  const login = url.searchParams.get('login');
  if (login && serverAvailable) {
    url.searchParams.delete('login');
    history.replaceState(null,'',url);
  }
  if (accountPopup) {
    window.opener = null;
    document.documentElement.classList.add('account-popup');
    document.title = '보이스랩 로그인';
    const back = new URL(url);
    back.searchParams.delete('account');
    select('#account-popup-back').href = back.href;
    dialog.querySelector('form[method="dialog"]').addEventListener('submit',event => {
      event.preventDefault();
      window.close();
    });
    showAccountDialog();
  }
  refreshAuthentication().then(() => {
    if (!login || !serverAvailable) return;
    const messages = {
      unavailable:'아직 연결되지 않은 로그인 방식이에요',
      expired:'로그인 시간이 지났어요 다시 시도해 주세요',
      cancelled:'로그인을 취소했어요',
      failed:'로그인을 마치지 못했어요 다시 시도해 주세요',
    };
    const message = login==='success'
      ? signedInAccount ? '계정이 연결됐어요' : messages.failed
      : messages[login];
    if (typeof message!=='string') return;
    showAccountDialog();
    status.textContent = message;
    if (login==='success' && signedInAccount) completeLogin();
  });
  return community;
}
