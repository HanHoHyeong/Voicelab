const originals = [
  {id:'first-light', title:'첫빛', tempo:80, melody:[60,62,64,64,65,64,62,60,60,64,62,60], words:['작','은','빛','이','나','를','깨','워','다','시','한','번']},
  {id:'soft-wave', title:'조용한 파도', tempo:88, melody:[57,60,62,60,62,65,64,62,60,62,60,57], words:['물','결','따','라','조','용','하','게','걸','어','가','요']}
];
export const songs = originals.map(song => ({
  ...song,
  beat: 60 / song.tempo,
  phrases: [
    {id:0, title:'도입', first:0, last:4},
    {id:1, title:'후렴', first:4, last:8},
    {id:2, title:'마무리', first:8, last:12},
  ].map(phrase => ({...phrase, lyric:song.words.slice(phrase.first,phrase.last).join('')}))
}));
export const frequency = midi => 440 * 2 ** ((midi - 69) / 12);
const noteNames = ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
export const noteLabel = midi => noteNames[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
export const stamp = seconds => Math.floor(seconds / 60).toString().padStart(2,'0') + ':' + (Math.floor(seconds) % 60).toString().padStart(2,'0');

let audioContext;
let playbackUntil = 0;
async function context() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) throw new Error('이 브라우저에서 소리를 재생할 수 없어요');
  audioContext ??= new AudioContext();
  if (audioContext.state === 'suspended') await audioContext.resume();
  return audioContext;
}
function tone(ctx, hz, start, duration, volume, type = 'sine') {
  const oscillator = ctx.createOscillator();
  oscillator.type = type;
  oscillator.frequency.value = hz;
  const envelope = ctx.createGain();
  envelope.gain.setValueAtTime(.0001, start);
  envelope.gain.exponentialRampToValueAtTime(volume, start + .022);
  envelope.gain.exponentialRampToValueAtTime(.0001, start + duration);
  oscillator.connect(envelope).connect(ctx.destination);
  oscillator.start(start);
  oscillator.stop(start + duration + .025);
}
function sequence(ctx, song, shift, first, last, start, lead) {
  for (let index = first; index < last; index++) {
    const at = start + (index - first) * song.beat;
    if (lead) {
      tone(ctx,frequency(song.melody[index] + shift),at,song.beat * .83,.097,'triangle');
    } else {
      const root = song.melody[Math.floor(index / 4) * 4] + shift - 12;
      tone(ctx,frequency(root),at,song.beat * .71,.032,'sine');
      tone(ctx,index % 4 === 0 ? 870 : 630,at,.075,.042);
    }
  }
}
export async function listen(song, shift, first = 0, last = song.melody.length, single = false, {rate = 1, repeats = 1, onFrame} = {}) {
  const ctx = await context();
  if (ctx.currentTime < playbackUntil) return;
  const start = ctx.currentTime + .08;
  const length = (last-first)*song.beat/rate;
  const gap = .3;
  if (single) {
    tone(ctx,frequency(song.melody[first] + shift),start,1,.13,'triangle');
    playbackUntil = start + 1.025;
  } else {
    const slowed = {...song,beat:song.beat / rate};
    for (let i=0;i<repeats;i++) {
      sequence(ctx,slowed,shift,first,last,start+i*(length+gap),true);
    }
    playbackUntil = start + repeats*length + (repeats-1)*gap;
  }
  if (!onFrame || single) {
    await new Promise(resolve => setTimeout(resolve,(playbackUntil - ctx.currentTime) * 1000));
    return;
  }
  await new Promise(resolve => {
    const frame = () => {
      const elapsed = Math.max(0,ctx.currentTime-start);
      const iteration = Math.min(repeats-1,Math.floor(elapsed/(length+gap)));
      const offset = Math.min(length,elapsed-iteration*(length+gap));
      onFrame({time:first*song.beat+offset*rate,iteration:iteration+1});
      if (ctx.currentTime>=playbackUntil) {
        clearInterval(timer);
        resolve();
      }
    };
    const timer = setInterval(frame,50);
    frame();
  });
}

// Estimate a single voice's fundamental using a YIN-style difference function.
export function estimatePitch(buffer, sampleRate) {
  let energy = 0;
  for (const sample of buffer) energy += sample * sample;
  if (Math.sqrt(energy / buffer.length) < .011) return null;
  const step = 4;
  const rate = sampleRate / step;
  const min = Math.ceil(rate / 900);
  const max = Math.floor(rate / 75);
  const width = Math.floor(buffer.length / step) - max;
  if (width < 120) return null;
  const diff = new Float64Array(max + 1);
  let cumulative = 0;
  for (let tau = 1; tau <= max; tau++) {
    let sum = 0;
    for (let i = 0; i < width; i++) {
      const deviation = buffer[i * step] - buffer[(i + tau) * step];
      sum += deviation * deviation;
    }
    cumulative += sum;
    diff[tau] = cumulative ? sum * tau / cumulative : 1;
  }
  for (let tau = min; tau < max; tau++) {
    if (diff[tau] > .16) continue;
    while (tau + 1 < max && diff[tau + 1] < diff[tau]) tau++;
    const contour = diff[tau-1] - 2 * diff[tau] + diff[tau+1];
    const offset = contour ? (diff[tau-1] - diff[tau+1]) / (2 * contour) : 0;
    const hz = rate / (tau + offset);
    return 69 + 12 * Math.log2(hz / 440);
  }
  return null;
}

function friendlyMic(error) {
  if (error.name === 'NotAllowedError' || error.name === 'SecurityError')
    return '마이크 권한을 허용하거나 권한 없이 이용할 수 있는 샘플 체험을 골라 주세요';
  if (error.name === 'NotFoundError' || error.name === 'NotReadableError')
    return '마이크 연결이나 다른 앱의 사용 여부를 확인해 주세요';
  return error.message || '마이크를 시작하지 못했어요';
}

export async function monitorVoice(signal,onFrame,onEnd) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('마이크는 HTTPS 또는 localhost에서 사용할 수 있어요');
  }
  let stream;
  let source;
  let timer;
  function stop() {
    clearInterval(timer);
    source?.disconnect();
    stream?.getTracks().forEach(track => track.stop());
    signal.removeEventListener('abort',stop);
  }
  try {
    const ctx = await context();
    if (signal.aborted) return;
    stream = await navigator.mediaDevices.getUserMedia({audio:{
      echoCancellation:true,noiseSuppression:true,autoGainControl:false,
    }});
    if (signal.aborted) return stop();
    source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 4096;
    source.connect(analyser);
    const buffer = new Float32Array(analyser.fftSize);
    const start = performance.now();
    signal.addEventListener('abort',stop,{once:true});
    stream.getAudioTracks().forEach(track => track.addEventListener('ended',() => {
      stop();
      onEnd();
    },{once:true}));
    timer = setInterval(() => {
      analyser.getFloatTimeDomainData(buffer);
      onFrame((performance.now()-start)/1000,estimatePitch(buffer,ctx.sampleRate));
    },65);
  } catch (error) {
    stop();
    throw new Error(friendlyMic(error));
  }
}

export async function capture(song, shift, first, last, onTick, { humming = false, onFrame } = {}) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('마이크는 HTTPS 또는 localhost에서 사용할 수 있어요');
  const ctx = await context();
  let stream;
  let input;
  let clock;
  try {
    stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:false}});
    if (ctx.state === 'suspended') await ctx.resume();
    input = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 4096;
    input.connect(analyser);
    const buffer = new Float32Array(analyser.fftSize);
    const start = Math.max(ctx.currentTime + 1.95, playbackUntil + 1.85);
    const length = humming ? 1.5 : (last - first) * song.beat;
    if (!humming) sequence(ctx,song,shift,first,last,start,false);
    tone(ctx,650,start - 1.8,.11,.08);
    tone(ctx,650,start - .9,.11,.08);
    if (humming) tone(ctx,970,start,.07,.06);
    const result = [];
    let stage = '';
    await new Promise(resolve => {
      clock = setInterval(() => {
        const t = ctx.currentTime - start;
        if (t >= length + .04 || document.visibilityState === 'hidden') return resolve();
        const currentNote = t < 0 || humming ? undefined : Math.min(last-1,first+Math.floor(t/song.beat));
        const nextStage = t < 0 ? String(Math.ceil(-t)) : humming ? '허밍' : String(currentNote);
        if (nextStage !== stage) {
          stage = nextStage;
          onTick(currentNote === undefined ? stage : '부르는 중',currentNote);
        }
        if (t < .09 || t > length) return;
        analyser.getFloatTimeDomainData(buffer);
        const pitch = estimatePitch(buffer,ctx.sampleRate);
        if (pitch !== null) result.push({t:first * song.beat + t,pitch});
        if (!humming && onFrame) onFrame({time:first*song.beat+t,points:result});
      },49);
    });
    if (result.length < 3) throw new Error('목소리가 충분히 들리지 않아 분석할 수 없으니 마이크를 확인하고 다시 불러 보세요');
    return result;
  } catch (error) {
    throw new Error(friendlyMic(error));
  } finally {
    clearInterval(clock);
    input?.disconnect();
    stream?.getTracks().forEach(track => track.stop());
  }
}

export function demoPoints(song, shift, first = 0, last = song.melody.length, after = false) {
  const points = [];
  for (let i=first;i<last;i++) {
    const offset = i === 4 ? (after ? -.15 : -.59) : i < 4 ? (after ? -.06 : -.19) : (after ? -.08 : -.22);
    const end = i === 11 ? (after ? .9 : .52) : .89;
    for (let f=.12;f<=end;f+=.10) {
      points.push({t:(i+f)*song.beat,pitch:song.melody[i]+shift+offset+Math.sin(f*15+i)*.05});
    }
  }
  return points;
}
export function summarize(points, song, shift, first = 0, last = song.melody.length) {
  const notes = song.melody.slice(first,last).map((target,offset) => {
    const index = first + offset;
    const at = index * song.beat;
    const samples = points.filter(point => point.t >= at && point.t < at + song.beat);
    const steady = samples.filter(point => point.t >= at + song.beat * .13 && point.t <= at + song.beat * .9);
    const cents = steady.map(point => (point.pitch - target - shift)*100);
    const mean = values => values.length ? values.reduce((a,b)=>a+b,0)/values.length : null;
    const lastSample = samples.at(-1);
    const maintained = lastSample ? Math.min(song.beat,lastSample.t-samples[0].t+.055) : 0;
    return {index, signed:mean(cents), error:mean(cents.map(Math.abs)), maintained,
      onset:samples.length ? samples[0].t-at : null};
  });
  const voiced = notes.filter(note => note.error !== null);
  const error = voiced.length ? Math.round(voiced.reduce((sum,n)=>sum+n.error,0)/voiced.length) : null;
  const duration = Math.round(100*notes.reduce((sum,n)=>sum+Math.min(n.maintained / (.9 * song.beat),1),0)/notes.length);
  const timing = Math.round(100*notes.reduce((sum,n)=>sum+(n.onset === null ? 0 : Math.max(0,1-Math.max(0,n.onset/song.beat-.14))),0)/notes.length);
  const coverage = voiced.length / notes.length;
  const score = Math.max(0,Math.min(100,Math.round((Math.max(0,100-(error ?? 100))*.62+duration*.20+timing*.18)*(.55+.45*coverage))));
  let issue = notes.find(n=>n.signed !== null && n.signed < -37);
  if (issue) return {score,error,duration,timing,kind:'low',focus:issue.index};
  issue = notes.find(n=>n.maintained < song.beat * .64);
  if (issue) return {score,error,duration,timing,kind:'short',focus:issue.index};
  issue = notes.find(n=>n.signed !== null && n.signed > 37);
  if (issue) return {score,error,duration,timing,kind:'high',focus:issue.index};
  return {score,error,duration,timing,kind:'steady',focus:first};
}
