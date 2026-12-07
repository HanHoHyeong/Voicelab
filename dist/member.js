import { demoSong } from './catalog.js';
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
  const liked = Boolean(profile && post.likes.includes(profile.id));
  const comments = post.comments.map(comment =>
    '<li><b>' + safe(comment.author) + '</b><p>' + safe(comment.body) + '</p></li>').join('');
  const prompt = profile
    ? '<form class="community-comment" data-comment-form="' + id + '"><label class="sr-only" for="comment-' + id + '">댓글 내용</label><input id="comment-' + id + '" name="body" maxlength="300" placeholder="댓글을 남겨보세요" required><button class="btn btn-outline" type="submit">등록</button></form>'
    : '<button type="button" class="text-button" data-community-login>로그인하고 댓글 달기</button>';
  const time = post.createdAt
    ? '<time datetime="' + safe(post.createdAt) + '">' + dateFormat.format(new Date(post.createdAt)) + '</time>'
    : '<span>예시 글</span>';
  return '<article class="community-post" data-post="' + id + '"><header><div class="post-meta"><span class="post-category">' +
    safe(post.category) + '</span>' + (post.song ? '<span>' + safe(post.song) + '</span>' : '') + '</div>' +
    '<h3>' + safe(post.title) + '</h3><div class="post-meta"><span>' + safe(post.author) + '</span>' + time + '</div></header>' +
    '<p class="post-body">' + safe(post.body) + '</p><div class="post-reactions"><button class="chip" type="button" data-like="' +
    id + '" aria-pressed="' + liked + '">좋아요 <span>' + post.likes.length + '</span></button></div>' +
    '<details class="post-comments" data-comments' + (isOpen ? ' open' : '') + '><summary>댓글 ' + post.comments.length +
    '</summary>' + (comments ? '<ul>' + comments + '</ul>' : '<p>아직 댓글이 없어요</p>') + prompt + '</details></article>';
}

function initCommunity(onBrowse) {
  const feed = select('#community-feed');
  const filters = select('#community-filters');
  const composer = select('#community-form');
  const status = select('#community-status');
  const searchForm = select('#community-search-form');
  const songSearch = select('#community-song-search');
  const songResults = select('#community-song-results');
  const views = select('#community-views');
  let category = '';
  let selectedSong = '';
  let view = 'posts';
  const songKey = title => title.normalize('NFKC').replace(/\s+/g,'').toLocaleLowerCase('ko-KR');
  function catalog() {
    const titles = new Map([demoSong,...songs].map(track => [songKey(track.title),track.title]));
    for (const post of posts()) {
      if (post.song && !titles.has(songKey(post.song))) titles.set(songKey(post.song),post.song);
    }
    return [...titles.values()];
  }
  const matches = () => catalog().filter(title => songKey(title).includes(songKey(songSearch.value)));
  function renderSearch() {
    const visible = matches();
    songResults.innerHTML = visible.map(title => '<button type="button" class="chip" data-community-song="'+safe(title)+
      '" aria-pressed="'+(songKey(title)===songKey(selectedSong))+'">'+safe(title)+'</button>').join('')+
      (visible.length ? '' : '<span>검색에 맞는 곡이 없어요</span>');
  }

  function render(profile = activeProfile()) {
    const open = new Set([...feed.querySelectorAll('details[open]')].map(item => item.closest('[data-post]').dataset.post));
    const drafts = new Map([...feed.querySelectorAll('[data-comment-form]')].map(form => [form.dataset.commentForm, form.elements.body.value]));
    const visible = posts().filter(post => (!category || post.category === category) &&
      (!selectedSong || songKey(post.song ?? '') === songKey(selectedSong)));
    feed.innerHTML = visible.length
      ? visible.map(post => communityPost(post, profile, open.has(post.id))).join('')
      : '<p class="empty">이 곡과 분류에 등록된 글이 없어요</p>';
    for (const form of feed.querySelectorAll('[data-comment-form]')) {
      form.elements.body.value = drafts.get(form.dataset.commentForm) ?? '';
    }
    for (const button of filters.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.category === category));
    }
    composer.hidden = !profile;
    select('#community-sign-in').hidden = Boolean(profile);
    composer.elements.song.readOnly = Boolean(selectedSong);
    if (selectedSong) composer.elements.song.value = selectedSong;
    select('#community-selected-song').textContent = selectedSong || '전체 곡';
    select('#community-clear-song').hidden = !selectedSong;
    select('#community-posts').hidden = view !== 'posts';
    select('#community-scoreboard').hidden = view === 'posts';
    for (const button of views.querySelectorAll('button')) {
      button.setAttribute('aria-pressed',String(button.dataset.communityView === view));
    }
    renderSearch();
    onBrowse(selectedSong,view);
  }

  function selectSong(title) {
    selectedSong = title;
    songSearch.value = title;
    composer.elements.song.value = title;
    category = '';
    render();
  }
  songSearch.addEventListener('input',renderSearch);
  searchForm.addEventListener('submit',event => {
    event.preventDefault();
    const results = matches();
    const exact = results.find(title => songKey(title) === songKey(songSearch.value));
    if (exact || results.length === 1) return selectSong(exact ?? results[0]);
    songResults.querySelector('button')?.focus();
  });
  songResults.addEventListener('click',event => {
    const button = event.target.closest('[data-community-song]');
    if (!button) return;
    selectSong(button.dataset.communitySong);
    songResults.querySelector('[aria-pressed="true"]')?.focus();
  });
  select('#community-clear-song').addEventListener('click',() => {
    selectSong('');
    songSearch.focus();
  });
  views.addEventListener('click',event => {
    const next = event.target.closest('[data-community-view]')?.dataset.communityView;
    if (!next) return;
    view = next;
    render();
  });

  function save(next, message) {
    if (!writeLocal(communityKey, next)) {
      status.textContent = '브라우저에 저장할 수 없어요';
      return false;
    }
    status.textContent = message;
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
  });

  feed.addEventListener('click', event => {
    if (event.target.closest('[data-community-login]')) return openAccount();
    const button = event.target.closest('[data-like]');
    if (!button) return;
    const profile = activeProfile();
    if (!profile) return openAccount();
    const current = posts();
    const post = current.find(item => item.id === button.dataset.like);
    if (!post) return;
    const liked = post.likes.includes(profile.id);
    post.likes = liked ? post.likes.filter(id => id !== profile.id) : [...post.likes, profile.id];
    if (!save(current, liked ? '좋아요를 취소했어요' : '좋아요를 눌렀어요')) return;
    render(profile);
    [...feed.querySelectorAll('[data-like]')].find(item => item.dataset.like === post.id)?.focus();
  });

  feed.addEventListener('submit', event => {
    const form = event.target.closest('[data-comment-form]');
    if (!form) return;
    event.preventDefault();
    const profile = activeProfile();
    if (!profile) return openAccount();
    const body = form.elements.body.value.trim();
    if (!body || body.length > 300) {
      status.textContent = '댓글을 1~300자로 입력해 주세요';
      return;
    }
    const current = posts();
    const post = current.find(item => item.id === form.dataset.commentForm);
    if (!post) return;
    post.comments.push({ author: profile.name, body });
    if (!save(current, '댓글을 등록했어요')) return;
    form.reset();
    render(profile);
    [...feed.querySelectorAll('[data-comment-form]')].find(item => item.dataset.commentForm === post.id)?.elements.body.focus();
  });

  return render;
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

export function initMember(onProfileChange,onBrowse) {
  const dialog = select('#account-dialog');
  const form = select('#account-form');
  const status = select('#account-status');
  const providerNote = select('#account-provider-note');
  const loginButtons = [...document.querySelectorAll('[data-login-provider]')];
  const logout = select('#logout');
  const serverAvailable = ['http:','https:'].includes(location.protocol);
  const renderCommunity = initCommunity(onBrowse);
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
      for (const form of select('#community-feed').querySelectorAll('[data-comment-form]')) form.reset();
      select('#community-status').textContent = '';
    }
    renderAccount(profile);
    renderCommunity(profile);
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
}
