/* 사용 안내 팝업
   - 이 브라우저로 처음 들어왔을 때 한 번 저절로 열려요.
   - 학번·이름·비밀번호로 로그인할 때도 열려요. ‘다음부터 로그인할 때 열지 않기’를 고르면 그 학생은 다시 안 열려요.
     (같은 화면에서 이미 한 번 봤으면 로그인 직후에는 다시 열지 않아요)
   - 머리글 오른쪽 위 ‘사용 안내’ 버튼으로 언제든 다시 볼 수 있어요.
   - 교사 모드에서는 교사용 안내를 보여 줘요. */
import { $ } from '../lib/dom.js';

const SEEN_KEY='ivGuideSeen';            // 이 브라우저에서 한 번이라도 봤는지
const OFF_KEY='ivGuideOff:';             // + 학번|이름 : 이 학생은 로그인할 때 열지 않기

const STUDENT=[
  { icon:'🎫', title:'면접 대기실에 온 걸 환영해요',
    body:`<p>서울 특성화고 면접을 혼자서도 연습할 수 있는 곳이에요.</p>
      <ul><li><b>학번·이름·비밀번호</b>로 들어와요. 처음 정한 비밀번호로 내 기록이 만들어져요.</li>
      <li>휴대폰·태블릿·컴퓨터 어디서든 같은 학번·이름·비밀번호로 들어오면 <b>이어서</b> 연습할 수 있어요.</li>
      <li>비밀번호를 잊으면 선생님께 초기화를 부탁하세요.</li></ul>` },
  { icon:'🏫', title:'① 수험표부터 채워요',
    body:`<p>화면 위쪽(휴대폰은 ‘펼치기’)의 <b>수험표</b>에서 지원 학교·학과·전형을 골라요.</p>
      <ul><li>고른 학과에 맞춰 질문과 평가가 달라져요.</li>
      <li>‘학교·학과 정보’ 탭에서 학교별 학과와 모집 인원을 보고 바로 고를 수도 있어요.</li></ul>` },
  { icon:'💬', title:'② 모의면접: 질문에 답하고 평가표 받기',
    body:`<ul><li><b>질문 추천받기</b>를 누르면 면접 질문이 나와요. ‘연속 5문항 연습’은 실제 면접 순서대로 이어서 물어봐요.</li>
      <li>글로 적거나 <b>🎤 말로 답하기</b>로 말하면 받아 적어 줘요. 확인하고 ‘보내기’.</li>
      <li><b>면접관 평가표</b>에서 항목별 점수, 잘한 점, 보완할 점, 다듬은 예시 답변을 볼 수 있어요.</li>
      <li>예시 답변의 <b>[대괄호]</b>는 내 실제 경험으로 채울 자리예요. 없는 경험을 지어내지 마세요.</li></ul>` },
  { icon:'🎥', title:'③ 실전 면접: 진짜처럼 말로 연습',
    body:`<ul><li>두 면접관이 질문을 <b>소리로</b> 읽어 줘요. 삐 소리가 나면 말로 답하고 ‘답변 마치기’.</li>
      <li>카메라·마이크 허용을 물으면 <b>허용</b>을 눌러요. 조용한 곳에서, 소리를 켜고 하세요.</li>
      <li>내용 평가와 함께 <b>말 빠르기·말버릇(음, 어)·쉼·시선</b>을 숫자와 설명으로 알려 줘요.</li>
      <li>녹화 영상과 얼굴 분석은 <b>내 기기 안에서만</b> 처리돼요. 기록에는 숫자만 남아요.</li></ul>` },
  { icon:'📈', title:'④ 기록 보고 다시 도전',
    body:`<ul><li><b>내 기록</b> 탭에서 지금까지의 답변, 평가, 점수 변화를 볼 수 있어요.</li>
      <li><b>질문 은행</b>에서 유형별 질문을 골라 연습하고, <b>전형 일정·면접 팁</b>에서 날짜와 준비 방법을 확인해요.</li>
      <li>이 안내는 오른쪽 위 <b>‘사용 안내’</b> 버튼으로 언제든 다시 볼 수 있어요.</li></ul>` }
];
const TEACHER=[
  { icon:'⚙️', title:'① 설정: AI 키 넣기',
    body:`<ul><li><b>설정</b> 탭에서 AI 회사(OpenAI·Gemini·Claude·OpenAI 호환 주소)를 고르고 <b>선생님의 API 키</b>를 넣어요. 내 반 학생들의 채점·코치·음성은 이 키로 동작해요.</li>
      <li>‘연결 확인’으로 실제로 답이 오는지 확인하세요. 키가 없으면 기본(규칙) 평가와 브라우저 음성으로 동작해요.</li>
      <li>새 학년도 요강·공문 파일을 올리면 학교·학과·모집 정원·일정을 <b>AI가 읽어</b> 미리보기로 보여 주고, 확인 후 적용할 수 있어요.</li></ul>` },
  { icon:'🏫', title:'② 학생 관리: 반 만들고 초대하기',
    body:`<ul><li><b>학생 관리</b> 탭에서 반을 여러 개 만들 수 있어요. 반마다 <b>초대 링크·QR·초대 코드</b>가 있어요.</li>
      <li>학생은 링크로 들어와 학번·이름·비밀번호만 정하면 돼요(구글 계정 필요 없음).</li>
      <li>학생을 골라 <b>다른 반으로 옮기기</b>·<b>삭제</b>, 비밀번호를 잊은 학생은 <b>초기화</b>(4자리 임시 비밀번호)를 해 주세요.</li>
      <li>‘새 학생 받기’를 끄면 그 반으로는 새로 가입할 수 없어요.</li></ul>` },
  { icon:'📋', title:'③ 모니터링: 연습 현황 보기',
    body:`<ul><li><b>모니터링</b> 탭에서 반별로 답변 수·평균·최근 접속, 도움이 필요한 학생을 한눈에 봐요.</li>
      <li>‘기록 보기’로 답변·평가·AI 코치 대화를 확인하고, CSV로 내려받을 수 있어요.</li>
      <li>설정 탭의 <b>학생 화면 체험</b>으로 가상 학생이 되어 학생 화면을 직접 써 볼 수 있어요.</li></ul>` }
];

const G={ i:0, steps:STUDENT, shownThisPage:false, who:'' };
const get=k=>{ try{ return localStorage.getItem(k); }catch(e){ return null; } };
const set=(k,v)=>{ try{ localStorage.setItem(k,v); }catch(e){} };

function render(){
  const s=G.steps[G.i], n=G.steps.length, last=G.i===n-1;
  $('#guideStep').innerHTML=`<div class="g-ico" aria-hidden="true">${s.icon}</div><h3 id="guideTitle">${s.title}</h3><div class="g-body">${s.body}</div>`;
  $('#guideDots').innerHTML=G.steps.map((_,k)=>`<button type="button" class="${k===G.i?'on':''}" data-k="${k}" aria-label="${k+1}번째 안내${k===G.i?' (지금)':''}"></button>`).join('');
  $('#guidePrev').disabled=G.i===0;
  $('#guideNext').textContent= last?'시작하기':'다음';
  $('#guideCount').textContent=`${G.i+1} / ${n}`;
  $('#guideOffRow').hidden=!G.who;
}
export function openGuide(opts={}){
  const dlg=$('#guideDlg'); if(!dlg) return;
  G.steps=opts.teacher?TEACHER:STUDENT; G.i=0; G.who=opts.who||'';
  $('#guideOff').checked=!!(G.who&&get(OFF_KEY+G.who));
  render();
  G.shownThisPage=true; set(SEEN_KEY,'1');
  if(!dlg.open){ try{ dlg.showModal(); }catch(e){ dlg.setAttribute('open',''); } }
  $('#guideNext').focus();
}
export function closeGuide(){
  const dlg=$('#guideDlg');
  if(G.who){ if($('#guideOff').checked) set(OFF_KEY+G.who,'1'); else try{ localStorage.removeItem(OFF_KEY+G.who); }catch(e){} }
  if(dlg.open) try{ dlg.close(); }catch(e){ dlg.removeAttribute('open'); }
}
/* 처음 들어왔을 때(이 브라우저에서 한 번도 안 봤으면) */
export function maybeFirstVisitGuide(){ if(!get(SEEN_KEY)) openGuide(); }
/* 학번·이름·비밀번호로 로그인했을 때 */
export function maybeLoginGuide(who){
  if(G.shownThisPage || get(OFF_KEY+who)) return;
  openGuide({ who });
}
export function initGuide(onHelp){
  $('#helpBtn').onclick=()=>onHelp();
  $('#gateHelp').onclick=()=>openGuide();
  $('#guideClose').onclick=closeGuide;
  $('#guidePrev').onclick=()=>{ if(G.i>0){ G.i--; render(); } };
  $('#guideNext').onclick=()=>{ if(G.i<G.steps.length-1){ G.i++; render(); } else closeGuide(); };
  $('#guideDots').onclick=e=>{ const b=e.target.closest('button[data-k]'); if(b){ G.i=+b.dataset.k; render(); } };
  const dlg=$('#guideDlg');
  dlg.addEventListener('cancel',e=>{ e.preventDefault(); closeGuide(); });          // Esc
  dlg.addEventListener('click',e=>{ if(e.target===dlg) closeGuide(); });            // 바깥 누르기
  dlg.addEventListener('keydown',e=>{ if(e.key==='ArrowRight') $('#guideNext').click(); if(e.key==='ArrowLeft') $('#guidePrev').click(); });
  // 휴대폰: 좌우로 밀어 넘기기
  let x0=null;
  dlg.addEventListener('touchstart',e=>{ x0=e.touches[0].clientX; },{passive:true});
  dlg.addEventListener('touchend',e=>{ if(x0==null) return; const dx=e.changedTouches[0].clientX-x0; x0=null;
    if(Math.abs(dx)>60){ if(dx<0&&G.i<G.steps.length-1){ G.i++; render(); } else if(dx>0&&G.i>0){ G.i--; render(); } } },{passive:true});
}
