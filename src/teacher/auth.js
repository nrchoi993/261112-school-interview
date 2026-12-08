/* 교사 로그인(구글 계정)·교사 모드
   - 교사는 구글 계정으로만 들어와요. 브라우저에서 Firebase 구글 로그인 창을 띄우고,
     받은 ID 토큰을 서버(/api/teacher)가 확인한 뒤 교사 세션(12시간)을 만들어 줘요.
   - 구글 계정마다 반·학생·AI 설정이 따로 있어요.
   - 로그인 정보는 sessionStorage에 두어 탭을 닫으면 풀리고, 같은 탭에서 새로고침하면 유지돼요.
   - 내 컴퓨터에서 Firebase 없이 개발할 때(메모리 저장소)만 '개발용 로그인'(이메일 입력)이 보여요. */
import { API, loadHealth, setCaps } from '../ai/api.js';
import { bot } from '../chat/chat.js';
import { $, esc } from '../lib/dom.js';
import { AUTH, hideGate } from '../student/auth.js';
import { switchTab } from '../ui/tabs.js';
import { loadOverview } from './dashboard.js';

export const TEACHER_KEY = 'hsTeacherToken';
export const ADMIN = { on:false };
export const TEACHER = { token:'', me:null };

export async function postJSON(url, body){
  let r, j=null;
  try{ r = await fetch(url, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) }); }
  catch(e){ return { ok:false, status:0, error:{ code:'network', message:'서버에 연결하지 못했어요. 인터넷 연결을 확인하세요.' } }; }
  try{ j = await r.json(); }catch(e){}
  if(!j) j = { ok:false, error:{ code:'http', message:`서버 응답을 읽지 못했어요 (HTTP ${r.status}).` } };
  j.status = r.status;
  return j;
}
export const teacherApi = (action, extra) => postJSON('/api/teacher', { action, token:TEACHER.token, ...(extra||{}) });

export function setAdmin(on){
  ADMIN.on=on;
  document.body.classList.toggle('is-admin',on);
  document.body.classList.toggle('teacher-view', on && !AUTH.virtual);   // 교사 화면: 모니터링·학생 관리·설정만 보여요
  document.querySelectorAll('.admin-only').forEach(el=>{ el.hidden=!on; });
  if(!on){
    if(TEACHER.token) teacherApi('logout');
    TEACHER.token=''; try{ sessionStorage.removeItem(TEACHER_KEY); sessionStorage.removeItem('hsVirtualToken'); }catch(e){}
    signOutGoogle();
    location.href=location.pathname;                                        // 처음 화면으로 깔끔하게 돌아가요
    return;
  }
  const btn=$('#adminBtn'); btn.textContent='교사 로그아웃'; btn.setAttribute('aria-pressed','true');
}

/* ---------- Firebase 구글 로그인 ---------- */
const FB={ app:null, auth:null, mod:null, loading:null };
/* 로그인 창을 열기 전에 미리 불러 둬요(버튼을 누른 순간 바로 팝업을 띄워야 휴대폰에서 막히지 않아요) */
export function preloadFirebase(){
  const cfg=API.srv&&API.srv.firebase;
  if(!cfg) return Promise.resolve(false);
  if(FB.loading) return FB.loading;
  FB.loading=(async()=>{
    const [{ initializeApp, getApps }, auth]=await Promise.all([import('firebase/app'), import('firebase/auth')]);
    FB.app=getApps()[0]||initializeApp(cfg);
    FB.auth=auth.getAuth(FB.app); FB.mod=auth;
    try{ await auth.setPersistence(FB.auth, auth.browserSessionPersistence); }catch(e){}   // 구글 로그인은 이 사이트 교사 세션을 만드는 데만 쓰고 바로 로그아웃해요
    // 휴대폰처럼 팝업이 막혀 '이동 방식'으로 로그인했다가 돌아온 경우
    try{ const back=await auth.getRedirectResult(FB.auth); if(back&&back.user) await finishGoogle(back.user); }catch(e){}
    return true;
  })().catch(e=>{ console.warn('[Firebase]',e); FB.loading=null; return false; });
  return FB.loading;
}
function signOutGoogle(){ try{ if(FB.auth) FB.mod.signOut(FB.auth); }catch(e){} }
async function finishGoogle(user){
  const say=t=>{ $('#adminMsg').textContent=t; };
  say('확인하고 있어요…');
  const idToken=await user.getIdToken();
  const r=await postJSON('/api/teacher',{action:'google', idToken});
  signOutGoogle();
  if(!r.ok) return say(r.error.message);
  TEACHER.token=r.token; TEACHER.me=r.teacher;
  enterTeacher(r.teacher.isNew);
}
export async function googleLogin(){
  const msg=$('#adminMsg');
  if(!(API.srv&&API.srv.firebase)){ msg.textContent='이 사이트에 Firebase 설정(FIREBASE_WEB_CONFIG)이 아직 없어요. 배포한 선생님이 README의 Firebase 설정을 마쳐야 교사 로그인을 할 수 있어요.'; return; }
  if(!FB.auth){ msg.textContent='구글 로그인 준비 중…'; await preloadFirebase(); if(!FB.auth){ msg.textContent='구글 로그인 도구를 불러오지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요.'; return; } }
  const { GoogleAuthProvider, signInWithPopup, signInWithRedirect }=FB.mod;
  const provider=new GoogleAuthProvider(); provider.setCustomParameters({ prompt:'select_account' });
  msg.textContent='구글 로그인 창에서 계정을 골라 주세요…';
  try{
    const cred=await signInWithPopup(FB.auth, provider);
    await finishGoogle(cred.user);
  }catch(e){
    const c=String(e&&e.code||'');
    if(c==='auth/popup-blocked'||c==='auth/operation-not-supported-in-this-environment'){ msg.textContent='팝업이 막혀 구글 로그인 화면으로 이동해요…'; return signInWithRedirect(FB.auth, provider); }
    if(c==='auth/popup-closed-by-user'||c==='auth/cancelled-popup-request'){ msg.textContent='로그인 창을 닫았어요. 다시 눌러 주세요.'; return; }
    if(c==='auth/unauthorized-domain') { msg.textContent=`이 주소(${location.host})가 Firebase의 '승인된 도메인'에 없어요. Firebase 콘솔 → Authentication → 설정 → 승인된 도메인에 추가해 주세요.`; return; }
    if(c==='auth/operation-not-allowed'){ msg.textContent='Firebase에서 Google 로그인이 켜져 있지 않아요. Firebase 콘솔 → Authentication → 로그인 방법에서 Google을 사용 설정해 주세요.'; return; }
    msg.textContent='구글 로그인에 실패했어요. ('+(c||e.message)+')';
  }
}
async function devLogin(){
  const email=$('#devEmail').value.trim();
  const r=await postJSON('/api/teacher',{action:'dev', email, name:$('#devName').value.trim()});
  if(!r.ok) return $('#adminMsg').textContent=r.error.message;
  TEACHER.token=r.token; TEACHER.me=r.teacher;
  enterTeacher(r.teacher.isNew);
}

export function openAdminDialog(){
  if(ADMIN.on){ setAdmin(false); return; }
  const dlg=$('#adminDlg');
  const fb=!!(API.srv&&API.srv.firebase), dev=!!(API.srv&&API.srv.devLogin);
  $('#googleBtn').hidden=!fb; $('#devBox').hidden=!dev;
  $('#adminMsg').textContent = fb||dev ? '' : '교사 로그인을 쓰려면 배포한 선생님이 Firebase 설정을 마쳐야 해요(README 참고).';
  if(fb) preloadFirebase();
  if(typeof dlg.showModal==='function') dlg.showModal(); else dlg.setAttribute('open','');
}
export function closeAdminDialog(){ const dlg=$('#adminDlg'); if(dlg.open){ if(dlg.close) dlg.close(); else dlg.removeAttribute('open'); } }

export async function enterTeacher(isNew){
  closeAdminDialog(); hideGate();
  if(AUTH.student && !AUTH.virtual){ AUTH.student=null; $('#whoBar').hidden=true; }   // 이 기기의 학생 화면은 잠시 닫아요
  try{ sessionStorage.setItem(TEACHER_KEY, TEACHER.token); }catch(e){}
  setAdmin(true);
  await loadHealth(); setCaps(API.srv.caps);                                         // 이 선생님의 AI 설정 반영
  await loadOverview();
  // 처음 가입했거나 AI 키가 없으면 설정 탭부터 안내해요
  if(isNew || !API.key){ switchTab('settings'); if(isNew) bot('<p>환영해요! 설정 탭에서 AI 회사와 API 키를 넣고, 학생 관리 탭에서 초대 링크를 학생에게 보내 주세요.</p>'); }
  else switchTab('dash');
}
export function initTeacherLogin(){
  $('#googleBtn').onclick=googleLogin;
  $('#devGo').onclick=devLogin;
  $('#adminCancel').onclick=closeAdminDialog;
  $('#adminForm').onsubmit=e=>e.preventDefault();
}
export const teacherName=()=>TEACHER.me?esc(TEACHER.me.name||TEACHER.me.email):'';
