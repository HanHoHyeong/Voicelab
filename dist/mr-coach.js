import { monitorVoice, noteLabel, stamp } from './audio.js';

const select = selector => document.querySelector(selector);
const watchUrl = id => 'https://www.youtube.com/watch?v='+id;
let playerApi;

export function parseVideoId(value) {
  let url;
  try { url = new URL(value.trim()); }
  catch { return null; }
  if (!['http:','https:'].includes(url.protocol)) return null;
  const [,route,path] = url.pathname.split('/');
  const id = url.hostname==='youtu.be' ? route
    : ['youtube.com','www.youtube.com','m.youtube.com','www.youtube-nocookie.com'].includes(url.hostname)
      ? route==='watch' ? url.searchParams.get('v') : ['embed','shorts','live'].includes(route) ? path : null : null;
  return typeof id==='string' && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
}

export function parseTime(text) {
  const value = text.trim();
  if (/^\d{1,5}$/.test(value)) return Number(value);
  if (!/^\d{1,3}:[0-5]\d$/.test(value)) return NaN;
  const [minutes,seconds] = value.split(':').map(Number);
  return minutes*60+seconds;
}

function getPlayerApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (playerApi) return playerApi;
  playerApi = new Promise((resolve,reject) => {
    const script = document.createElement('script');
    const previousReady = window.onYouTubeIframeAPIReady;
    const timer = setTimeout(failure,8500);
    function failure() {
      clearTimeout(timer);
      script.remove();
      window.onYouTubeIframeAPIReady = previousReady;
      playerApi=null;
      reject(new Error('반주 플레이어에 연결할 수 없어요'));
    }
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timer);
      window.onYouTubeIframeAPIReady=previousReady;
      resolve(window.YT);
      previousReady?.();
    };
    script.src='https://www.youtube.com/iframe_api';
    script.onerror=failure;
    document.head.append(script);
  });
  return playerApi;
}

function drawVoice(canvas,points) {
  const {width,height}=canvas.getBoundingClientRect();
  if (!width || !height) return;
  const scale=Math.min(devicePixelRatio || 1,2);
  if (canvas.width!==Math.round(width*scale)) canvas.width=Math.round(width*scale);
  if (canvas.height!==Math.round(height*scale)) canvas.height=Math.round(height*scale);
  const ctx=canvas.getContext('2d');
  ctx.setTransform(scale,0,0,scale,0,0);
  ctx.clearRect(0,0,width,height);
  const voiced=points.filter(frame => frame.pitch!==null);
  const end=Math.max(12,points.at(-1)?.time ?? 12);
  const min=voiced.length ? Math.floor(Math.min(...voiced.map(frame=>frame.pitch))-2) : 48;
  const max=voiced.length ? Math.ceil(Math.max(...voiced.map(frame=>frame.pitch))+2) : 72;
  const x=time => 34+(time-end+12)/12*(width-46);
  const y=pitch => height-13-(pitch-min)/(max-min)*(height-26);
  const style=getComputedStyle(document.documentElement), token=name=>style.getPropertyValue(name).trim();
  // 가로 기준선 다섯 줄만 둔다(10차 시안). 세로 선은 두지 않는다
  ctx.strokeStyle=token('--border');
  ctx.fillStyle=token('--text-muted');
  ctx.font='11px '+token('--font');
  for (let line=0;line<=4;line++) {
    const pitch=Math.round(min+(max-min)*line/4);
    ctx.beginPath();ctx.moveTo(34,y(pitch));ctx.lineTo(width-12,y(pitch));ctx.stroke();
    ctx.fillText(noteLabel(pitch),4,y(pitch)+4);
  }
  ctx.beginPath();
  ctx.strokeStyle=token('--text');
  ctx.lineWidth=2;
  ctx.lineJoin='round';
  ctx.lineCap='round';
  let previous=null;
  for (const point of points) {
    if (point.time<end-12) continue;
    if (point.pitch===null) { previous=null; continue; }
    if (previous===null) ctx.moveTo(x(point.time),y(point.pitch));
    else ctx.lineTo(x(point.time),y(point.pitch));
    previous=point.pitch;
  }
  ctx.stroke();
}

export function initMrCoach() {
  const container=select('#mr-coach');
  const load=select('#mr-load');
  const mount=select('#mr-player');
  const options=select('#mr-options');
  const external=select('#mr-external');
  const playerStatus=select('#mr-player-status');
  const loopForm=select('#mr-loop-form');
  const from=select('#mr-from');
  const to=select('#mr-to');
  const stopRepeat=select('#mr-stop-repeat');
  const canvas=select('#mr-pitch');
  const mic=select('#mr-mic');
  const micStatus=select('#mr-mic-status');
  const links=new Map();
  let song;
  let video;
  let player;
  let playerId=0;
  let readyTimer;
  let loopTimer;
  let loop=null;
  let capture;
  let points=[];
  let stableNote=null;
  let low=Infinity;
  let high=-Infinity;
  let hold=0;
  const draw=() => drawVoice(canvas,points);
  new ResizeObserver(draw).observe(canvas);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change',draw);

  function stopLoop(announce=false) {
    clearInterval(loopTimer);
    loop=null;
    stopRepeat.hidden=true;
    if (announce) playerStatus.textContent='구간 반복을 해제했어요';
  }
  function releasePlayer() {
    playerId++;
    clearTimeout(readyTimer);
    stopLoop();
    player?.destroy();
    player=null;
    mount.replaceChildren();
    loopForm.hidden=true;
    load.disabled=false;
    load.hidden=!video;
  }
  function showLink() {
    external.href=video ? watchUrl(video) : 'https://www.youtube.com/results?'+new URLSearchParams({
      search_query:[song.artist,song.title,'MR 반주'].filter(Boolean).join(' '),
    });
    external.textContent=video ? 'YouTube에서 열기' : 'YouTube에서 반주 찾기';
    select('#mr-source').textContent=(video===song.video && song.videoSource) || 'YouTube';
    select('#mr-url').value=video ? watchUrl(video) : '';
    load.hidden=!video;
  }
  function showError(message) {
    releasePlayer();
    options.open=true;
    playerStatus.textContent=message;
  }
  async function launchPlayer() {
    if (!video || load.disabled) return;
    if (!['http:','https:'].includes(location.protocol)) {
      options.open=true;
      playerStatus.textContent='미리보기 파일에서는 YouTube에서 열기를 눌러 반주를 재생해 주세요';
      return;
    }
    const id=++playerId;
    load.disabled=true;
    playerStatus.textContent='YouTube 반주를 불러오는 중';
    try {
      const api=await getPlayerApi();
      if (id!==playerId) return;
      const url=new URL('https://www.youtube.com/embed/'+video);
      url.search=new URLSearchParams({enablejsapi:'1',origin:location.origin,playsinline:'1'});
      const iframe=document.createElement('iframe');
      iframe.src=url.href;
      iframe.title=song.title+' YouTube 반주';
      iframe.allow='autoplay; encrypted-media; picture-in-picture; fullscreen';
      iframe.referrerPolicy='strict-origin-when-cross-origin';
      iframe.allowFullscreen=true;
      mount.append(iframe);
      readyTimer=setTimeout(() => {
        if (id===playerId) showError('반주가 열리지 않으면 YouTube에서 열어 주세요');
      },9000);
      player=new api.Player(iframe,{
        events:{
          onReady() {
            if (id!==playerId) return;
            clearTimeout(readyTimer);
            loopForm.hidden=false;
            load.hidden=true;
            playerStatus.textContent='영상의 재생 버튼을 눌러 반주를 시작해 주세요';
          },
          onError() {
            if (id===playerId) showError('이 화면에서 영상이 재생되지 않으면 YouTube에서 열어 주세요');
          },
          onStateChange(event) {
            if (id===playerId && loop && event.data===0) {
              player.seekTo(loop.start,true);
              player.playVideo();
            }
          },
        },
      });
    } catch (error) {
      if (id===playerId) showError(error.message+' · YouTube에서 열어 주세요');
    }
  }
  load.addEventListener('click',launchPlayer);
  select('#mr-link-form').addEventListener('submit',event => {
    event.preventDefault();
    if (!song) return;
    const id=parseVideoId(select('#mr-url').value);
    if (!id) {
      playerStatus.textContent='재생할 수 있는 YouTube 영상 링크를 입력해 주세요';
      return;
    }
    video=id;
    links.set(song.id,id);
    releasePlayer();
    showLink();
    playerStatus.textContent='반주 링크를 연결했으니 반주 불러오기를 눌러 주세요';
  });

  select('#mr-set-from').addEventListener('click',() => {
    if (player && !loopForm.hidden) from.value=stamp(player.getCurrentTime());
  });
  select('#mr-set-to').addEventListener('click',() => {
    if (player && !loopForm.hidden) to.value=stamp(player.getCurrentTime());
  });
  loopForm.addEventListener('submit',event => {
    event.preventDefault();
    if (!player || loopForm.hidden) return;
    const start=parseTime(from.value);
    const end=parseTime(to.value);
    const duration=player.getDuration();
    if (!Number.isFinite(start) || !Number.isFinite(end) || end-start<1 || (duration>0 && end>duration)) {
      playerStatus.textContent='영상 안에서 시작과 끝을 1초 이상 차이 나게 입력해 주세요';
      return;
    }
    stopLoop();
    loop={start,end};
    let lastSeek=performance.now();
    player.seekTo(start,true);
    player.playVideo();
    loopTimer=setInterval(() => {
      if (player.getPlayerState()!==1) return;
      const current=player.getCurrentTime();
      if (current>=end && performance.now()-lastSeek>650) {
        lastSeek=performance.now();
        player.seekTo(start,true);
      }
    },100);
    stopRepeat.hidden=false;
    playerStatus.textContent=stamp(start)+'부터 '+stamp(end)+'까지 반복 중';
  });
  stopRepeat.addEventListener('click',() => stopLoop(true));

  function stopVoice() {
    capture?.abort();
    capture=null;
    mic.textContent='마이크 분석 시작';
  }
  function resetVoice() {
    points=[];
    stableNote=null;
    low=Infinity;
    high=-Infinity;
    hold=0;
    for (const id of ['#mr-note','#mr-range','#mr-hold']) select(id).textContent='—';
    draw();
  }
  function trackVoice(time,pitch) {
    points.push({time,pitch});
    while (points[0].time<time-12) points.shift();
    const note=pitch===null ? null : Math.round(pitch);
    select('#mr-note').textContent=note===null ? '—' : noteLabel(note);
    if (note===null) stableNote=null;
    else if (stableNote?.note!==note) stableNote={note,start:time};
    else if (time-stableNote.start>=.13) {
      low=Math.min(low,note);
      high=Math.max(high,note);
      hold=Math.max(hold,time-stableNote.start);
      select('#mr-range').textContent=noteLabel(low)+' ~ '+noteLabel(high);
      select('#mr-hold').textContent=hold.toFixed(1)+'초';
    }
    draw();
  }
  mic.addEventListener('click',async() => {
    if (capture) {
      stopVoice();
      micStatus.textContent=hold>=.8 ? '음높이 그래프와 부른 음역을 확인해 보세요'
        : hold>0 ? '같은 음을 조금 더 길게 유지하며 다시 불러 보세요' : '목소리가 잘 잡히도록 마이크를 확인해 주세요';
      return;
    }
    resetVoice();
    const controller=new AbortController();
    capture=controller;
    mic.textContent='분석 종료';
    micStatus.textContent='마이크 권한을 확인하고 있어요';
    try {
      await monitorVoice(controller.signal,trackVoice,() => {
        if (capture!==controller) return;
        stopVoice();
        micStatus.textContent='마이크 연결이 끝났어요';
      });
      if (capture===controller) micStatus.textContent='마이크 분석 중 · 반주에 맞춰 불러 보세요';
    } catch (error) {
      if (capture===controller) {
        stopVoice();
        micStatus.textContent=error.message;
      }
    }
  });
  window.addEventListener('pagehide',() => { stopVoice(); stopLoop(); });

  return {
    suspend() {
      if (player || load.disabled) {
        releasePlayer();
        playerStatus.textContent = '';
      }
      if (capture) {
        stopVoice();
        micStatus.textContent = '마이크 분석을 종료했어요';
      }
    },
    show(track) {
      if (song?.id===track.id && !container.hidden) return;
      song=track;
      video=links.get(track.id) ?? track.video;
      releasePlayer();
      stopVoice();
      container.hidden=false;
      select('#mr-title').textContent=track.title;
      select('#mr-artist').textContent=track.artist || '직접 입력한 곡';
      const supplied=select('#mr-supplied');
      supplied.hidden=!track.suppliedVideo;
      if (track.suppliedVideo) supplied.href=watchUrl(track.suppliedVideo);
      else supplied.removeAttribute('href');
      const examples=track.coachingExamples ?? [];
      select('#mr-coaching-example').hidden=examples.length===0;
      select('#mr-example-steps').replaceChildren(...examples.map(({title,tip}) => {
        const item=document.createElement('li');
        const heading=document.createElement('strong');
        const text=document.createElement('p');
        heading.textContent=title;
        text.textContent=tip;
        item.append(heading,text);
        return item;
      }));
      showLink();
      options.open=!video;
      from.value='';
      to.value='';
      resetVoice();
      playerStatus.textContent=video ? '' : 'YouTube에서 반주를 찾거나 영상 링크를 붙여 넣으세요';
      micStatus.textContent='';
    },
    hide() {
      if (container.hidden) return;
      releasePlayer();
      stopVoice();
      container.hidden=true;
    },
  };
}
