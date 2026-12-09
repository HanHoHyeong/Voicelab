// 소개 홈(11차 시안): 첫 화면 그림과 장면 바꾸기, 연습 방법 구역의 붙는 화면, 들어올 때 한 번 나타나기, 왼쪽 구간 이동.
// 화면에 붙잡아 두는 곳은 첫 화면과 연습 방법 두 곳뿐이다. 움직임 줄이기 설정이면 붙잡지 않고 세 단계를 끝 모습으로 쌓는다.
// 설치한 웹앱은 홈을 보이지 않으니(screens.js) 아무것도 하지 않는다.
import './hero-rings.js?v=20261209-2';
import { installed } from './screens.js?v=20261209-2';

const home = document.getElementById('home');
if (home && !installed && window.VoicelabHero2) start();

function start() {
  const hero = home.querySelector('.home-hero');
  const heroStage = hero.querySelector('.home-stage');
  const copy = hero.querySelector('.home-copy');
  const method = home.querySelector('.home-method');
  const methodStage = method.querySelector('.home-method-stage');
  const header = document.querySelector('.header');
  const rail = [...home.querySelectorAll('.home-rail button')];
  const sections = ['home-growth','home-community','home-booth','home-last'].map(id => document.getElementById(id));
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const darkScheme = matchMedia('(prefers-color-scheme: dark)');
  const clamp = value => value < 0 ? 0 : value > 1 ? 1 : value;
  const smooth = value => { value = clamp(value); return value * value * (3 - 2 * value); };
  const pageTop = element => element.getBoundingClientRect().top + scrollY;
  const headerHeight = () => header ? header.offsetHeight : 0;
  const shown = () => !home.hidden;

  // ---------- 연습 방법의 앱 화면 한 조각: 팀이 만든 연습곡 '첫빛'의 음과 음절(audio.js) ----------
  const notes = [0,2,4,4,5,4,2,0,0,4,2,0];
  const syllables = [...'작은빛이나를깨워다시한번'];
  const firstOff = [.05,-.1,.1,0,-.9,-1.1,-.8,-.7,.1,0,-.1,.05];   // 처음 부른 음정이 기준 음에서 벗어난 정도(반음)
  const firstLen = [.72,.72,.72,.72,.72,.7,.72,.72,.4,.35,.45,.3]; // 처음 부를 때 음을 끈 길이
  const againOff = {4:-.1,5:.05,6:0,7:-.05};                        // 후렴을 다시 부른 음정
  const X = t => (t / 12 * 100).toFixed(3);
  const Y = step => (86 - (step + 1) / 7 * 72).toFixed(2);
  function voice(from,to,off,length,parts = 6) {
    let d = '';
    for (let i = from; i < to; i++) {
      for (let j = 0; j <= parts; j++) d += (j ? 'L' : 'M')+X(i + .12 + length(i) * j / parts)+' '+Y(notes[i] + off(i) + .07 * Math.sin(j * 6 / parts * 1.7 + i))+' ';
    }
    return d;
  }
  const layer = (name,d) => '<div class="home-lay '+name+'"><svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d="'+d+'"/></svg></div>';
  function demoInner() {
    let bars = '', first = '', again = '';
    for (let i = 0; i < 12; i++) {
      const place = 'left:'+X(i + .12)+'%;top:'+Y(notes[i])+'%;width:';
      bars += '<i class="home-bar" style="'+place+'6%"></i>';
      if (Math.abs(firstOff[i]) < .3) first += '<i class="home-hit" style="'+place+(firstLen[i] / .72 * 6).toFixed(2)+'%"></i>';
      if (againOff[i] !== undefined) again += '<i class="home-hit" style="'+place+'6%"></i>';
    }
    return '<div class="home-demo-top"><b>첫빛</b><span class="lab">창작 연습곡</span><span class="home-demo-seg"><span>전곡</span><span>도입</span><span>후렴</span><span>마무리</span></span></div>'+
      '<div class="home-plot"><div class="home-lines"><i class="home-gd" style="top:'+Y(0)+'%"></i><span class="home-gl" style="top:'+Y(0)+'%">C4</span><i class="home-gd" style="top:'+Y(4)+'%"></i><span class="home-gl" style="top:'+Y(4)+'%">E4</span></div>'+
      '<div class="home-win"><div class="home-trk"><div class="home-notes">'+bars+'<div class="home-lay home-f1">'+first+'</div><div class="home-lay home-f2">'+again+'</div>'+
      layer('home-p1',voice(0,12,i => firstOff[i],i => firstLen[i]))+layer('home-p2',voice(4,8,i => againOff[i],() => .72))+
      '<i class="home-now"></i></div><div class="home-syl">'+syllables.map(syllable => '<span>'+syllable+'</span>').join('')+'</div></div></div></div>'+
      '<div class="home-read"><div><span class="home-big">82<small>점</small></span></div>'+
      '<div><span class="home-col"><span class="home-ttl">후렴</span><span class="lab">목표 음보다 낮아요</span></span></div>'+
      '<div><span class="home-col"><span class="lab">음정 정확도</span><span class="home-ba"><s>68% →</s><span class="home-big">90<small>%</small></span></span></span></div></div>';
  }
  // 한 단계의 끝 모습(움직임 줄이기에서 세워 둘 때)
  const ends = [{s1:1,a:0,n:12,s2:0},{s1:1,a:4,n:4,s2:0},{s1:1,a:4,n:4,s2:1}];
  function setDemo(element,step,values,read) {
    element.dataset.step = step;
    for (const key of ['s1','s2','a','n']) element.style.setProperty('--'+key,values[key]);
    element.querySelectorAll('.home-read>div').forEach((item,index) => { item.style.opacity = read[index]; });
  }

  // ---------- 첫 화면: 겹 그림(hero-rings.js). 장면 셋이 3초마다 바뀌고 그 장면의 글 토막만 또렷하다 ----------
  const Picture = window.VoicelabHero2;
  const art = hero.querySelector('.home-art');
  const phrases = [...hero.querySelectorAll('.home-ph')];
  const dark = () => {
    const theme = document.documentElement.dataset.theme;
    return theme ? theme === 'dark' : darkScheme.matches;
  };
  let scene = 0;
  const mountPicture = () => Picture.mount(art,{scene,still,palettes:dark() ? Picture.darkPalettes : null});
  let picture = mountPicture();
  function showScene(next) {
    if (next !== scene) picture.setScene(next);
    scene = next;
    phrases.forEach((phrase,index) => phrase.classList.toggle('is-on',index === scene));
    // 그림 배경이 어두우면 흰 글자와 밝은 주 버튼, 밝으면 검은 글자와 어두운 주 버튼(tokens.css의 data-theme)
    copy.dataset.theme = picture.tone(scene);
  }
  showScene(0);
  // 기기 밝기가 바뀌면 둘째 장면의 배경(밝은 회색, 짙은 회색)이 달라서 그림을 다시 붙인다
  darkScheme.addEventListener('change',() => {
    picture.destroy();
    picture = mountPicture();
    showScene(scene);
  });

  // ---------- 연습 방법 ----------
  let demo = null;
  if (still) {
    // 붙잡지 않고 세 단계를 끝 모습으로 나란히 쌓는다
    const steps = [...method.querySelectorAll('.home-steps li')];
    const go = method.querySelector('.home-go').outerHTML;
    const title = method.querySelector('h2').textContent;
    methodStage.innerHTML = '<h2 id="home-method-title">'+title+'</h2><div class="home-stills">'+steps.map((step,index) =>
      '<div class="home-method-grid"><div><p class="home-still-n">'+(index + 1)+'</p><p class="home-still-t">'+step.querySelector('.home-step-t').textContent+'</p><p class="home-still-d">'+step.querySelector('.home-step-d p').textContent+'</p></div>'+
      '<div class="home-panel home-demo" aria-hidden="true">'+demoInner()+'</div></div>').join('')+'</div>'+go;
    methodStage.querySelectorAll('.home-demo').forEach((element,index) => setDemo(element,index,ends[index],[0,1,2].map(k => k === index ? 1 : 0)));
  } else {
    home.classList.add('is-motion');
    demo = method.querySelector('#home-demo');
    demo.innerHTML = demoInner();
  }

  // ---------- 왼쪽 끝 구간 이동: y는 누르면 갈 곳, from은 그 표시가 진해지기 시작하는 곳 ----------
  function marks() {
    const height = innerHeight, top = headerHeight(), max = document.documentElement.scrollHeight - height, list = [{y:0,from:0}];
    if (still) {
      methodStage.querySelectorAll('.home-stills .home-method-grid').forEach(grid => {
        const y = pageTop(grid) - top - 24;
        list.push({y,from:y - height * .4});
      });
    } else {
      const begin = pageTop(method) - top, range = method.offsetHeight - methodStage.offsetHeight;
      list.push({y:begin + .32 * range,from:begin - height * .5},{y:begin + .53 * range,from:begin + .40 * range},{y:begin + .94 * range,from:begin + .66 * range});
    }
    sections.forEach((section,index) => {
      const y = pageTop(section);
      list.push({y:index === 3 ? max : y - top,from:y - height * .5});
    });
    return list.map(mark => ({y:Math.min(mark.y,max),from:Math.min(mark.from,max - 1)}));
  }
  function markRail() {
    const list = marks();
    let current = 0;
    list.forEach((mark,index) => { if (scrollY >= mark.from - 1) current = index; });
    rail.forEach((button,index) => {
      if (index === current) button.setAttribute('aria-current','true');
      else button.removeAttribute('aria-current');
    });
  }
  rail.forEach((button,index) => button.addEventListener('click',() => {
    scrollTo({top:marks()[index].y,behavior:still ? 'auto' : 'smooth'});
  }));

  // ---------- 스크롤: 첫 화면 틀이 넓어지는 정도와 연습 방법의 단계 ----------
  function update() {
    if (!shown()) return;
    markRail();
    if (still) return;
    const y = scrollY, top = headerHeight();
    hero.style.setProperty('--e',smooth((y - (pageTop(hero) - top)) / Math.max(1,hero.offsetHeight - heroStage.offsetHeight)).toFixed(4));
    const progress = clamp((y - (pageTop(method) - top)) / Math.max(1,method.offsetHeight - methodStage.offsetHeight));
    const step = progress < .40 ? 0 : progress < .66 ? 1 : 2;
    const s1 = clamp(progress / .30), zoom = smooth((progress - .40) / .10), s2 = clamp((progress - .68) / .22);
    method.dataset.step = step;
    setDemo(demo,step,{s1:s1.toFixed(4),s2:s2.toFixed(4),a:(4 * zoom).toFixed(4),n:(12 - 8 * zoom).toFixed(4)},
      [step === 0 ? smooth((s1 - .85) / .15) : 0,step === 1 ? 1 : 0,step === 2 ? smooth((s2 - .85) / .15) : 0]);
    demo.style.setProperty('--now',step === 2 ? ((4 + 4 * s2) / 12).toFixed(4) : s1.toFixed(4));
    demo.toggleAttribute('data-sweep',(step === 0 && s1 > 0 && s1 < 1) || (step === 2 && s2 > 0 && s2 < 1));
  }
  let queued = false;
  const queue = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; update(); });
  };
  addEventListener('scroll',queue,{passive:true});
  addEventListener('resize',queue);
  // 다른 화면에서 홈으로 돌아오면 화면 맨 위로 간 뒤에 다시 잰다
  document.addEventListener('screen:change',event => { if (event.detail.name === 'home') requestAnimationFrame(update); });

  // 스크롤하지 않아도 장면이 3초마다 바뀐다. 홈이 보이고 첫 화면이 화면 안에 있을 때만
  if (!still) setInterval(() => {
    if (shown() && !document.hidden && scrollY < innerHeight) showScene((scene + 1) % 3);
  },Picture.sceneSeconds * 1000);

  // ---------- 들어올 때 한 번 나타나기: 나타날 것 하나하나가 화면 아래에서 12% 들어왔을 때 ----------
  const appear = [...home.querySelectorAll('.home-rv,.home-trend')];
  if (!still && 'IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-in');
      observer.unobserve(entry.target);
    }),{rootMargin:'0px 0px -12% 0px',threshold:0});
    appear.forEach(element => observer.observe(element));
  } else appear.forEach(element => element.classList.add('is-in'));

  update();
}
