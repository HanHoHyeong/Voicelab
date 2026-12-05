const minute = 60;
const flowLifetime = 10 * minute;
const sessionLifetime = 8 * 60 * minute;
const encode = new TextEncoder();
const decode = new TextDecoder();
const providers = {
  kakao: {
    name: '카카오',
    authorize: 'https://kauth.kakao.com/oauth/authorize',
    token: 'https://kauth.kakao.com/oauth/token',
    user: 'https://kapi.kakao.com/v2/user/me',
    pkce: true,
    profile: data => [Number.isSafeInteger(data.id) ? String(data.id) : data.id, data.kakao_account?.profile?.nickname],
  },
  naver: {
    name: '네이버',
    authorize: 'https://nid.naver.com/oauth2.0/authorize',
    token: 'https://nid.naver.com/oauth2.0/token',
    user: 'https://openapi.naver.com/v1/nid/me',
    sendState: true,
    profile: data => [data.response?.id, data.response?.nickname],
  },
  google: {
    name: 'Google',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    user: 'https://openidconnect.googleapis.com/v1/userinfo',
    scope: 'openid profile',
    pkce: true,
    profile: data => [data.sub, data.name],
  },
};

const base64 = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const fromBase64 = value => Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')), character => character.charCodeAt(0));
const jsonPart = value => JSON.parse(decode.decode(fromBase64(value)));
const random = () => base64(crypto.getRandomValues(new Uint8Array(32)));
const sha256 = async text => base64(new Uint8Array(await crypto.subtle.digest('SHA-256',encode.encode(text))));
const now = () => Math.floor(Date.now()/1000);
const authHeaders = {
  'Cache-Control':'no-store',
  'Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff',
};

function sessionResponse(profile, available) {
  return Response.json({profile,providers:available},{headers:authHeaders});
}

function cookiesFrom(request) {
  return new Map((request.headers.get('cookie') ?? '').split(';').map(entry => {
    const index=entry.indexOf('=');
    return [entry.slice(0,index).trim(),entry.slice(index+1).trim()];
  }));
}

function cookie(name,value,maxAge,secure) {
  return name+'='+value+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+maxAge+(secure ? '; Secure' : '');
}

function redirect(location,cookies=[]) {
  const headers=new Headers({...authHeaders,Location:location});
  for(const value of cookies) headers.append('Set-Cookie',value);
  return new Response(null,{status:303,headers});
}

function loginRedirect(result,popup,cookies) {
  const query = new URLSearchParams({login:result});
  if (popup) query.set('account','popup');
  return redirect('/?'+query,cookies);
}

function sameOrigin(url, origin) {
  return url.origin===origin && (url.protocol==='https:' ||
    (url.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname)));
}

function getConfig(env, url) {
  const origin=env.AUTH_ORIGIN;
  const secret=env.AUTH_SESSION_SECRET;
  if(!sameOrigin(url,origin)||typeof secret!=='string'||secret.length<32) return {};
  return Object.fromEntries(Object.entries(providers).flatMap(([name,settings]) => {
    const prefix=name.toUpperCase();
    const id=env[prefix+'_CLIENT_ID']?.trim();
    const secret=env[prefix+'_CLIENT_SECRET']?.trim();
    if(!id||!secret) return [];
    return [[name,{...settings,id,secret,callback:origin+'/auth/'+name+'/callback'}]];
  }));
}

async function sessionSigner(secret) {
  if (typeof secret!=='string' || secret.length<32) return null;
  const key=await crypto.subtle.importKey('raw',encode.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
  return {
    async sign(purpose, value) {
      const part=base64(encode.encode(JSON.stringify(value)));
      const signature=await crypto.subtle.sign('HMAC',key,encode.encode(purpose+'.'+part));
      return part+'.'+base64(new Uint8Array(signature));
    },
    async verify(purpose, value) {
      if(typeof value!=='string'||value.length>3800||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value)) return null;
      try {
        const [part,signature]=value.split('.');
        const valid=await crypto.subtle.verify('HMAC',key,fromBase64(signature),encode.encode(purpose+'.'+part));
        const payload=valid ? jsonPart(part) : null;
        return Number.isSafeInteger(payload?.expires) && payload.expires>now() ? payload : null;
      } catch {
        return null;
      }
    },
  };
}

async function readProvider(fetcher,url,options) {
  const result=await fetcher(url,{...options,redirect:'error',signal:AbortSignal.timeout(8000)});
  if(!result.ok) throw new Error('Provider rejected login');
  return result.json();
}

async function exchange(fetcher,provider,flow,code) {
  const body=new URLSearchParams({
    grant_type:'authorization_code',code,client_id:provider.id,client_secret:provider.secret,
    redirect_uri:provider.callback,
  });
  if(provider.pkce) body.set('code_verifier',flow.verifier);
  if(provider.sendState) body.set('state',flow.state);
  const tokens=await readProvider(fetcher,provider.token,{method:'POST',body});
  if(typeof tokens.access_token!=='string'||!tokens.access_token) throw new Error('Missing provider access token');
  const profile=await readProvider(fetcher,provider.user,{headers:{Authorization:'Bearer '+tokens.access_token}});
  return provider.profile(profile);
}

function ownAccountConfigured(env) {
  return env.DB && typeof env.AUTH_ACCOUNT_SECRET==='string' && env.AUTH_ACCOUNT_SECRET.length>=32 &&
    /^AC[0-9a-f]{32}$/i.test(env.TWILIO_ACCOUNT_SID ?? '') &&
    /^VA[0-9a-f]{32}$/i.test(env.TWILIO_VERIFY_SERVICE_SID ?? '') && Boolean(env.TWILIO_AUTH_TOKEN);
}

async function digestPrivate(secret,value) {
  const key=await crypto.subtle.importKey('raw',encode.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return base64(new Uint8Array(await crypto.subtle.sign('HMAC',key,encode.encode(value))));
}

function contactDetails(input) {
  if(typeof input!=='string'||input.length>254) return null;
  const clean=input.trim().normalize('NFKC');
  if(/^[^\s@]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(clean)) {
    return {to:clean.toLowerCase(),channel:'email'};
  }
  const phone=clean.replace(/[\s()-]/g,'').replace(/^010([0-9]{8})$/,'+8210$1');
  return /^\+[1-9][0-9]{7,14}$/.test(phone) ? {to:phone,channel:'sms'} : null;
}

async function readAccountForm(request) {
  if(!request.body||!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) return null;
  const reader=request.body.getReader();
  let bytes=0;
  let raw='';
  const decoder=new TextDecoder();
  try {
    while (true) {
      const {value,done}=await reader.read();
      if(done) break;
      bytes+=value.length;
      if(bytes>2048) {
        await reader.cancel();
        return null;
      }
      raw+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(raw+decoder.decode());
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

async function allowVerification(db,contact,client) {
  const time=now();
  const window=time-time%900;
  const counts=[['contact-'+contact,3]];
  if(client) counts.push(['client-'+client,15]);
  counts.push(['all',120]);
  await db.prepare('DELETE FROM auth_send_limits WHERE expires <= ?').bind(time).run();
  for (const [key,limit] of counts) {
    const result=await db.prepare(
      'INSERT INTO auth_send_limits (key, expires, attempts) VALUES (?, ?, 1) '+
      'ON CONFLICT(key) DO UPDATE SET attempts = attempts + 1 WHERE attempts < ? RETURNING attempts'
    ).bind(window+'-'+key,window+900,limit).first();
    if(!result) return false;
  }
  return true;
}

async function verifyDelivery(fetcher,env,operation,values) {
  const url='https://verify.twilio.com/v2/Services/'+env.TWILIO_VERIFY_SERVICE_SID+'/'+operation;
  const headers={Authorization:'Basic '+btoa(env.TWILIO_ACCOUNT_SID+':'+env.TWILIO_AUTH_TOKEN)};
  const response=await fetcher(url,{
    method:'POST',headers,body:new URLSearchParams(values),redirect:'error',signal:AbortSignal.timeout(8000),
  });
  if(response.status===404||response.status===429) return {status:response.status};
  if(!response.ok) throw new Error('Unable to verify contact');
  return response.json();
}

function accountReply(result,status=200,cookies=[]) {
  const headers=new Headers(authHeaders);
  for(const value of cookies) headers.append('Set-Cookie',value);
  return Response.json({result},{status,headers});
}

async function handleOwnAccount(request,env,fetcher,sign,names,secure,client) {
  if(request.method!=='POST'||request.headers.get('origin')!==new URL(request.url).origin) {
    return accountReply('forbidden',403);
  }
  if(!sign||!ownAccountConfigured(env)) return accountReply('unavailable',503);
  const form=await readAccountForm(request);
  if(!form) return accountReply('invalid',400);
  const db=env.DB;
  const start=new URL(request.url).pathname==='/auth/account/start';
  const flowName=names.prefix+'flow-account';
  const clearFlow=cookie(flowName,'',0,secure);
  try {
    if(start) {
      const contact=contactDetails(form.contact);
      const mode=form.mode;
      const displayName=typeof form.name==='string' ? form.name.trim().normalize('NFKC') : '';
      if(!contact||!['register','login'].includes(mode)||(mode==='register' && (displayName.length<2||displayName.length>20))) {
        return accountReply('invalid',400);
      }
      const id=await digestPrivate(env.AUTH_ACCOUNT_SECRET,'contact:'+contact.to);
      const peer=client ? await digestPrivate(env.AUTH_ACCOUNT_SECRET,'peer:'+client) : null;
      if(!await allowVerification(db,id,peer)) return accountReply('rateLimited',429);
      const verification=await verifyDelivery(fetcher,env,'Verifications',{To:contact.to,Channel:contact.channel,Locale:'ko'});
      if(verification.status===429) return accountReply('rateLimited',429);
      if(verification.status!=='pending'||!/^VE[0-9a-f]{32}$/i.test(verification.sid ?? '')) return accountReply('deliveryFailed',503);
      const flow={id,sid:verification.sid,mode,name:mode==='register' ? displayName : '',expires:now()+flowLifetime};
      const value=await sign.sign('account',flow);
      return accountReply('sent',200,[cookie(flowName,value,flowLifetime,secure)]);
    }

    const flow=await sign.verify('account',cookiesFrom(request).get(flowName));
    if(!flow) return accountReply('expired',400,[clearFlow]);
    if(typeof form.code!=='string'||!/^[0-9]{4,10}$/.test(form.code.trim())) return accountReply('invalidCode',400);
    const checked=await verifyDelivery(fetcher,env,'VerificationCheck',{VerificationSid:flow.sid,Code:form.code.trim()});
    if(checked.status===429) return accountReply('rateLimited',429);
    if(checked.status===404) return accountReply('expired',400,[clearFlow]);
    if(checked.status!=='approved'||checked.sid!==flow.sid) return accountReply('invalidCode',400);

    let row;
    if(flow.mode==='register') {
      row=await db.prepare('INSERT INTO auth_accounts (contact_key, id, name) VALUES (?, ?, ?) '+
        'ON CONFLICT(contact_key) DO NOTHING RETURNING id, name').bind(flow.id,crypto.randomUUID(),flow.name).first();
      if(!row) return accountReply('exists',409,[clearFlow]);
    } else {
      row=await db.prepare('SELECT id, name FROM auth_accounts WHERE contact_key=?').bind(flow.id).first();
      if(!row) return accountReply('notFound',404,[clearFlow]);
    }
    const profile={id:'account-'+row.id,provider:'account',name:row.name};
    const session=await sign.sign('session',{profile,expires:now()+sessionLifetime});
    return accountReply('success',200,[clearFlow,cookie(names.sessionName,session,sessionLifetime,secure)]);
  } catch {
    return accountReply('deliveryFailed',503);
  }
}

export function createAuthHandler(env,fetcher=fetch) {
  const signer=sessionSigner(env.AUTH_SESSION_SECRET);
  return async (request,client) => {
    const url=new URL(request.url);
    const configured=getConfig(env,url);
    const available=Object.keys(configured);
    const secure=url.protocol==='https:';
    const prefix=secure ? '__Host-voicelab-' : 'voicelab-';
    const sessionName=prefix+'session';
    const requestCookies=cookiesFrom(request);
    const sign=sameOrigin(url,env.AUTH_ORIGIN) ? await signer : null;
    if(sign&&ownAccountConfigured(env)) available.push('account');
    if(url.pathname==='/auth/session' && request.method==='GET') {
      const active=await sign?.verify('session',requestCookies.get(sessionName));
      return sessionResponse(available.includes(active?.profile?.provider) ? active.profile : null,available);
    }
    if(url.pathname==='/auth/logout' && request.method==='POST') {
      if(request.headers.get('origin')!==url.origin) return new Response(null,{status:403,headers:authHeaders});
      const headers=new Headers(authHeaders);
      headers.append('Set-Cookie',cookie(sessionName,'',0,secure));
      for(const name of available) headers.append('Set-Cookie',cookie(prefix+'flow-'+name,'',0,secure));
      return new Response(null,{status:204,headers});
    }
    if(['/auth/account/start','/auth/account/finish'].includes(url.pathname)) {
      return handleOwnAccount(request,env,fetcher,sign,{prefix,sessionName},secure,client);
    }
    const [,name,operation]=url.pathname.match(/^\/auth\/(kakao|naver|google)\/(start|callback)$/) ?? [];
    if(!name || request.method!=='GET') return new Response(null,{status:404,headers:authHeaders});
    const provider=configured[name];
    const popup=operation==='start' ? url.searchParams.get('mode')==='popup' : url.searchParams.get('state')?.startsWith('popup.');
    if(!provider||!sign) return loginRedirect('unavailable',popup);

    const flowName=prefix+'flow-'+name;
    if(operation==='start') {
      const flow={provider:name,state:(popup ? 'popup.' : '')+random(),expires:now()+flowLifetime};
      const authorization=new URL(provider.authorize);
      authorization.search=new URLSearchParams({response_type:'code',client_id:provider.id,redirect_uri:provider.callback,state:flow.state});
      if(provider.pkce) {
        flow.verifier=random();
        authorization.searchParams.set('code_challenge',await sha256(flow.verifier));
        authorization.searchParams.set('code_challenge_method','S256');
      }
      if(provider.scope) authorization.searchParams.set('scope',provider.scope);
      return redirect(authorization.href,[cookie(flowName,await sign.sign('flow',flow),flowLifetime,secure)]);
    }

    const clearFlow=cookie(flowName,'',0,secure);
    const flow=await sign.verify('flow',requestCookies.get(flowName));
    if(flow?.provider!==name||url.searchParams.get('state')!==flow.state) return loginRedirect('expired',popup,[clearFlow]);
    if(url.searchParams.has('error')) return loginRedirect('cancelled',popup,[clearFlow]);
    const code=url.searchParams.get('code');
    if(!code||code.length>4000) return loginRedirect('failed',popup,[clearFlow]);

    try {
      const [subject,suggested]=await exchange(fetcher,provider,flow,code);
      if(typeof subject!=='string'||!subject||subject.length>512) throw new Error('Missing provider account');
      const id=await sha256(JSON.stringify([name,provider.id,subject]));
      const nameForDisplay=typeof suggested==='string' ? suggested.trim().slice(0,40) : '';
      const profile={id:'oauth-'+name+'-'+id,provider:name,name:nameForDisplay||provider.name+' 사용자'};
      const session=await sign.sign('session',{profile,expires:now()+sessionLifetime});
      return loginRedirect('success',popup,[clearFlow,cookie(sessionName,session,sessionLifetime,secure)]);
    } catch {
      return loginRedirect('failed',popup,[clearFlow]);
    }
  };
}
