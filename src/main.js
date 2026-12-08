/* 시작점: 스타일 불러오기, 버튼 연결, 자동 로그인(boot) */
import './styles/base.css';
import './styles/chat.css';
import './styles/tabs.css';
import './styles/admin.css';
import './styles/login.css';
import './styles/live.css';
import './styles/records.css';
import './styles/dashboard.css';
import './styles/guide.css';
import './styles/teacher.css';
import './styles/mobile.css';
import { API, loadHealth, renderApiPanel, renderApiPill } from './ai/api.js';
import { groundImproved } from './ai/grounding.js';
import { testConnection } from './ai/scoring.js';
import { bot, greet, initChat, resetChat } from './chat/chat.js';
import { SCHOOLS } from './data/schools.js';
import { TRACKS } from './data/tracks.js';
import { $ } from './lib/dom.js';
import { initLive } from './live/flow.js';
import { mountInterviewers } from './live/interviewers.js';
import { LIVE, renderLiveEnv } from './live/state.js';
import { S } from './state.js';
import { initGuide, maybeFirstVisitGuide, openGuide } from './ui/guide.js';
import { applyLogin, AUTH, closeStuPw, gateMode, hideGate, initJoin, initStuPwDialog, initSyncBeacon, logout, LOGS, openStuPw, readJoinFromUrl, showGate, STU_KEY, stuApi, submitGate, submitStuPw } from './student/auth.js';
import { ADMIN, initTeacherLogin, openAdminDialog, setAdmin, TEACHER, TEACHER_KEY, teacherApi } from './teacher/auth.js';
import { initDashboard, loadOverview } from './teacher/dashboard.js';
import { initManage } from './teacher/manage.js';
import { initSettings } from './teacher/settings.js';
import { paintDataset } from './data/dataset.js';
import { setCaps } from './ai/api.js';
import { initBank, initSchoolFilters, initTabs, renderBank, renderGuide, renderSchoolTab, switchTab } from './ui/tabs.js';
import { initTicket, initTicketToggle, setDept, setSchool, updateTicketSum } from './ui/ticket.js';
import { initVirtual, restoreVirtual } from './teacher/virtual.js';

/* =========================================================
   6. 시작
   ========================================================= */
mountInterviewers(); initChat(); initTabs(); initSyncBeacon(); initStuPwDialog(); initGuide(()=>openGuide({ teacher: ADMIN.on && !AUTH.virtual, who: AUTH.student&&!AUTH.virtual&&AUTH.student.sid ? AUTH.student.sid+'|'+AUTH.student.name : '' })); initDashboard(); initManage(); initSettings(); initTeacherLogin(); initJoin(); initLive(); initVirtual(); paintDataset();
initTicket(); initTicketToggle(); initBank(); initSchoolFilters(); renderBank(); renderSchoolTab(); renderGuide();
document.querySelectorAll('.seg button').forEach(b=>b.addEventListener('click',()=>{ renderGuide(); updateTicketSum(); }));

$('#resetBtn').onclick=()=>resetChat();
$('#apiTestBtn').onclick=testConnection;
$('#apiPill').onclick=()=>switchTab('settings');
$('#adminBtn').onclick=openAdminDialog;
$('#gateForm').onsubmit=submitGate;
$('#gateBack').onclick=()=>{ gateMode('login'); $('#gPw').value=''; $('#gPw').focus(); };
$('#gateTeacher').onclick=openAdminDialog;
$('#gateGuest').onclick=()=>{ AUTH.guest=true; hideGate(); resetChat(''); };
$('#logoutBtn').onclick=logout;
$('#myPwBtn').onclick=()=>openStuPw(false);
$('#stuPwForm').onsubmit=submitStuPw;
$('#stuPwCancel').onclick=closeStuPw;
/* 왼쪽 위 ‘면접 대기실’을 누르면 사이트를 새로고침해요(로그인은 유지돼요) */
$('#homeLink').onclick=e=>{ e.preventDefault(); location.href=location.pathname; };

(async function boot(){
  readJoinFromUrl();                                   // 초대 링크(?join=코드)로 들어왔으면 코드를 기억해요
  await loadHealth();
  renderApiPill(); renderApiPanel(); renderLiveEnv();
  let tt=''; try{ tt=sessionStorage.getItem(TEACHER_KEY)||''; }catch(e){}
  if(tt && API.srv.storage!=='none'){                 // 같은 탭에서 새로고침하면 교사 모드 유지
    TEACHER.token=tt;
    const r=await teacherApi('check');
    if(r.ok){
      TEACHER.me=r.teacher; hideGate();
      if(await restoreVirtual()) setAdmin(true);          // 가상 학생 화면을 보던 중이면 그대로
      else{ setAdmin(true); switchTab('dash'); }
      if(r.caps && !AUTH.virtual) setCaps(r.caps);
      loadOverview();
    } else { TEACHER.token=''; try{ sessionStorage.removeItem(TEACHER_KEY); }catch(e){} }
  }
  let st=''; try{ st=localStorage.getItem(STU_KEY)||''; }catch(e){}
  if(st && API.srv.storage!=='none' && !ADMIN.on){    // 같은 브라우저면 자동으로 다시 들어와요
    AUTH.student={token:st};
    const r=await stuApi('me');
    if(r.ok){ applyLogin({...r, token:st}, false); }
    else{ AUTH.student=null; try{ localStorage.removeItem(STU_KEY); }catch(e){} }
  }
  if(!AUTH.student){
    greet('');
    if(ADMIN.on) hideGate(); else showGate();
  }
  if(!ADMIN.on) maybeFirstVisitGuide();               // 이 브라우저로 처음 왔으면 사용 안내부터
  renderLiveEnv();
})();
window.__app={S,API,ADMIN,AUTH,LIVE,LOGS:()=>LOGS,groundImproved,SCHOOLS,setSchool,setDept,setAdmin,TRACKS};   // 테스트·디버깅용
