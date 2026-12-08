/* 교사: 설정 탭
   1) AI 연결: 회사(OpenAI·Gemini·Claude·OpenAI 호환 주소)와 API 키·모델. 키는 서버에 암호화해 저장하고 다시 보여 주지 않아요.
   2) 입시 자료 업데이트: 공문·요강 파일을 올리면 AI가 학교·학과·모집 정원·전형·일정을 뽑아 미리보기 → 확인 후 내 반 학생들에게 적용
   3) 학생 화면 체험(가상 학생), 4) 이전 기록 가져오기, 5) 계정·연결 상태 */
import { API, renderApiPanel, setCaps, STORE_LABEL } from '../ai/api.js';
import { BASE_DATASET } from '../data/dataset.js';
import { $, esc } from '../lib/dom.js';
import { fmtDate } from '../records/records.js';
import { setAdmin, teacherApi, TEACHER } from './auth.js';
import { DASH, loadOverview, onOverview, classOptions } from './dashboard.js';
import { readDocs } from './docread.js';
import { enterVirtual } from './virtual.js';

const ST={ draft:null, base:null, reading:false };
const sayIn=(sel, t, ok)=>{ const el=$(sel); el.innerHTML=t?`<div class="${ok?'ok-box':'warn'}">${t}</div>`:''; };

/* ---------- 1) AI 연결 ---------- */
function providerInfo(p){ return (DASH.settings&&DASH.settings.providers||{})[p]||{}; }
function renderAI(){
  const s=DASH.settings||{}; const cur=$('#aiForm').dataset.dirty ? $('input[name=aiProv]:checked')?.value : (s.provider||'openai');
  document.querySelectorAll('input[name=aiProv]').forEach(r=>{ r.checked = r.value===cur; });
  paintProvider(cur, !$('#aiForm').dataset.dirty);
  $('#aiSaved').innerHTML = s.provider
    ? `저장된 설정: <b>${esc(providerInfo(s.provider).label||s.provider)}</b> · 모델 <code>${esc(s.model||providerInfo(s.provider).model||'-')}</code> · 키 <code>${esc(s.keyHint||'없음')}</code>${s.updatedAt?` · ${fmtDate(s.updatedAt)}`:''}`
    : '아직 AI를 연결하지 않았어요. AI가 없으면 학생 답변은 기본(규칙) 평가로 채점되고, 면접관 목소리·받아쓰기는 브라우저 기능을 써요.';
  $('#aiSecretWarn').hidden = s.secretReady!==false;
}
function paintProvider(p, fill){
  const info=providerInfo(p), s=DASH.settings||{}, same=s.provider===p;
  $('#aiKey').placeholder = same&&s.hasKey ? `저장된 키 ${s.keyHint} (바꿀 때만 입력)` : `API 키 (${info.keyHint||''})`;
  $('#aiKeyLink').innerHTML = info.site ? `<a href="${esc(info.site)}" target="_blank" rel="noopener">${esc(info.label)} 키 만들기</a>` : '';
  $('#aiModel').placeholder = info.model ? `비워 두면 ${info.model}` : '모델 이름 (필수, 예: solar-pro2)';
  $('#aiBaseWrap').hidden = p!=='compat';
  const voice = p==='openai'||p==='gemini';
  $('#aiVoiceWrap').hidden=!voice;
  $('#aiVoiceNote').textContent = voice ? '' : `${info.label||'이 회사'}는 음성 합성·받아쓰기 기능이 없어서, 면접관 목소리는 브라우저(기기) 음성으로, 받아쓰기는 브라우저 음성 인식으로 해요.`;
  $('#aiTts').placeholder = info.tts ? `비워 두면 ${info.tts}` : '';
  $('#aiStt').placeholder = p==='openai' ? `비워 두면 ${info.stt}` : '비워 두면 위 모델로 받아써요';
  if(fill){
    $('#aiModel').value = same ? (s.model||'') : '';
    $('#aiBase').value = same ? (s.baseUrl||'') : '';
    $('#aiTts').value = same ? (s.ttsModel||'') : ''; $('#aiStt').value = same ? (s.sttModel||'') : '';
    document.querySelectorAll('input[name=aiVoice]').forEach(r=>{ r.checked = r.value===((same&&s.voice)||'ai'); });
  }
}
async function saveAI(e){
  e.preventDefault();
  const provider=$('input[name=aiProv]:checked')?.value;
  const body={ provider, key:$('#aiKey').value.trim(), model:$('#aiModel').value.trim(), baseUrl:$('#aiBase').value.trim(),
    ttsModel:$('#aiTts').value.trim(), sttModel:$('#aiStt').value.trim(), voice:$('input[name=aiVoice]:checked')?.value||'ai' };
  const btn=$('#aiSave'); btn.disabled=true; sayIn('#aiMsg','저장하고 있어요…',true);
  try{
    const r=await teacherApi('settings-save', body);
    if(!r.ok){ sayIn('#aiMsg', esc(r.error.message)); return; }
    $('#aiKey').value=''; delete $('#aiForm').dataset.dirty;
    DASH.settings=r.settings; if(r.caps) setCaps(r.caps);
    renderAI();
    sayIn('#aiMsg','저장했어요. ‘연결 확인’으로 실제로 답을 받아 보세요.',true);
  }finally{ btn.disabled=false; }
}
async function testAI(){
  const btn=$('#aiTest'); btn.disabled=true; sayIn('#aiMsg','짧은 요청을 보내 보고 있어요…',true);
  try{
    const r=await teacherApi('settings-test');
    if(r.ok){ API.status='ok'; renderApiPanel(); sayIn('#aiMsg',`연결됐어요. ${esc(providerInfo(r.provider).label||r.provider)} · <code>${esc(r.model)}</code>가 ${(r.ms/1000).toFixed(1)}초 만에 답했어요: “${esc(r.text)}”`,true); }
    else sayIn('#aiMsg',`연결하지 못했어요: ${esc(r.error.message)}`);
  }finally{ btn.disabled=false; }
}

/* ---------- 2) 입시 자료(공문) ---------- */
function renderDatasetStatus(){
  const d=DASH.dataset;
  $('#dsNow').innerHTML = d&&d.active
    ? `지금 내 반 학생들은 <b>선생님이 올린 자료</b>를 보고 있어요: ${esc(d.label||((d.year||'')+'학년도'))} · 학교 ${d.schools}개 · 일정 ${d.sched}개 · ${d.updatedAt?fmtDate(d.updatedAt):''}${d.note?` <span class="time-note">(${esc(d.note)})</span>`:''}`
    : `지금 내 반 학생들은 <b>기본 자료</b>(${esc(BASE_DATASET.label)}, 학교 ${BASE_DATASET.schools.length}개)를 보고 있어요.`;
  $('#dsReset').hidden=!(d&&d.active);
}
async function currentBase(){
  if(DASH.dataset&&DASH.dataset.active){
    const r=await teacherApi('dataset-get');
    if(r.ok&&r.dataset&&r.dataset.data) return r.dataset.data;
  }
  return { year:BASE_DATASET.year, label:BASE_DATASET.label, schools:BASE_DATASET.schools, sched:BASE_DATASET.sched };
}
async function readFiles(){
  const fl=[...$('#dsFile').files];
  if(!fl.length) return sayIn('#dsMsg','먼저 공문·요강 파일을 골라 주세요.');
  if(!API.key) return sayIn('#dsMsg','공문을 읽으려면 먼저 위에서 AI 회사와 API 키를 저장해 주세요.');
  const btn=$('#dsRead'); btn.disabled=true; ST.reading=true; $('#dsPreview').innerHTML='';
  try{
    sayIn('#dsMsg','파일을 여는 중…',true);
    const docs=await readDocs(fl);
    if(!docs.files.length&&!docs.texts.length) return sayIn('#dsMsg', docs.skipped.map(esc).join('<br>')||'읽을 수 있는 파일이 없어요.');
    ST.base=await currentBase();
    const t0=Date.now();
    const tick=setInterval(()=>sayIn('#dsMsg',`AI가 자료를 읽고 있어요… ${Math.round((Date.now()-t0)/1000)}초 (요강 전체는 1~3분 걸릴 수 있어요. 이 탭을 닫지 마세요)`+(docs.skipped.length?`<br>${docs.skipped.map(esc).join('<br>')}`:''),true),1000);
    let r;
    try{
      const res=await fetch('/api/extract',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:TEACHER.token, files:docs.files, texts:docs.texts, current:ST.base.schools.map(s=>s.n)})});
      r=await res.json().catch(()=>({ok:false,error:{message:`서버 응답을 읽지 못했어요 (HTTP ${res.status}). 파일이 너무 크거나 시간이 오래 걸렸을 수 있어요. 파일을 나눠 올려 보세요.`}}));
    }finally{ clearInterval(tick); }
    if(!r.ok) return sayIn('#dsMsg', esc(r.error.message));
    ST.draft={ ...r, skipped:docs.skipped };
    sayIn('#dsMsg','');
    renderPreview();
  }finally{ btn.disabled=false; ST.reading=false; }
}
function compare(base, draft){
  const byName=new Map(base.schools.map(s=>[s.n.replace(/\s/g,''),s]));
  const added=[], changed=[], same=[];
  for(const s of draft.schools){
    const b=byName.get(s.n.replace(/\s/g,''));
    if(!b){ added.push(s); continue; }
    const bd=new Map(b.d.map(([n,q])=>[n,q])), diffs=[];
    for(const [n,q] of s.d){ if(!bd.has(n)) diffs.push(`학과 추가: ${n}${q?` ${q}명`:''}`); else if(q&&bd.get(n)!==q) diffs.push(`${n} ${bd.get(n)??'?'}→${q}명`); }
    for(const [n] of b.d) if(!s.d.some(([x])=>x===n)) diffs.push(`학과 없음: ${n}`);
    (diffs.length?changed:same).push({ s, diffs });
  }
  const names=new Set(draft.schools.map(s=>s.n.replace(/\s/g,'')));
  const missing=base.schools.filter(s=>!names.has(s.n.replace(/\s/g,'')));
  return { added, changed, same, missing };
}
function renderPreview(){
  const r=ST.draft, d=r.draft, base=ST.base;
  const cmp=compare(base, d);
  const hasSchools=d.schools.length>0, hasSched=d.sched.length>0;
  const partial = hasSchools && d.schools.length < base.schools.length*0.6;
  const depts=d.schools.reduce((t,s)=>t+s.d.length,0);
  $('#dsPreview').innerHTML=`<section class="ds-prev">
    <h5>AI가 읽은 내용 (아직 적용 전)</h5>
    <p class="time-note">${esc(r.provider)} · ${esc(r.model)} · ${(r.ms/1000).toFixed(0)}초 · ${r.verified?'글자로 읽은 자료라 원문과 대조했어요.':'PDF·사진은 원문 대조를 할 수 없어요. 숫자를 꼭 직접 확인해 주세요.'}</p>
    <div class="ds-meta">
      <label>학년도<input id="dsYear" type="number" min="2020" max="2100" value="${esc(d.year||base.year||'')}"></label>
      <label>자료 이름<input id="dsLabel" maxlength="80" value="${esc(d.label||'')}" placeholder="예: 2028학년도 서울 특성화고 입학전형 요강"></label>
    </div>
    <ul class="ds-sum">
      <li>학교 <b>${d.schools.length}</b>개 · 학과 <b>${depts}</b>개 · 일정 <b>${d.sched.length}</b>개</li>
      ${hasSchools?`<li>지금 자료와 비교: 새 학교 <b>${cmp.added.length}</b> · 바뀐 학교 <b>${cmp.changed.length}</b> · 같은 학교 ${cmp.same.length} · 이 자료에 없는 학교 <b>${cmp.missing.length}</b></li>`:''}
    </ul>
    ${r.checks&&r.checks.length?`<div class="warn"><b>원문에서 찾지 못한 값 ${r.checks.length}개</b>: 적용 전에 확인하세요.<ul>${r.checks.slice(0,12).map(x=>`<li>${esc(x)}</li>`).join('')}</ul></div>`:''}
    ${r.notes?`<div class="notice"><b>AI 메모</b> ${esc(r.notes)}</div>`:''}
    ${r.skipped&&r.skipped.length?`<div class="warn">${r.skipped.map(esc).join('<br>')}</div>`:''}
    <fieldset class="ds-mode"><legend>어떻게 적용할까요?</legend>
      ${hasSchools?`<label><input type="radio" name="dsMode" value="replace" ${partial?'':'checked'}> 학교 목록을 이 자료로 <b>모두 바꾸기</b> <span class="time-note">(새해 요강 전체를 올렸을 때)</span></label>
      <label><input type="radio" name="dsMode" value="merge" ${partial?'checked':''}> <b>찾은 학교만 고치거나 더하기</b>, 나머지 학교는 그대로 <span class="time-note">(일부 학교 공문일 때)</span></label>`:'<p class="time-note">학교 정보는 찾지 못했어요. 학교 목록은 그대로 두어요.</p>'}
      ${hasSched?`<label><input type="checkbox" id="dsSched" checked> 전형 일정도 이 자료로 바꾸기</label>`:'<p class="time-note">일정은 찾지 못했어요. 일정은 그대로 두어요.</p>'}
    </fieldset>
    ${hasSched?`<details open><summary>일정 ${d.sched.length}개</summary><table class="mini-table"><tbody>${d.sched.map(x=>`<tr><td>${esc(x.t)}</td><td>${esc(x.d)}${x.e&&x.e!==x.d?' ~ '+esc(x.e):''}</td><td>${esc(x.s)}</td></tr>`).join('')}</tbody></table></details>`:''}
    ${hasSchools?`<details ${d.schools.length<=8?'open':''}><summary>학교 ${d.schools.length}개 자세히</summary><div class="ds-schools">${d.schools.map(s=>{ const c=cmp.changed.find(x=>x.s===s), a=cmp.added.includes(s);
      return `<div class="ds-sch"><b>${esc(s.n)}</b> ${a?'<span class="pill">새 학교</span>':c?'<span class="pill temp">바뀜</span>':''}<span class="time-note"> ${esc([s.g,s.rg].filter(Boolean).join(' · '))}</span>
        <p>${s.d.map(([n,q])=>`${esc(n)}${q?` ${q}명`:''}`).join(', ')||'<i>학과 정보 없음</i>'}</p>${c?`<p class="time-note">${c.diffs.slice(0,6).map(esc).join(' · ')}</p>`:''}</div>`; }).join('')}</div></details>`:''}
    ${hasSchools&&cmp.missing.length?`<details><summary>이 자료에 없는 지금 학교 ${cmp.missing.length}개</summary><p class="time-note">${cmp.missing.map(s=>esc(s.n)).join(', ')}</p></details>`:''}
    <div class="ds-actions"><button class="btn" type="button" id="dsApply">내 반 학생들에게 적용하기</button><button class="btn ghost" type="button" id="dsCancel">취소</button></div>
  </section>`;
  $('#dsApply').onclick=applyDraft;
  $('#dsCancel').onclick=()=>{ ST.draft=null; $('#dsPreview').innerHTML=''; };
  $('#dsPreview').scrollIntoView({behavior:'smooth',block:'start'});
}
async function applyDraft(){
  const d=ST.draft.draft, base=ST.base;
  const mode=$('input[name=dsMode]:checked')?.value||'keep';
  const useSched=$('#dsSched')?$('#dsSched').checked:false;
  let schools=base.schools;
  if(d.schools.length && mode==='replace') schools=d.schools;
  if(d.schools.length && mode==='merge'){
    const key=s=>s.n.replace(/\s/g,'');
    const map=new Map(base.schools.map(s=>[key(s),s]));
    for(const s of d.schools){
      const b=map.get(key(s));
      // 공문에 없는 칸(빈 값)은 원래 값을 그대로 둬요
      map.set(key(s), b ? { ...b, ...Object.fromEntries(Object.entries(s).filter(([,v])=>Array.isArray(v)?v.length:!!v)) } : s);
    }
    schools=[...map.values()];
  }
  const data={ year:+$('#dsYear').value||d.year||base.year, label:$('#dsLabel').value.trim()||d.label||base.label, source:'공문 업로드',
    schools, sched: useSched&&d.sched.length ? d.sched : base.sched };
  const btn=$('#dsApply'); btn.disabled=true;
  const r=await teacherApi('dataset-save',{ data, note:[...$('#dsFile').files].map(f=>f.name).join(', ').slice(0,180) });
  btn.disabled=false;
  if(!r.ok) return sayIn('#dsMsg', esc(r.error.message));
  ST.draft=null; $('#dsPreview').innerHTML=''; $('#dsFile').value='';
  sayIn('#dsMsg',`적용했어요. 내 반 학생들이 다음에 들어오면(또는 새로고침하면) 학교 ${r.schools}개 · 일정 ${r.sched}개 자료를 봐요.`,true);
  await loadOverview();
}

/* ---------- 3) 가상 학생 ---------- */
function renderVirtual(){
  const vs=DASH.list.filter(s=>s.virtual).sort((a,b)=>String(a.sid).localeCompare(String(b.sid),'ko',{numeric:true}));
  const vSel=$('#vSel'), keep=vSel.value;
  vSel.innerHTML=vs.map(s=>`<option value="${esc(s.id)}">${esc(s.name)}${s.count?` (답변 ${s.count})`:''}</option>`).join('');
  if(vs.some(s=>s.id===keep)) vSel.value=keep;
}

/* ---------- 4) 이전 기록 (배포한 선생님 = OWNER_EMAIL 계정에게만 보여요) ---------- */
function renderLegacy(){
  const L=DASH.legacy||{}, box=$('#legacyBox');
  box.hidden = !(L.canImport || (L.done&&L.done.mine));
  if(box.hidden) return;
  if(L.done){ $('#legacyBody').innerHTML=`<p>이전 기록 ${L.done.count}명을 ${fmtDate(L.done.at)}에 가져왔어요.</p>`; return; }
  $('#legacyBody').innerHTML=`<p>예전 버전(교사 비밀번호 버전)에 학생 <b>${L.count<0?'?':L.count}</b>명의 기록이 남아 있어요. 이 화면은 사이트를 배포한 선생님(환경 변수 <code>OWNER_EMAIL</code>의 구글 계정)에게만 보이고, 한 번만 가져올 수 있어요. 학생들은 예전 학번·이름·비밀번호 그대로, 새 초대 링크로 들어오면 돼요.</p>
    <div class="vrow"><label class="sr" for="legacyCls">가져올 반</label><select id="legacyCls"></select><button class="btn" type="button" id="legacyGo">이 반으로 가져오기</button></div><div id="legacyMsg"></div>`;
  classOptions('#legacyCls',{all:false,keep:false});
  $('#legacyGo').onclick=async()=>{
    const b=$('#legacyGo'); b.disabled=true; sayIn('#legacyMsg','가져오는 중이에요… 학생이 많으면 1분쯤 걸려요.',true);
    const r=await teacherApi('legacy-import',{classId:$('#legacyCls').value});
    b.disabled=false;
    if(!r.ok) return sayIn('#legacyMsg', esc(r.error.message));
    sayIn('#legacyMsg',`${r.imported}명을 가져왔어요${r.skipped?` (같은 학번·이름이 이미 있거나 정보가 부족한 ${r.skipped}명은 건너뛰었어요)`:''}.`,true);
    await loadOverview();
  };
}

/* ---------- 5) 계정·연결 ---------- */
function renderAccount(){
  const t=DASH.teacher||{};
  $('#acctInfo').innerHTML=`<div><dt>구글 계정</dt><dd>${esc(t.name||'')} <code>${esc(t.email||'')}</code></dd></div>
    <div><dt>학생 기록 저장소</dt><dd>${esc(STORE_LABEL[DASH.storage]||DASH.storage||'-')}</dd></div>
    <div><dt>반</dt><dd>${DASH.classes.length}개 · 학생 ${DASH.list.filter(s=>!s.virtual).length}명</dd></div>`;
}

function renderAll(){ renderAI(); renderDatasetStatus(); renderVirtual(); renderLegacy(); renderAccount(); }

export function initSettings(){
  onOverview(renderAll);
  document.querySelectorAll('input[name=aiProv]').forEach(r=>r.onchange=()=>{ $('#aiForm').dataset.dirty='1'; paintProvider(r.value, true); });
  ['#aiKey','#aiModel','#aiBase','#aiTts','#aiStt'].forEach(s=>$(s).addEventListener('input',()=>{ $('#aiForm').dataset.dirty='1'; }));
  $('#aiForm').onsubmit=saveAI;
  $('#aiTest').onclick=testAI;
  $('#aiKeyShow').onclick=()=>{ const i=$('#aiKey'); i.type=i.type==='password'?'text':'password'; };
  $('#dsRead').onclick=readFiles;
  $('#dsReset').onclick=async()=>{ const r=await teacherApi('dataset-reset'); if(!r.ok) return sayIn('#dsMsg',esc(r.error.message)); sayIn('#dsMsg','기본 자료로 되돌렸어요.',true); await loadOverview(); };
  $('#vGo').onclick=()=>{ const id=$('#vSel').value; if(id) enterVirtual(id); };
  $('#vAdd').onclick=async()=>{ const r=await teacherApi('add-virtual'); if(r.ok){ await loadOverview(); $('#vSel').value=r.student.id; } };
  $('#acctLogout').onclick=()=>setAdmin(false);
}
