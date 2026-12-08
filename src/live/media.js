/* 실전 면접: 카메라·마이크, 녹화, 받아쓰기(STT) */
import { API, sessionToken } from '../ai/api.js';
import { $ } from '../lib/dom.js';
import { LIVE } from './state.js';
import { setAudioMode } from './voice.js';
import { AV, camLive, camStream, micLive, micOn, micStream, requestAV } from './devices.js';

/* ---------- 카메라·마이크 ----------
   연결은 devices.js가 맡아요. 실전 면접 탭에 들어올 때 한 번 받아 두고, 면접 내내 그대로 써요.
   마이크는 연결해 둔 채 꺼 두었다가(enabled=false) 학생이 답할 때만 켜요. 그래서 답할 때마다 권한을 묻지 않아요.
   '답할 때만 마이크 켜기'를 고르면 예전처럼 답이 끝날 때마다 마이크 연결을 끊어요(휴대폰에서 면접관 소리가 작을 때).
   echoCancellation(에코 제거)는 꺼요. 안드로이드가 통화 모드로 바뀌어 소리가 작아지는 것을 막아요. */
export async function openCamera(){
  const wantCam=$('#lvCam').value==='on';
  AV.keepMic=$('#lvMic').value!=='answer';
  // 처음에 거절했거나 아직 연결 전이면 여기서 한 번 더 물어봐요
  await requestAV(wantCam);
  LIVE.cam = wantCam ? camStream() : null;
  LIVE.micOk = micLive();
  const v=$('#camVideo');
  if(LIVE.cam){ v.hidden=false; $('#camOff').hidden=true; try{ await v.play(); }catch(e){} }
  else{ v.hidden=true; $('#camOff').hidden=false; $('#camOff').innerHTML= LIVE.micOk ? '🎙️<br>소리만 녹음' : '마이크 없음<br>글로 답해요'; }
  const notes=[];
  if(wantCam && !LIVE.cam) notes.push((AV.camErr?AV.camErr.short+'. ':'')+'카메라 없이 소리만 녹음해요.');
  if(!LIVE.micOk) notes.push((AV.micErr?AV.micErr.short+'. ':'')+'글로 답해요.');
  if(!AV.keepMic){ micOn(false); }
  setAudioMode('playback');
  return notes.join(' ');
}
/* 예전 이름 그대로 두어요(이제 openCamera에서 함께 확인해요) */
export async function primeMic(){ return ''; }
export async function openMic(){
  if(!micLive()){
    if(!LIVE.micOk) return false;
    await requestAV(false);                    // '답할 때만' 방식이거나 연결이 끊겼으면 다시 연결
    if(!micLive()) return false;
  }
  setAudioMode('play-and-record');
  micOn(true);
  LIVE.mic=micStream();
  if(LIVE.ctx){
    try{
      if(LIVE.ctx.state==='suspended') await LIVE.ctx.resume();
      LIVE.micSrc=LIVE.ctx.createMediaStreamSource(LIVE.mic);
      LIVE.micAn=LIVE.ctx.createAnalyser(); LIVE.micAn.fftSize=1024; LIVE.micSrc.connect(LIVE.micAn);
      LIVE.micBuf=new Float32Array(LIVE.micAn.fftSize);
      meterLoop();
    }catch(e){ LIVE.micAn=null; }
  }
  return true;
}
export function closeMic(){
  cancelAnimationFrame(LIVE.meterRaf);
  try{ LIVE.micSrc&&LIVE.micSrc.disconnect(); }catch(e){}
  LIVE.micAn=null; LIVE.micSrc=null;
  if(LIVE.mic){
    micOn(false);
    if(!AV.keepMic && AV.mic){ AV.mic.onended=null; AV.mic.stop(); AV.mic=null; }   // '답할 때만' 방식
    LIVE.mic=null; LIVE.micClosedAt=performance.now();
  }
  $('#micLevel').style.width='0';
  setAudioMode('playback');
}
export function meterLoop(){
  cancelAnimationFrame(LIVE.meterRaf);
  const step=()=>{
    if(!LIVE.micAn) return;
    LIVE.micAn.getFloatTimeDomainData(LIVE.micBuf);
    let s=0; for(let i=0;i<LIVE.micBuf.length;i++) s+=LIVE.micBuf[i]*LIVE.micBuf[i];
    const rms=Math.sqrt(s/LIVE.micBuf.length), now=performance.now();
    $('#micLevel').style.width=Math.min(100,rms*600).toFixed(0)+'%';
    if(LIVE.state==='answering'){
      const dt=LIVE.lastT?now-LIVE.lastT:0;
      const on = rms > Math.max(0.012, LIVE.noise*3);
      if(on){
        LIVE.voiced+=dt; if(!LIVE.firstAt && now-LIVE.t0>150) LIVE.firstAt=now;
        if(LIVE.silentFrom){ const gap=(now-LIVE.silentFrom)/1000; if(LIVE.firstAt && gap>=2){ LIVE.pauses++; LIVE.longPause=Math.max(LIVE.longPause,gap); } LIVE.silentFrom=0; }
      }else{
        LIVE.noise = LIVE.noise*0.98 + rms*0.02;
        if(LIVE.firstAt && !LIVE.silentFrom) LIVE.silentFrom=now;   // 말을 시작한 뒤의 조용한 구간
      }
    }else LIVE.noise = LIVE.noise*0.95 + Math.min(rms,0.05)*0.05;
    LIVE.lastT=now;
    LIVE.meterRaf=requestAnimationFrame(step);
  };
  step();
}
/* 면접이 끝나면 녹화 상태만 정리해요. 카메라·마이크 연결은 실전 면접 탭을 떠날 때 끊어요 */
export function closeMedia(){
  closeMic();
  LIVE.cam=null;
  const v=$('#camVideo'); v.hidden=!camLive(); $('#camOff').hidden=camLive();
  $('#camOff').innerHTML='내 모습<br>(시작하면 켜져요)';
}
export const pickMime=list=>window.MediaRecorder&&MediaRecorder.isTypeSupported ? (list.find(t=>MediaRecorder.isTypeSupported(t))||'') : '';
export function startRecording(){
  LIVE.vChunks=[]; LIVE.aChunks=[]; LIVE.vRec=LIVE.aRec=null;
  if(!LIVE.mic||!window.MediaRecorder) return false;
  const vt=LIVE.cam?LIVE.cam.getVideoTracks():[], at0=LIVE.mic.getAudioTracks();
  const st=new MediaStream([...vt, ...at0]);
  try{
    if(vt.length){
      const mt=pickMime(['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm','video/mp4']);
      LIVE.vRec=new MediaRecorder(st, {...(mt?{mimeType:mt}:{}), videoBitsPerSecond:900000});
      LIVE.vRec.ondataavailable=e=>{ if(e.data&&e.data.size) LIVE.vChunks.push(e.data); };
      LIVE.vRec.start(1000);
    }
    const at=pickMime(['audio/webm;codecs=opus','audio/webm','audio/mp4','audio/ogg;codecs=opus']);
    LIVE.aRec=new MediaRecorder(new MediaStream(at0), {...(at?{mimeType:at}:{}), audioBitsPerSecond:48000});
    LIVE.aRec.ondataavailable=e=>{ if(e.data&&e.data.size) LIVE.aChunks.push(e.data); };
    LIVE.aRec.start(1000);
    return true;
  }catch(e){ console.warn(e); return false; }
}
export function stopRec(rec, chunks){
  return new Promise(res=>{
    if(!rec||rec.state==='inactive') return res(chunks.length?new Blob(chunks,{type:(rec&&rec.mimeType)||chunks[0].type}):null);
    rec.onstop=()=>res(chunks.length?new Blob(chunks,{type:rec.mimeType||chunks[0].type}):null);
    try{ rec.stop(); }catch(e){ res(null); }
  });
}
export function blobToB64(blob){
  return new Promise((res,rej)=>{ const fr=new FileReader(); fr.onload=()=>res(String(fr.result).split(',')[1]||''); fr.onerror=rej; fr.readAsDataURL(blob); });
}
/* Gemini는 webm 소리를 읽지 못해서, 12kHz 한 채널 wav로 바꿔 보내요(90초 ≈ 2.2MB) */
export async function toWav(blob, rate=12000){
  const AC=window.OfflineAudioContext||window.webkitOfflineAudioContext, C=window.AudioContext||window.webkitAudioContext;
  if(!AC||!C) return blob;
  const ctx=new C(); let buf;
  try{ buf=await ctx.decodeAudioData(await blob.arrayBuffer()); }finally{ try{ ctx.close(); }catch(e){} }
  const off=new AC(1, Math.ceil(buf.duration*rate), rate);
  const src=off.createBufferSource(); src.buffer=buf; src.connect(off.destination); src.start();
  const out=(await off.startRendering()).getChannelData(0);
  const n=out.length, ab=new ArrayBuffer(44+n*2), v=new DataView(ab);
  const w=(o,t)=>{ for(let i=0;i<t.length;i++) v.setUint8(o+i,t.charCodeAt(i)); };
  w(0,'RIFF'); v.setUint32(4,36+n*2,true); w(8,'WAVE'); w(12,'fmt '); v.setUint32(16,16,true); v.setUint16(20,1,true); v.setUint16(22,1,true);
  v.setUint32(24,rate,true); v.setUint32(28,rate*2,true); v.setUint16(32,2,true); v.setUint16(34,16,true); w(36,'data'); v.setUint32(40,n*2,true);
  for(let i=0;i<n;i++){ const x=Math.max(-1,Math.min(1,out[i])); v.setInt16(44+i*2, x<0?x*0x8000:x*0x7fff, true); }
  return new Blob([ab],{type:'audio/wav'});
}
export async function transcribe(blob, qText){
  if(API.srv&&API.srv.stt&&API.srv.stt.wav&&!/wav|mpeg|mp3|ogg|aac|flac/.test(blob.type)){ try{ blob=await toWav(blob); }catch(e){ /* 그대로 보내 봐요 */ } }
  if(blob.size>3_200_000) throw new Error('녹음 파일이 너무 커요(답변이 너무 길어요).');
  const r=await fetch('/api/stt',{method:'POST',headers:{'Content-Type':'application/json','X-Session':sessionToken()},
    body:JSON.stringify({audio:await blobToB64(blob), mime:blob.type, question:qText})});
  const j=await r.json().catch(()=>null);
  if(!r.ok||!j||!j.ok) throw new Error((j&&j.error&&j.error.message)||`받아쓰기 실패 (HTTP ${r.status})`);
  return j.text;
}
/* 서버 받아쓰기를 쓸 수 없을 때: 브라우저 음성 인식(크롬·엣지 등)으로 답하는 동안 받아 적어요 */
export function startBrowserSR(){
  LIVE.srText=''; LIVE.sr=null;
  const SR=window.SpeechRecognition||window.webkitSpeechRecognition; if(!SR) return;
  const rec=new SR(); rec.lang='ko-KR'; rec.continuous=true; rec.interimResults=true;
  let finals='', interim='';
  rec.onresult=e=>{ interim=''; for(let i=e.resultIndex;i<e.results.length;i++){ const t=e.results[i][0].transcript; if(e.results[i].isFinal) finals+=t+' '; else interim+=t; } LIVE.srText=(finals+interim).trim(); };
  rec.onend=()=>{ if(LIVE.state==='answering'&&LIVE.sr===rec) try{ rec.start(); }catch(e){} };
  try{ rec.start(); LIVE.sr=rec; }catch(e){}
}
export function stopBrowserSR(){ const r=LIVE.sr; LIVE.sr=null; if(r) try{ r.stop(); }catch(e){} return new Promise(res=>setTimeout(()=>res(LIVE.srText),700)); }
export const serverSTT=()=>!!(API.srv&&API.srv.stt&&API.srv.stt.enabled&&sessionToken());
