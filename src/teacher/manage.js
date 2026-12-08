/* 교사: 학생 관리 탭 — 반 만들기·초대 링크·학생 옮기기·삭제·비밀번호 초기화
   - 반마다 초대 코드가 있어요. 초대 링크(사이트 주소/?join=코드)를 학생에게 보내면, 학생은 학번·이름·비밀번호만 정하고 들어와요.
   - '새 학생 받기'를 끄면 그 반으로는 새로 가입할 수 없어요(이미 가입한 학생은 그대로 들어와요).
   - 초대 코드를 새로 만들면 예전 링크로는 더 이상 새로 가입할 수 없어요.
   - 학생 삭제·반 삭제·비밀번호 초기화처럼 되돌릴 수 없는 일은 두 번 눌러야 실행돼요. */
import qrcode from 'qrcode-generator';
import { $, esc } from '../lib/dom.js';
import { fmtDate } from '../records/records.js';
import { teacherApi } from './auth.js';
import { classOptions, className, DASH, loadOverview, onOverview } from './dashboard.js';

const MG={ sel:new Set(), armed:{}, cls:'', edit:null, pin:null, msg:'' };
export const joinUrl=code=>`${location.origin}${location.pathname}?join=${encodeURIComponent(code)}`;

function arm(key, fn){
  if(MG.armed[key]){ MG.armed={}; render(); return fn(); }
  MG.armed={[key]:true}; render();
  setTimeout(()=>{ if(MG.armed[key]){ MG.armed={}; render(); } },4000);
}
const armedTxt=(key, a, b)=>MG.armed[key]?b:a;
function say(t, ok){ MG.msg=t?`<div class="${ok?'ok-box':'warn'}" style="margin:12px 0 0">${t}</div>`:''; $('#mgMsg').innerHTML=MG.msg; }

/* ---------- 반 카드 ---------- */
function renderClasses(){
  const count=id=>DASH.list.filter(s=>!s.virtual&&s.classId===id).length;
  $('#clsGrid').innerHTML=DASH.classes.map(c=>{
    const n=count(c.id), others=DASH.classes.filter(x=>x.id!==c.id);
    return `<article class="cls-card ${c.open===false?'closed':''}" data-cls="${esc(c.id)}">
      <header>
        ${MG.edit===c.id
          ? `<form class="cls-rename" data-rename="${esc(c.id)}"><label class="sr" for="rn-${esc(c.id)}">반 이름</label><input id="rn-${esc(c.id)}" value="${esc(c.name)}" maxlength="30"><button class="btn sm" type="submit">저장</button><button class="btn sm ghost" type="button" data-cancel>취소</button></form>`
          : `<h5>${esc(c.name)} <span class="time-note">${n}명</span></h5><button class="linkish" type="button" data-edit="${esc(c.id)}">이름 바꾸기</button>`}
      </header>
      <div class="cls-code"><span>초대 코드</span><b>${esc(c.code)}</b></div>
      <div class="cls-link"><label class="sr" for="ln-${esc(c.id)}">초대 링크</label><input id="ln-${esc(c.id)}" readonly value="${esc(joinUrl(c.code))}"><button class="btn sm" type="button" data-copy="${esc(c.id)}">링크 복사</button><button class="btn sm ghost" type="button" data-qr="${esc(c.id)}">QR·크게 보기</button></div>
      <label class="switch"><input type="checkbox" data-open="${esc(c.id)}" ${c.open!==false?'checked':''}><span>새 학생 받기 ${c.open!==false?'(켜짐)':'(꺼짐: 이미 가입한 학생만 들어와요)'}</span></label>
      <footer>
        <button class="btn sm ghost" type="button" data-code="${esc(c.id)}">${armedTxt('code'+c.id,'초대 코드 새로 만들기','한 번 더 누르면 예전 링크가 막혀요')}</button>
        ${n&&others.length?`<select data-moveto="${esc(c.id)}" aria-label="지울 반의 학생을 옮길 반">${others.map(o=>`<option value="${esc(o.id)}">${esc(o.name)}(으)로 옮기고</option>`).join('')}</select>`:''}
        <button class="btn sm ghost danger" type="button" data-delcls="${esc(c.id)}" ${n&&!others.length?'disabled title="학생이 있는 마지막 반은 지울 수 없어요"':''}>${armedTxt('dc'+c.id, n?'반 지우기':'반 지우기','한 번 더 누르면 지워요')}</button>
      </footer>
    </article>`;
  }).join('');
  const g=$('#clsGrid');
  g.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>{ MG.edit=b.dataset.edit; render(); const i=g.querySelector('.cls-rename input'); if(i){ i.focus(); i.select(); } });
  g.querySelectorAll('[data-cancel]').forEach(b=>b.onclick=()=>{ MG.edit=null; render(); });
  g.querySelectorAll('[data-rename]').forEach(f=>f.onsubmit=async e=>{ e.preventDefault(); const name=f.querySelector('input').value.trim(); const r=await teacherApi('class-rename',{classId:f.dataset.rename, name}); if(!r.ok) return say(esc(r.error.message)); MG.edit=null; await loadOverview(); });
  g.querySelectorAll('[data-copy]').forEach(b=>b.onclick=()=>copyLink(b.dataset.copy, b));
  g.querySelectorAll('[data-qr]').forEach(b=>b.onclick=()=>openQr(b.dataset.qr));
  g.querySelectorAll('[data-open]').forEach(i=>i.onchange=async()=>{ const r=await teacherApi('class-open',{classId:i.dataset.open, open:i.checked}); if(!r.ok) say(esc(r.error.message)); await loadOverview(); });
  g.querySelectorAll('[data-code]').forEach(b=>b.onclick=()=>arm('code'+b.dataset.code, async()=>{ const r=await teacherApi('class-code',{classId:b.dataset.code}); if(!r.ok) return say(esc(r.error.message)); say('새 초대 코드를 만들었어요. 학생에게 새 링크를 보내 주세요.',true); await loadOverview(); }));
  g.querySelectorAll('[data-delcls]').forEach(b=>b.onclick=()=>arm('dc'+b.dataset.delcls, async()=>{
    const id=b.dataset.delcls, mv=g.querySelector(`[data-moveto="${CSS.escape(id)}"]`);
    const r=await teacherApi('class-del',{classId:id, moveTo:mv?mv.value:''});
    if(!r.ok) return say(esc(r.error.message));
    say(r.moved?`반을 지우고 학생 ${r.moved}명을 옮겼어요.`:'반을 지웠어요.',true); await loadOverview();
  }));
}
async function copyLink(id, btn){
  const c=DASH.classes.find(x=>x.id===id); if(!c) return;
  const url=joinUrl(c.code);
  try{ await navigator.clipboard.writeText(url); }catch(e){ const i=$('#ln-'+CSS.escape(id)); i.select(); try{ document.execCommand('copy'); }catch(x){} }
  const t=btn.textContent; btn.textContent='복사했어요'; setTimeout(()=>{ btn.textContent=t; },1500);
}
/* 교실 화면에 띄우기 좋은 큰 QR 코드 */
function openQr(id){
  const c=DASH.classes.find(x=>x.id===id); if(!c) return;
  const url=joinUrl(c.code), q=qrcode(0,'M'); q.addData(url); q.make();
  $('#qrBox').innerHTML=q.createSvgTag({ cellSize:8, margin:2, scalable:true });
  $('#qrTitle').textContent=c.name; $('#qrCode').textContent=c.code; $('#qrUrl').textContent=url;
  const d=$('#qrDlg'); if(typeof d.showModal==='function') d.showModal(); else d.setAttribute('open','');
}

/* ---------- 학생 표 ---------- */
function rows(){
  const q=($('#mgQuery').value||'').trim();
  return DASH.list.filter(s=>!s.virtual && (!MG.cls||s.classId===MG.cls) && (!q||[s.sid,s.name].some(v=>String(v).includes(q))))
    .sort((a,b)=>String(className(a.classId)).localeCompare(className(b.classId),'ko')||String(a.sid).localeCompare(String(b.sid),'ko',{numeric:true}));
}
function renderStudents(){
  classOptions('#mgClass'); classOptions('#mgMoveTo',{all:false});
  const list=rows();
  MG.sel.forEach(id=>{ if(!DASH.list.some(s=>s.id===id)) MG.sel.delete(id); });
  const allOn=list.length&&list.every(s=>MG.sel.has(s.id));
  $('#mgTable').innerHTML=`<thead><tr><th><input type="checkbox" id="mgAll" aria-label="보이는 학생 모두 고르기" ${allOn?'checked':''}></th><th>학번</th><th>이름</th><th>반</th><th>답변</th><th>최근 접속</th><th>비밀번호</th></tr></thead>
    <tbody>${list.length?list.map(s=>`<tr class="${MG.sel.has(s.id)?'sel':''}">
      <td><input type="checkbox" data-pick="${esc(s.id)}" aria-label="${esc(s.sid+' '+s.name)} 고르기" ${MG.sel.has(s.id)?'checked':''}></td>
      <td>${esc(s.sid)}</td><td><b>${esc(s.name)}</b> ${s.temp?'<span class="pill temp">임시</span>':''}</td><td>${esc(className(s.classId)||'-')}</td>
      <td class="num">${s.count}</td><td>${s.lastAt?fmtDate(s.lastAt):'-'}</td>
      <td>${MG.pin&&MG.pin.id===s.id?`<span class="pin-inline">임시 <b>${esc(MG.pin.pin)}</b></span>`:`<button class="btn sm ghost" type="button" data-reset="${esc(s.id)}">${armedTxt('r'+s.id,'초기화','한 번 더 누르면 초기화')}</button>`}</td></tr>`).join('')
      :`<tr><td colspan="7" style="text-align:center;color:var(--muted);padding:24px">${DASH.list.some(s=>!s.virtual)?'조건에 맞는 학생이 없어요.':'아직 들어온 학생이 없어요. 위의 초대 링크를 학생에게 보내 주세요.'}</td></tr>`}</tbody>`;
  const n=MG.sel.size;
  $('#mgSelCount').textContent=`${n}명 선택`;
  ['#mgMove','#mgDel','#mgMoveTo'].forEach(s=>$(s).disabled=!n);
  $('#mgDel').textContent=armedTxt('del','선택한 학생 삭제',`한 번 더 누르면 ${n}명과 기록을 지워요`);
  const t=$('#mgTable');
  $('#mgAll').onchange=e=>{ list.forEach(s=>e.target.checked?MG.sel.add(s.id):MG.sel.delete(s.id)); render(); };
  t.querySelectorAll('[data-pick]').forEach(i=>i.onchange=()=>{ i.checked?MG.sel.add(i.dataset.pick):MG.sel.delete(i.dataset.pick); render(); });
  t.querySelectorAll('[data-reset]').forEach(b=>b.onclick=()=>arm('r'+b.dataset.reset, async()=>{
    const r=await teacherApi('resetpw',{id:b.dataset.reset});
    if(!r.ok) return say(esc(r.error.message));
    MG.pin={id:b.dataset.reset, pin:r.temp};
    const s=DASH.list.find(x=>x.id===b.dataset.reset); if(s) s.temp=true;
    say(`임시 비밀번호 <b>${esc(r.temp)}</b>를 ${esc(s?s.name:'')} 학생에게 알려 주세요. 학생이 이 번호로 들어오면 새 비밀번호를 정하게 돼요(이 번호는 다시 볼 수 없어요).`,true);
    render();
  }));
}
function render(){ renderClasses(); renderStudents(); }

export function initManage(){
  onOverview(render);
  $('#clsAdd').onclick=async()=>{ const r=await teacherApi('class-add',{name:`${DASH.classes.length+1}반`}); if(!r.ok) return say(esc(r.error.message)); MG.edit=r.class.id; await loadOverview(); const i=$('#clsGrid .cls-rename input'); if(i){ i.focus(); i.select(); } };
  $('#mgClass').onchange=e=>{ MG.cls=e.target.value; render(); };
  $('#mgQuery').oninput=renderStudents;
  $('#mgMove').onclick=async()=>{
    const to=$('#mgMoveTo').value; if(!to||!MG.sel.size) return;
    const r=await teacherApi('move',{ids:[...MG.sel], classId:to});
    if(!r.ok) return say(esc(r.error.message));
    say(`${r.moved}명을 ${esc(className(to))}(으)로 옮겼어요.`,true); MG.sel.clear(); await loadOverview();
  };
  $('#mgDel').onclick=()=>arm('del', async()=>{
    const r=await teacherApi('delete',{ids:[...MG.sel]});
    if(!r.ok) return say(esc(r.error.message));
    say(`${r.deleted}명과 기록을 지웠어요.`,true); MG.sel.clear(); await loadOverview();
  });
  $('#qrClose').onclick=()=>$('#qrDlg').close();
}
