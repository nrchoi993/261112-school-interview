/* 실전 면접: 카메라·마이크 연결을 한곳에서 관리해요
   - 실전 면접 탭에 들어오면 카메라·마이크를 '한 번에' 요청하고, 탭에 있는 동안 연결을 유지해요.
     (iPhone 등은 연결을 끊었다가 다시 요청하면 권한을 또 물어봐서, 답할 때마다 묻던 문제가 있었어요)
   - 마이크는 연결해 둔 채 '꺼 둔 상태(enabled=false)'로 있다가 학생이 답할 때만 켜요.
   - 처음에 거절했으면 '면접 시작'을 누를 때 한 번 더 물어봐요.
   - 노트북에서 카메라가 안 켜지는 흔한 이유(다른 프로그램이 사용 중, 운영체제 권한 꺼짐, 가상 카메라,
     렌즈 덮개)를 가려서 알려 주고, 카메라를 고를 수 있게 해요.
   - 다른 탭으로 가거나 페이지를 떠나면 카메라·마이크를 완전히 꺼요. */
import { $ } from '../lib/dom.js';

export const MIC_C={ echoCancellation:false, noiseSuppression:true, autoGainControl:true };
const CAM_KEY='ivCamId';
const VIRTUAL=/virtual|obs|snap ?camera|manycam|xsplit|broadcast|camo|epoccam|droidcam|ndi|vcam/i;

export const AV={ stream:null, cam:null, mic:null, camErr:null, micErr:null, asking:null, blackTimer:0, black:false, keepMic:true };

const get=k=>{ try{ return localStorage.getItem(k); }catch(e){ return null; } };
const set=(k,v)=>{ try{ v?localStorage.setItem(k,v):localStorage.removeItem(k); }catch(e){} };
const live=t=>!!(t && t.readyState==='live');
export const camLive=()=>live(AV.cam);
export const micLive=()=>live(AV.mic);
const isMac=/Mac/.test(navigator.platform||'') && !('ontouchend' in document);
const isWin=/Win/.test(navigator.platform||'');
const isPhone=/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || ('ontouchend' in document && /Mac/.test(navigator.platform||''));

/* ---------- 오류를 학생이 할 수 있는 일로 바꿔 말하기 ---------- */
function explain(e, kind){
  const what = kind==='cam' ? '카메라' : '마이크';
  const n = e && e.name || '', m = String(e && e.message || '');
  if(n==='NotAllowedError' || n==='SecurityError' || n==='PermissionDeniedError'){
    if(/system/i.test(m)){                     // 크롬: 운영체제에서 막힘
      return { code:'os', short:`${what} 권한이 컴퓨터 설정에서 꺼져 있어요`,
        help: isMac ? `Mac의 <b>시스템 설정 → 개인정보 보호 및 보안 → ${what}</b>에서 사용 중인 브라우저를 켜고, 브라우저를 껐다 켜 주세요.`
          : isWin ? `Windows의 <b>설정 → 개인 정보 및 보안 → ${what}</b>에서 ‘${what} 액세스’와 ‘데스크톱 앱이 ${what}에 액세스하도록 허용’을 켜 주세요.`
          : `기기 설정에서 브라우저의 ${what} 권한을 켜 주세요.` };
    }
    return { code:'denied', short:`${what} 사용을 허락하지 않았어요`,
      help: isPhone ? `주소창의 <b>자물쇠(또는 aA)</b> 메뉴 → 웹사이트 설정에서 ${what}를 ‘허용’으로 바꾸고 새로고침해 주세요. 카카오톡 등 앱 안 브라우저라면 <b>다른 브라우저(크롬·사파리)로 열기</b>를 해 보세요.`
        : `주소창 왼쪽의 <b>자물쇠(사이트 정보)</b> 아이콘 → ${what} ‘허용’으로 바꾸고 새로고침해 주세요.` };
  }
  if(n==='NotReadableError' || n==='TrackStartError' || n==='AbortError'){
    return { code:'busy', short:`${what}를 다른 곳에서 쓰고 있어요`,
      help:`줌·팀즈·카메라 앱이나 이 사이트를 연 <b>다른 탭·창</b>을 닫은 뒤 ‘다시 연결’을 눌러 주세요. 그래도 안 되면 브라우저를 껐다 켜 주세요.` };
  }
  if(n==='NotFoundError' || n==='DevicesNotFoundError' || n==='OverconstrainedError'){
    return { code:'none', short:`${what}를 찾지 못했어요`, help: kind==='cam' ? '카메라가 연결돼 있는지 확인해 주세요. 카메라 없이 소리만 녹음해도 연습할 수 있어요.' : '마이크(이어폰 마이크 포함)가 연결돼 있는지 확인해 주세요.' };
  }
  if(!window.isSecureContext) return { code:'insecure', short:'보안 연결(https)이 아니라서 쓸 수 없어요', help:'https:// 로 시작하는 주소로 열어 주세요.' };
  if(n==='NotSupportedError') return { code:'unsupported', short:`이 브라우저에서는 ${what}를 쓸 수 없어요`, help:'크롬·사파리·엣지 최신 버전으로 열어 주세요. 앱 안 브라우저(카카오톡 등)라면 다른 브라우저로 열어 주세요.' };
  return { code:'other', short:`${what}를 켜지 못했어요`, help:'‘다시 연결’을 눌러 보고, 안 되면 새로고침해 주세요.' };
}

/* ---------- 요청 ---------- */
const gum=c=>navigator.mediaDevices.getUserMedia(c);
function camConstraint(id){
  const base={ width:{ideal:640}, height:{ideal:480} };
  return id ? { ...base, deviceId:{exact:id} } : { ...base, facingMode:'user' };
}
async function getCam(){
  const saved=get(CAM_KEY);
  const tries=[ camConstraint(saved), ...(saved?[camConstraint(null)]:[]), true ];
  let last=null;
  for(const c of tries){
    try{ return await gum({video:c}); }
    catch(e){
      last=e;
      if(e.name==='NotAllowedError'||e.name==='SecurityError') throw e;     // 권한 문제는 다른 방법으로 다시 해도 같아요
      if(e.name==='NotReadableError'){ await new Promise(r=>setTimeout(r,600)); try{ return await gum({video:c}); }catch(e2){ last=e2; } }
    }
  }
  throw last;
}

/* wantCam: 카메라도 필요한지. 이미 연결돼 있으면 그대로 써요 */
export function requestAV(wantCam){
  if(AV.asking) return AV.asking;
  AV.asking=(async()=>{
    if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){
      AV.camErr=AV.micErr={ code:'unsupported', short:'이 브라우저는 카메라·마이크를 쓸 수 없어요', help:'크롬·사파리·엣지 최신 버전으로 열어 주세요.' };
      return;
    }
    const needCam = wantCam && !camLive(), needMic = !micLive();
    if(!needCam && !needMic) return;
    if(!wantCam && AV.cam){ AV.cam.stop(); AV.cam=null; }
    // 1) 한 번에 요청(권한 창이 한 번만 떠요)
    if(needCam && needMic && !get(CAM_KEY)){
      try{
        const s=await gum({ video:camConstraint(null), audio:MIC_C });
        adopt(s); AV.camErr=AV.micErr=null; return;
      }catch(e){ /* 아래에서 하나씩 다시 해 보며 무엇이 문제인지 가려요 */ }
    }
    // 2) 하나씩
    if(needMic){
      try{ adopt(await gum({audio:MIC_C})); AV.micErr=null; }catch(e){ AV.micErr=explain(e,'mic'); }
    }
    if(needCam){
      try{ adopt(await getCam()); AV.camErr=null; }catch(e){ AV.camErr=explain(e,'cam'); }
    }
  })().finally(()=>{ AV.asking=null; afterChange(); });
  return AV.asking;
}
function adopt(s){
  for(const t of s.getTracks()){
    if(t.kind==='video'){ if(AV.cam&&AV.cam!==t) AV.cam.stop(); AV.cam=t; t.onended=()=>{ AV.camErr={code:'ended',short:'카메라 연결이 끊겼어요',help:'‘다시 연결’을 눌러 주세요.'}; afterChange(); }; }
    if(t.kind==='audio'){ if(AV.mic&&AV.mic!==t) AV.mic.stop(); AV.mic=t; t.enabled=false; t.onended=()=>{ afterChange(); }; }
  }
}

/* 다른 카메라 고르기 */
export async function chooseCamera(id){
  set(CAM_KEY, id||'');
  if(AV.cam){ AV.cam.onended=null; AV.cam.stop(); AV.cam=null; }
  try{ adopt(await getCam()); AV.camErr=null; }catch(e){ AV.camErr=explain(e,'cam'); }
  afterChange();
}

/* 다 끄기(탭을 떠날 때, 페이지를 닫을 때) */
export function releaseAV(){
  for(const t of [AV.cam, AV.mic]) if(t){ t.onended=null; try{ t.stop(); }catch(e){} }
  AV.cam=AV.mic=null; AV.black=false; clearInterval(AV.blackTimer);
  afterChange();
}

/* 녹화·분석용 스트림 */
export const camStream=()=>camLive()?new MediaStream([AV.cam]):null;
export const micStream=()=>micLive()?new MediaStream([AV.mic]):null;
export function micOn(on){ if(AV.mic) AV.mic.enabled=!!on; }

/* ---------- 화면 반영 ---------- */
const listeners=new Set();
export function onAVChange(fn){ listeners.add(fn); }
function afterChange(){
  for(const v of [$('#camVideo'), $('#prevVideo')]){
    if(!v) continue;
    const want=camLive()?AV.cam:null;
    const cur=v.srcObject && v.srcObject.getVideoTracks()[0];
    if(want!==cur){ v.srcObject = want ? new MediaStream([want]) : null; if(want) v.play().catch(()=>{}); }
  }
  watchBlack();
  renderDevCheck();
  listeners.forEach(fn=>{ try{ fn(); }catch(e){} });
}

/* 렌즈 덮개가 닫혔거나 가상 카메라가 까만 화면만 보낼 때 알려 줘요 */
function watchBlack(){
  clearInterval(AV.blackTimer); AV.black=false;
  if(!camLive()) return;
  const v=$('#prevVideo')||$('#camVideo'); const c=document.createElement('canvas'); c.width=16; c.height=12;
  const ctx=c.getContext('2d',{willReadFrequently:true}); let dark=0;
  AV.blackTimer=setInterval(()=>{
    if(!camLive()){ clearInterval(AV.blackTimer); return; }
    if(!v.videoWidth) return;
    try{ ctx.drawImage(v,0,0,16,12); const d=ctx.getImageData(0,0,16,12).data; let s=0; for(let i=0;i<d.length;i+=4) s+=d[i]+d[i+1]+d[i+2];
      const avg=s/(d.length/4)/3; dark = avg<6 ? dark+1 : 0;
      const was=AV.black; AV.black = dark>=4; if(was!==AV.black) renderDevCheck();
    }catch(e){}
  }, 700);
}

export async function renderDevCheck(){
  const box=$('#devCheck'); if(!box) return;
  const wantCam=$('#lvCam').value==='on';
  const camTxt = !wantCam ? '카메라: 쓰지 않음(소리만 녹음)'
    : camLive() ? (AV.black ? '카메라: 연결됐지만 화면이 까매요' : '카메라: 켜짐')
    : AV.camErr ? '카메라: '+AV.camErr.short.replace(/^(카메라|마이크)(를|가)?\s*/,'') : '카메라: 아직 연결 전';
  const micTxt = micLive() ? '마이크: 준비됨 (답할 때만 켜져요)' : AV.micErr ? '마이크: '+AV.micErr.short.replace(/^(카메라|마이크)(를|가)?\s*/,'') : '마이크: 아직 연결 전';
  $('#devCam').textContent=camTxt; $('#devCam').className = !wantCam ? 'na' : camLive()&&!AV.black ? 'ok' : AV.camErr||AV.black ? 'bad' : 'wait';
  $('#devMic').textContent=micTxt; $('#devMic').className = micLive() ? 'ok' : AV.micErr ? 'bad' : 'wait';
  const help=[];
  const same = wantCam && AV.camErr && AV.micErr && AV.camErr.code===AV.micErr.code;
  if(same) help.push(AV.camErr.help.replace(/카메라를/g,'카메라·마이크를').replace(/카메라 /g,'카메라·마이크 ').replace(/카메라를?(?=[ ‘'])/g,'카메라·마이크'));
  else if(wantCam && AV.camErr) help.push(AV.camErr.help);
  if(wantCam && camLive() && AV.black) help.push('노트북 카메라의 <b>렌즈 덮개(가림막)</b>가 닫혀 있는지 확인하고, 그래도 까맣다면 아래에서 다른 카메라를 골라 보세요(가상 카메라가 골라져 있을 수 있어요).');
  if(AV.micErr && !same) help.push(AV.micErr.help);
  if(AV.micErr) help.push('마이크 없이도 글로 답하며 연습할 수 있어요.');
  if((AV.camErr||AV.micErr) && !help.length) help.push('면접을 시작할 때 한 번 더 물어볼게요.');
  const uniq=[...new Set(help)];
  const h=$('#devHelp'); h.hidden=!uniq.length; h.innerHTML=uniq.map(x=>`<span>${x}</span>`).join('');
  if((AV.camErr&&AV.camErr.code==='denied') || (AV.micErr&&AV.micErr.code==='denied')) h.insertAdjacentHTML('beforeend','<span class="dev-again">‘면접 시작’을 누르면 한 번 더 물어봐요.</span>');
  $('#prevPh').hidden = wantCam && camLive();
  $('#prevPh').textContent = wantCam ? '📷' : '🎙️';
  // 카메라가 둘 이상이면 고를 수 있게(권한을 받은 뒤에야 이름이 보여요)
  const sel=$('#devCamSel');
  try{
    const cams=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='videoinput' && d.deviceId);
    if(wantCam && cams.length>1 && cams.some(c=>c.label)){
      const cur=AV.cam&&AV.cam.getSettings?AV.cam.getSettings().deviceId:'';
      sel.innerHTML=cams.map((c,i)=>`<option value="${c.deviceId}" ${c.deviceId===cur?'selected':''}>${(c.label||('카메라 '+(i+1))).replace(/[<>&"]/g,'')}${VIRTUAL.test(c.label)?' (가상 카메라)':''}</option>`).join('');
      sel.hidden=false;
      // 처음이고 가상 카메라가 잡혔으면 실제 카메라로 바꿔요
      if(!get(CAM_KEY) && camLive() && VIRTUAL.test(AV.cam.label||'')){
        const real=cams.find(c=>!VIRTUAL.test(c.label));
        if(real){ chooseCamera(real.deviceId); return; }
      }
    }else sel.hidden=true;
  }catch(e){ sel.hidden=true; }
}

export function initDevices(){
  $('#devRetry').onclick=async()=>{ releaseAV(); await requestAV($('#lvCam').value==='on'); };
  $('#devCamSel').onchange=e=>chooseCamera(e.target.value);
  addEventListener('pagehide', releaseAV);
  renderDevCheck();
}
