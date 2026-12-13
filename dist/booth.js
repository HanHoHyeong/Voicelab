import { songs } from './audio.js';
import { makeId, mergePracticeRecords, normalizeRecord, readLocal, writeLocal } from './practice-data.js';
import { activeProfile, openAccount } from './member.js?v=20261209-3';

// Coordinates identify the stations used in the finder examples.
export const places = [
  {id:'hadan',region:'부산',title:'하단 · 동아대 상권',area:'부산 사하구 하단동 일대',query:'부산 사하구 하단역',latitude:35.10611,longitude:128.96667,x:54,y:24},
  {id:'daeyeon',region:'부산',title:'경성대 · 부경대 상권',area:'부산 남구 대연동 일대',query:'경성대부경대역',latitude:35.13757,longitude:129.10055,x:63,y:31},
  {id:'seomyeon',region:'부산',title:'서면 상권',area:'부산 부산진구 부전동 일대',query:'부산 부산진구 서면역',latitude:35.15778,longitude:129.05917,x:43,y:22},
  {id:'daehakro',region:'서울',title:'대학로 상권',area:'서울 종로구 혜화동 일대',query:'서울 혜화역',latitude:37.58212,longitude:127.00193,x:51,y:33},
];
const boothName = id => places.find(place => place.id === id)?.title;
const pairingKey = 'voicelab.booth-pairing.';
const terminalKey = 'voicelab.booth-terminal.v1';
const sessionLength = 30 * 60 * 1000;
const clockTolerance = 2 * 60 * 1000;
const tokenPattern = /^[a-f0-9-]{32,36}$/;
const encode = value => btoa(JSON.stringify(value)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');

export function makeBoothSession(booth, now = Date.now()) {
  return { booth, token: makeId(), expires: now + sessionLength };
}

function isLive(session, now) {
  return Boolean(boothName(session?.booth) && typeof session.token === 'string' && tokenPattern.test(session.token) &&
    Number.isSafeInteger(session.expires) && session.expires > now && session.expires <= now + sessionLength + clockTolerance);
}

export function boothLink(appUrl, session, record) {
  const link = new URL(appUrl);
  const header = [1,session.booth,session.token,session.expires];
  if (record) {
    const {id,song,phrase,shift,mode,date,metrics:{before,after}} = record;
    header.push([id,songs[song].id,phrase,shift,mode,date,
      before.error,before.duration,before.score ?? null,after.error,after.duration,after.score ?? null]);
  }
  link.hash = (record ? 'booth-result=' : 'booth=') + encode(header);
  return link.href;
}

export function readBoothLink(hash, now = Date.now()) {
  const match = /^#(booth|booth-result)=([A-Za-z0-9_-]{1,1300})$/.exec(hash);
  if (!match) return null;
  let code;
  try { code = JSON.parse(atob(match[2].replace(/-/g,'+').replace(/_/g,'/'))); }
  catch { return null; }
  const result = match[1] === 'booth-result';
  if (!Array.isArray(code) || code.length !== (result ? 5 : 4) || code[0] !== 1) return null;
  const [,booth,token,expires,fields] = code;
  const session = {booth,token,expires};
  if (!isLive(session,now)) return null;
  if (!result) return {session};
  if (!Array.isArray(fields) || fields.length !== 12) return null;
  const [id,song,phrase,shift,mode,date,oldError,oldDuration,oldScore,newError,newDuration,newScore] = fields;
  if (typeof id !== 'string' || !tokenPattern.test(id)) return null;
  const record = normalizeRecord({id,song,phrase,shift,mode,date,booth,metrics:{
    before:{error:oldError,duration:oldDuration,score:oldScore},
    after:{error:newError,duration:newDuration,score:newScore},
  }});
  return record ? {session,record} : null;
}

export function matchesBoothSession(a,b) {
  return Boolean(a && b && a.booth === b.booth && a.token === b.token && a.expires === b.expires);
}

export function showQr(holder,url,alt) {
  holder.replaceChildren();
  if (!window.qrcode) return;
  const code = window.qrcode(0,'M');
  // The bundled encoder accepts bytes. Escaping the URL keeps the QR text ASCII.
  code.addData(new URL(url).href);
  code.make();
  const image = new Image();
  image.alt = alt;
  image.src = code.createDataURL(5,20);
  holder.append(image);
}

const select = selector => document.querySelector(selector);
const time = new Intl.DateTimeFormat('ko-KR',{timeStyle:'short'});
const terminalSession = () => {
  try { return JSON.parse(sessionStorage.getItem(terminalKey)); }
  catch { return null; }
};

export function canSendBoothResult() {
  return isLive(terminalSession()?.session,Date.now());
}

export function initBooth({onImport,onTerminalChange,copyText}) {
  const appPanel = select('#booth-app');
  const status = select('#booth-status');
  const terminal = select('#booth-terminal-form');
  const terminalStatus = select('#booth-terminal-status');
  const address = new URL(location.href);
  address.hash = '';
  address.search = '';
  terminal.elements.appAddress.value = address.href;
  // 예시 부스는 목록 한 줄씩 고르는 라디오(10차 시안). 값은 전처럼 terminal.elements.booth로 읽고 쓴다
  select('#booth-list').replaceChildren(...places.map((place,index) => {
    const label = document.createElement('label');
    const input = document.createElement('input');
    const name = document.createElement('span');
    input.type = 'radio';
    input.name = 'booth';
    input.value = place.id;
    input.required = true;
    input.checked = index === 0;
    name.textContent = place.region+' · '+place.title;
    label.append(input,name);
    return label;
  }));
  let incoming = null;
  const pairedSession = () => {
    const profile = activeProfile();
    const session = profile && readLocal(pairingKey+profile.id,null);
    return isLive(session,Date.now()) ? session : null;
  };

  function refresh() {
    const paired = pairedSession();
    const valid = incoming && isLive(incoming.session,Date.now());
    const current = valid && incoming.session;
    const pendingResult = current && incoming.record;
    const matching = matchesBoothSession(current,paired);
    // 연결 상태는 큰 글자 한 줄, 그 아래 보조 줄에 사용 시간
    select('#booth-paired').textContent = paired ? boothName(paired.booth)+' 연결됨' : '연결된 부스 없음';
    select('#booth-paired-time').textContent = paired ? time.format(paired.expires)+'까지' : '';
    select('#booth-paired-time').hidden = !paired;
    select('#booth-unpair').hidden = !paired;
    select('#booth-accept').hidden = !current || Boolean(pendingResult) || matching;
    select('#booth-import-result').hidden = !pendingResult || !matching;
    // 받은 결과는 한 줄: 왼쪽에 부스 · 곡, 오른쪽에 점수
    const pending = select('#booth-pending');
    pending.classList.toggle('line',Boolean(pendingResult));
    if (!current) pending.replaceChildren();
    else if (pendingResult) {
      const name = document.createElement('span');
      const score = document.createElement('span');
      name.textContent = boothName(current.booth)+' · '+songs[pendingResult.song].title;
      score.className = 'ttl';
      score.textContent = pendingResult.metrics.after.score === undefined ? '점수 없음' : pendingResult.metrics.after.score+'점';
      pending.replaceChildren(name,score);
    } else pending.textContent = boothName(current.booth)+'에서 연결 요청을 받았어요';
    select('#booth-pending-help').textContent = pendingResult && !matching
      ? '먼저 부스 화면의 연결 QR을 열어 같은 부스를 연결해 주세요'
      : current && !pendingResult && !matching ? '이 부스의 결과만 현재 프로필로 받을 수 있어요' : '';
  }

  function receive(hash, scroll = true) {
    incoming = readBoothLink(hash);
    status.textContent = incoming ? '' : 'QR을 읽을 수 없거나 사용 시간이 지나 시연 화면에서 새 QR을 열어야 해요';
    refresh();
    if (scroll) {
      select('#booth-connect-title').focus({preventScroll:true});
      appPanel.scrollIntoView();
    }
  }

  function showTerminal() {
    const current = terminalSession();
    const live = isLive(current?.session,Date.now());
    const output = select('#booth-terminal-output');
    output.hidden = !live;
    if (live) {
      terminal.elements.booth.value = current.session.booth;
      terminal.elements.appAddress.value = current.address;
      const url = boothLink(current.address,current.session);
      select('#booth-pair-url').value = url;
      showQr(select('#booth-pair-image'),url,'보이스랩 부스 연결 QR');
      select('#booth-terminal-expiry').textContent = boothName(current.session.booth)+' · '+time.format(current.session.expires)+'까지';
    }
    onTerminalChange();
  }

  select('#booth-link-form').addEventListener('submit', event => {
    event.preventDefault();
    const field = event.currentTarget.elements.link;
    const value = field.value.trim();
    let hash = value;
    if (!value.startsWith('#')) {
      try { hash = new URL(value).hash; }
      catch { hash = ''; }
    }
    receive(hash,false);
    if (incoming) field.value = '';
  });
  select('#booth-accept').addEventListener('click', () => {
    if (!incoming || incoming.record || !isLive(incoming.session,Date.now())) return;
    const profile = activeProfile();
    if (!profile) return openAccount();
    if (!writeLocal(pairingKey+profile.id,incoming.session)) {
      status.textContent = '연결 정보를 저장할 수 없어요';
      return;
    }
    status.textContent = '연결됐으니 웹에서 연습을 마친 뒤 결과 QR을 열어 주세요';
    incoming = null;
    refresh();
  });
  select('#booth-unpair').addEventListener('click', () => {
    const profile = activeProfile();
    if (!profile) return;
    status.textContent = writeLocal(pairingKey+profile.id,null) ? '부스 연결을 해제했어요' : '연결을 해제할 수 없어요';
    refresh();
  });
  select('#booth-import-result').addEventListener('click', () => {
    const profile = activeProfile();
    const paired = pairedSession();
    if (!profile || !incoming?.record || !matchesBoothSession(paired,incoming.session)) {
      refresh();
      return;
    }
    try {
      const {added} = mergePracticeRecords(profile,[incoming.record]);
      status.textContent = added ? '부스 결과를 내 성장기록에 저장했어요' : '이미 저장한 부스 결과예요';
      onImport();
    } catch (error) { status.textContent = error.message; }
  });
  terminal.addEventListener('submit', event => {
    event.preventDefault();
    let appUrl;
    try {
      appUrl = new URL(terminal.elements.appAddress.value.trim());
      if (!['http:','https:'].includes(appUrl.protocol) || appUrl.username || appUrl.password || appUrl.href.length > 200) throw new Error();
    } catch {
      terminalStatus.textContent = '휴대폰에서 열 수 있는 보이스랩 웹 주소를 입력해 주세요';
      return;
    }
    appUrl.search = '';
    appUrl.hash = '';
    try {
      sessionStorage.setItem(terminalKey,JSON.stringify({session:makeBoothSession(terminal.elements.booth.value),address:appUrl.href}));
      terminalStatus.textContent = /^(localhost|127\.0\.0\.1)$/.test(appUrl.hostname)
        ? '휴대폰에서 시연하려면 휴대폰으로 접속할 수 있는 보이스랩 주소를 입력해 주세요'
        : '휴대폰 카메라로 연결 QR을 열 수 있어요';
      showTerminal();
    } catch { terminalStatus.textContent = '부스 연결 QR을 만들 수 없어요'; }
  });
  select('#booth-close-terminal').addEventListener('click', () => {
    sessionStorage.removeItem(terminalKey);
    terminalStatus.textContent = '시연용 QR 표시를 종료했어요';
    showTerminal();
  });
  select('#copy-booth').addEventListener('click', async () => {
    const link = select('#booth-pair-url');
    try { await copyText(link.value); terminalStatus.textContent = '연결 링크를 복사했어요'; }
    catch { link.select(); terminalStatus.textContent = '선택된 링크를 직접 복사해 주세요'; }
  });
  const checkHash = () => {
    if (/^#booth(?:-result)?=/.test(location.hash)) receive(location.hash);
  };
  window.addEventListener('hashchange',checkHash);
  const update = () => {
    if (document.hidden) return;
    refresh();
    if (!select('#booth-terminal-output').hidden && !canSendBoothResult()) showTerminal();
  };
  window.addEventListener('focus',update);
  setInterval(update,15000);
  refresh();
  showTerminal();
  checkHash();
  return {refresh,resultUrl(record) {
    const current = terminalSession();
    return isLive(current?.session,Date.now()) ? boothLink(current.address,current.session,record) : null;
  }};
}
