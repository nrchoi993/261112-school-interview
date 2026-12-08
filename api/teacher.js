/* POST /api/teacher : 교사 로그인(구글)·반·학생 관리·설정
   교사는 구글 계정으로만 들어와요. 구글 계정(uid)마다 반·학생·AI 설정이 따로 있어요.
   action
     google        {idToken}              → 구글 로그인 확인 후 {token, teacher}
     dev           {email, name}          → (내 컴퓨터 개발용, Firebase 없이 메모리 저장소일 때만)
     check / logout
     overview                             → 교사 정보, 반 목록, 학생 요약(가상 학생 포함), 설정 요약, 이전 기록 정보
     class-add     {name}                 → 반 만들기(초대 코드 자동)
     class-rename  {classId, name}
     class-open    {classId, open}        → 새 학생 받기 켜기/끄기
     class-code    {classId}              → 초대 코드 새로 만들기(예전 링크는 더 이상 새 가입이 안 돼요)
     class-del     {classId, moveTo?}     → 반 지우기(학생이 있으면 moveTo 반으로 옮긴 뒤)
     move          {ids, classId}         → 학생 다른 반으로 옮기기
     resetpw       {id}                   → 4자리 임시 비밀번호
     delete        {ids}                  → 학생 삭제(기록 포함)
     detail        {id}                   → 학생 정보 + 활동 기록
     add-virtual / as-student {id}        → 가상 학생(교사 체험용)
     settings-get / settings-save {...} / settings-test
     legacy-import {classId}              → 이전 버전(Upstash) 기록을 내 반으로(배포한 선생님만: OWNER_EMAIL, 한 번)
     dataset-save  {data, note} / dataset-reset   → 공문으로 고친 학교·학과·일정 적용/되돌리기 */
import { handler, send, fail, readJson, hashPw, newToken, tempPin, teacherFromToken, rateLimit, ipOf, devLoginAllowed, TCH_SESSION_SEC, STU_SESSION_SEC } from '../server/util.js';
import { db, storeMode } from '../server/db.js';
import { verifyGoogle } from '../server/firebase.js';
import { newStudent, newStudentId, cleanSid, cleanName, cleanEntry, applyToSummary, emptySummary, cleanProfile } from '../server/records.js';
import { PROVIDERS, checkBaseUrl, teacherAI, capsOf, testAI } from '../server/ai.js';
import { seal, hint, secretReady } from '../server/secret.js';
import { legacyAvailable, readLegacy, countLegacy } from '../server/legacy.js';
import { bundle } from '../server/bundle.js';
import { randomInt } from 'node:crypto';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 6 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
const nowIso = () => new Date().toISOString();
const cleanTitle = (s, n = 30) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
/* 배포한 선생님(사이트 주인): 환경 변수 OWNER_EMAIL에 적은 구글 이메일(여러 명이면 쉼표로). 비어 있으면 아무도 아니에요 */
const ownerEmails = () => String(process.env.OWNER_EMAIL || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
const isOwner = email => !!email && ownerEmails().includes(String(email).toLowerCase());

async function makeClass(uid, name, order){
  const id = 'c_' + newToken().slice(0, 16);
  let code = '';
  for(let i = 0; i < 8 && !code; i++){ const c = newCode(); if(await db.create('codes', c, { uid, classId: id })) code = c; }
  if(!code) throw new Error('초대 코드를 만들지 못했어요. 다시 시도해 주세요.');
  const cls = { uid, name: cleanTitle(name) || '새 반', code, open: true, createdAt: nowIso(), order: order ?? Date.now() };
  await db.set('classes', id, cls);
  return { id, ...cls };
}
async function signIn(res, profile){
  const ref = await db.get('teachers', profile.uid);
  await db.merge('teachers', profile.uid, { email: profile.email, name: profile.name, photo: profile.photo || '', lastAt: nowIso(), ...(ref ? {} : { createdAt: nowIso() }) });
  if(!ref){
    const has = await db.listClasses(profile.uid);
    if(!has.length) await makeClass(profile.uid, '우리 반', 1);   // 처음 들어오면 반 하나를 만들어 둬요
  }
  const token = newToken();
  await db.sessSet(token, 'tea', profile.uid, TCH_SESSION_SEC, { email: profile.email, name: profile.name });
  return send(res, 200, { ok: true, token, teacher: { uid: profile.uid, email: profile.email, name: profile.name, photo: profile.photo || '', isNew: !ref, owner: isOwner(profile.email) } });
}

/* 가상 학생: 학번 T01… 이름 가상학생1… (비밀번호는 아무도 모르는 값) */
async function createVirtual(uid, list){
  const used = new Set(list.filter(v => v.virtual).map(v => v.sid));
  let n = 1; while(used.has('T' + String(n).padStart(2, '0'))) n++;
  const sid = 'T' + String(n).padStart(2, '0'), name = '가상학생' + n, id = newStudentId();
  await db.setIndex(uid, sid, name, id);
  const rec = newStudent({ uid, classId: null, sid, name, ...hashPw(newToken()), virtual: true });
  await db.set('students', id, rec);
  return { id, sid, name, virtual: true, classId: null, temp: false, createdAt: rec.createdAt, lastAt: rec.lastAt, sum: rec.sum };
}
async function owned(uid, id){
  const rec = id ? await db.get('students', String(id)) : null;
  return rec && rec.uid === uid ? rec : null;
}
async function ownedClass(uid, classId){
  const c = classId ? await db.get('classes', String(classId)) : null;
  return c && c.uid === uid ? { id: String(classId), ...c } : null;
}
async function endSessions(rec){ for(const s of rec.sessions || []) await db.sessDel(s); }

function settingsView(t){
  const a = (t && t.ai) || {};
  return { provider: a.provider || '', model: a.model || '', baseUrl: a.baseUrl || '', keyHint: a.keyHint || '', hasKey: !!a.keyEnc,
    ttsModel: a.ttsModel || '', sttModel: a.sttModel || '', voice: a.voice || 'ai', updatedAt: a.updatedAt || null,
    providers: PROVIDERS, secretReady: secretReady() };
}

export default handler(async (req, res) => {
  const b = await readJson(req, 1_000_000);
  const action = String(b.action || '');

  if(action === 'google'){
    if(!(await rateLimit('tlogin:' + ipOf(req), 60, 600))) return fail(res, 429, 'rate_local', '잠시 뒤 다시 시도해 주세요.');
    let p;
    try{ p = await verifyGoogle(b.idToken); }
    catch(e){ return fail(res, e.status || 401, 'google', e.status ? e.message : '구글 로그인을 확인하지 못했어요. 다시 로그인해 주세요.'); }
    return signIn(res, p);
  }
  if(action === 'dev'){
    if(!devLoginAllowed()) return fail(res, 403, 'nodev', '개발용 로그인은 내 컴퓨터(메모리 저장소)에서만 쓸 수 있어요.');
    const email = String(b.email || '').trim().toLowerCase().slice(0, 80);
    if(!/^[^@\s]+@[^@\s]+$/.test(email)) return fail(res, 400, 'input', '이메일 형식으로 적어 주세요.');
    return signIn(res, { uid: 'dev_' + email.replace(/[^a-z0-9]/g, '_'), email, name: cleanTitle(b.name, 20) || email.split('@')[0] });
  }

  const t = await teacherFromToken(b.token);
  if(!t) return fail(res, 401, 'session', '교사 로그인이 끝났어요. 다시 로그인해 주세요.');
  const uid = t.uid;

  if(action === 'check'){
    const me = await db.get('teachers', uid);
    return send(res, 200, { ok: true, teacher: { uid, email: me?.email || t.email, name: me?.name || t.name, photo: me?.photo || '' }, caps: capsOf(await teacherAI(uid).catch(() => null)) });
  }
  if(action === 'logout'){ await db.sessDel(b.token); return send(res, 200, { ok: true }); }

  if(action === 'overview'){
    const [me, classes, list, ds, legacyDone] = await Promise.all([
      db.get('teachers', uid), db.listClasses(uid), db.listStudents(uid), db.get('datasets', uid), db.get('meta', 'legacyImport')
    ]);
    const owner = isOwner(me?.email || t.email);
    if(!classes.length) classes.push(await makeClass(uid, '우리 반', 1));
    if(!list.some(v => v.virtual)) list.push(await createVirtual(uid, list));
    const canLegacy = legacyAvailable() && owner && !legacyDone;
    let legacyCount = 0;
    if(canLegacy) legacyCount = await countLegacy().catch(() => -1);
    return send(res, 200, { ok: true,
      teacher: { uid, email: me?.email || '', name: me?.name || '', photo: me?.photo || '' },
      classes, students: list, storage: storeMode(),
      settings: settingsView(me), caps: capsOf(await teacherAI(uid).catch(() => null)),
      dataset: ds ? { active: !!ds.active, note: ds.note || '', updatedAt: ds.updatedAt || null, year: ds.year || null, label: ds.label || '', schools: ds.schools || 0, sched: ds.sched || 0 } : null,
      legacy: { available: legacyAvailable() && owner, owner, ownerSet: ownerEmails().length > 0, canImport: !!canLegacy, count: legacyCount, done: legacyDone && owner ? { at: legacyDone.at, count: legacyDone.count, mine: legacyDone.uid === uid } : null }
    });
  }

  /* ---------- 반 ---------- */
  if(action === 'class-add'){
    const list = await db.listClasses(uid);
    if(list.length >= 40) return fail(res, 400, 'limit', '반은 40개까지 만들 수 있어요.');
    return send(res, 200, { ok: true, class: await makeClass(uid, b.name || `${list.length + 1}반`) });
  }
  if(['class-rename', 'class-open', 'class-code', 'class-del'].includes(action)){
    const cls = await ownedClass(uid, b.classId);
    if(!cls) return fail(res, 404, 'noclass', '반을 찾을 수 없어요.');
    if(action === 'class-rename'){ const name = cleanTitle(b.name); if(!name) return fail(res, 400, 'input', '반 이름을 적어 주세요.'); await db.merge('classes', cls.id, { name }); return send(res, 200, { ok: true }); }
    if(action === 'class-open'){ await db.merge('classes', cls.id, { open: !!b.open }); return send(res, 200, { ok: true }); }
    if(action === 'class-code'){
      let code = '';
      for(let i = 0; i < 8 && !code; i++){ const c = newCode(); if(await db.create('codes', c, { uid, classId: cls.id })) code = c; }
      await db.merge('classes', cls.id, { code });
      await db.del('codes', cls.code);
      return send(res, 200, { ok: true, code });
    }
    // class-del
    const students = (await db.listStudents(uid)).filter(s => s.classId === cls.id);
    if(students.length){
      const to = await ownedClass(uid, b.moveTo);
      if(!to || to.id === cls.id) return fail(res, 400, 'notempty', `이 반에 학생이 ${students.length}명 있어요. 옮길 반을 골라 주세요.`);
      for(const s of students) await db.merge('students', s.id, { classId: to.id });
    }
    await db.del('codes', cls.code);
    await db.del('classes', cls.id);
    return send(res, 200, { ok: true, moved: students.length });
  }

  /* ---------- 학생 ---------- */
  if(action === 'move'){
    const to = await ownedClass(uid, b.classId);
    if(!to) return fail(res, 404, 'noclass', '옮길 반을 찾을 수 없어요.');
    let n = 0;
    for(const id of (Array.isArray(b.ids) ? b.ids : []).slice(0, 500)){
      const rec = await owned(uid, id); if(!rec || rec.virtual) continue;
      await db.merge('students', String(id), { classId: to.id }); n++;
    }
    return send(res, 200, { ok: true, moved: n });
  }
  if(action === 'delete'){
    let n = 0;
    for(const id of (Array.isArray(b.ids) ? b.ids : [b.id]).filter(Boolean).slice(0, 500)){
      const rec = await owned(uid, id); if(!rec) continue;
      await endSessions(rec);
      await db.delIndex(uid, rec.sid, rec.name);
      await db.del('students', String(id)); n++;
    }
    return send(res, 200, { ok: true, deleted: n });
  }
  if(action === 'add-virtual'){
    return send(res, 200, { ok: true, student: await createVirtual(uid, await db.listStudents(uid)) });
  }

  const id = String(b.id || '');
  if(['resetpw', 'detail', 'as-student'].includes(action)){
    const rec = await owned(uid, id);
    if(!rec) return fail(res, 404, 'nostudent', '학생 정보를 찾을 수 없어요.');
    if(action === 'detail'){
      const logs = await db.getLogs(id, 2000);
      const { salt, hash, sessions, ...pub } = rec;
      return send(res, 200, { ok: true, student: { id, ...pub, sessionCount: (sessions || []).length }, summary: rec.sum || emptySummary(rec), logs });
    }
    if(action === 'as-student'){
      if(!rec.virtual) return fail(res, 403, 'notvirtual', '실제 학생 계정으로는 들어갈 수 없어요. 가상 학생을 고르세요.');
      const token = newToken();
      await db.sessSet(token, 'stu', id, STU_SESSION_SEC);
      await db.merge('students', id, { sessions: [...(rec.sessions || []), token].slice(-10), lastAt: nowIso() });
      return send(res, 200, { ok: true, token, ...(await bundle(id, rec)) });
    }
    // resetpw
    if(rec.virtual) return fail(res, 400, 'virtual', '가상 학생은 비밀번호가 없어요.');
    const pin = tempPin();
    await endSessions(rec);
    await db.merge('students', id, { ...hashPw(pin), temp: true, sessions: [], resetAt: nowIso() });
    await db.resetLimit(`lf:${uid}:${rec.sid}|${rec.name}`);
    return send(res, 200, { ok: true, temp: pin });
  }

  /* ---------- AI 설정 ---------- */
  if(action === 'settings-get') return send(res, 200, { ok: true, settings: settingsView(await db.get('teachers', uid)) });
  if(action === 'settings-save'){
    const me = await db.get('teachers', uid) || {};
    const cur = me.ai || {};
    const provider = String(b.provider || '');
    if(!PROVIDERS[provider]) return fail(res, 400, 'provider', 'AI 회사를 골라 주세요.');
    const next = { ...cur, provider,
      model: cleanTitle(b.model, 80), baseUrl: provider === 'compat' ? String(b.baseUrl || '').trim().slice(0, 300) : '',
      ttsModel: cleanTitle(b.ttsModel, 80), sttModel: cleanTitle(b.sttModel, 80), voice: b.voice === 'browser' ? 'browser' : 'ai', updatedAt: nowIso() };
    if(provider === 'compat'){
      const bad = checkBaseUrl(next.baseUrl); if(bad) return fail(res, 400, 'baseurl', bad);
      if(!next.model) return fail(res, 400, 'model', 'OpenAI 호환 주소를 쓸 때는 모델 이름을 꼭 적어 주세요.');
    }
    if(provider !== cur.provider && !b.key) return fail(res, 400, 'key', '회사를 바꾸면 그 회사의 API 키를 새로 넣어 주세요.');
    if(b.key){
      const key = String(b.key).trim();
      if(key.length < 8 || key.length > 400 || /\s/.test(key)) return fail(res, 400, 'key', 'API 키 형식이 올바르지 않아요(공백 없이 붙여 넣어 주세요).');
      next.keyEnc = seal(key); next.keyHint = hint(key);
    }
    if(b.clearKey){ delete next.keyEnc; delete next.keyHint; }
    await db.merge('teachers', uid, { ai: next });
    const me2 = await db.get('teachers', uid);
    return send(res, 200, { ok: true, settings: settingsView(me2), caps: capsOf(await teacherAI(uid).catch(() => null)) });
  }
  if(action === 'settings-test'){
    const c = await teacherAI(uid);
    if(!c) return fail(res, 400, 'nokey', '먼저 AI 회사와 API 키를 저장해 주세요.');
    if(!(await rateLimit('ttest:' + uid, 30, 3600))) return fail(res, 429, 'rate_local', '잠시 뒤 다시 시도해 주세요.');
    try{ const r = await testAI(c); return send(res, 200, { ok: true, ...r, provider: c.provider, model: c.model }); }
    catch(e){ return fail(res, e.status && e.status >= 400 ? e.status : 502, e.code || 'upstream', e.message, { provider: c.provider, model: c.model }); }
  }

  /* ---------- 이전 기록 가져오기 ---------- */
  if(action === 'legacy-import'){
    const me = await db.get('teachers', uid);
    if(!isOwner(me?.email || t.email)) return fail(res, 403, 'notowner', '이전 기록은 이 사이트를 배포한 선생님(OWNER_EMAIL)만 가져올 수 있어요.');
    if(!legacyAvailable()) return fail(res, 400, 'nolegacy', '이전 저장소(Upstash)가 연결돼 있지 않아요.');
    const cls = await ownedClass(uid, b.classId);
    if(!cls) return fail(res, 404, 'noclass', '가져올 반을 골라 주세요.');
    if(!(await db.create('meta', 'legacyImport', { uid, at: nowIso(), count: 0, running: true }))) return fail(res, 409, 'done', '이전 기록은 이미 가져왔어요.');
    let n = 0, skipped = 0;
    try{
      for(const { rec, logs } of await readLegacy()){
        const sid = cleanSid(rec.sid), name = cleanName(rec.name);
        if(!sid || !name || !rec.salt || !rec.hash){ skipped++; continue; }
        const nid = newStudentId();
        if(!(await db.claimIndex(uid, sid, name, nid))){ skipped++; continue; }   // 이미 같은 학번·이름이 있으면 건너뛰어요
        const nrec = newStudent({ uid, classId: cls.id, sid, name, salt: rec.salt, hash: rec.hash, temp: !!rec.temp, profile: cleanProfile(rec.profile) });
        Object.assign(nrec, { createdAt: rec.createdAt || nrec.createdAt, lastAt: rec.lastAt || nrec.lastAt,
          answered: Array.isArray(rec.answered) ? rec.answered.slice(-400) : [], convo: Array.isArray(rec.convo) ? rec.convo.slice(-30) : [], importedFrom: 'upstash' });
        const entries = logs.map(cleanEntry).filter(Boolean);
        nrec.sum = applyToSummary(emptySummary(nrec), entries);
        await db.set('students', nid, nrec);
        for(let i = 0; i < entries.length; i += 400) await db.addLogs(nid, entries.slice(i, i + 400));
        n++;
      }
    }finally{ await db.set('meta', 'legacyImport', { uid, at: nowIso(), count: n, skipped, classId: cls.id }); }
    return send(res, 200, { ok: true, imported: n, skipped });
  }

  /* ---------- 공문으로 고친 학교·학과·일정 ---------- */
  if(action === 'dataset-save'){
    const d = b.data && typeof b.data === 'object' ? b.data : null;
    if(!d || !Array.isArray(d.schools) || !Array.isArray(d.sched)) return fail(res, 400, 'input', '저장할 자료가 올바르지 않아요.');
    const data = cleanDataset(d);
    if(!data.schools.length) return fail(res, 400, 'input', '학교가 하나도 없어요.');
    const size = Buffer.byteLength(JSON.stringify(data));
    if(size > 800_000) return fail(res, 400, 'big', '자료가 너무 커요.');
    // Firestore는 배열 안의 배열(학과 [이름, 정원])을 저장하지 못해서 글자(JSON)로 저장해요
    await db.set('datasets', uid, { active: true, dataJson: JSON.stringify(data), year: data.year, label: data.label,
      schools: data.schools.length, sched: data.sched.length, note: cleanTitle(b.note, 200), updatedAt: nowIso() });
    return send(res, 200, { ok: true, schools: data.schools.length, sched: data.sched.length });
  }
  if(action === 'dataset-get'){
    const ds = await db.get('datasets', uid);
    let data = null; try{ data = ds && ds.dataJson ? JSON.parse(ds.dataJson) : null; }catch(e){}
    return send(res, 200, { ok: true, dataset: ds ? { active: !!ds.active, data, note: ds.note || '', updatedAt: ds.updatedAt || null } : null });
  }
  if(action === 'dataset-reset'){
    const ds = await db.get('datasets', uid);
    if(ds) await db.merge('datasets', uid, { active: false, updatedAt: nowIso() });
    return send(res, 200, { ok: true });
  }

  fail(res, 400, 'action', '알 수 없는 요청이에요.');
});

/* 학교 자료 정리: 화면에서 쓰는 형태 그대로(src/data/schools.js와 같은 구조) */
function cleanDataset(d){
  const s = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  const num = v => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n < 10000 ? Math.round(n) : null; };
  const date = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '';
  return {
    year: num(d.year) || null, label: s(d.label, 80), source: s(d.source, 200),
    schools: (d.schools || []).slice(0, 400).map(x => ({
      n: s(x.n, 40), g: s(x.g, 20), rg: s(x.rg, 30), hp: /^https?:\/\//.test(String(x.hp || '')) ? s(x.hp, 200) : '', pg: s(x.pg, 20),
      d: (Array.isArray(x.d) ? x.d : []).slice(0, 40).map(t => [s(t[0], 40), num(t[1])]).filter(t => t[0]),
      sp: (Array.isArray(x.sp) ? x.sp : []).slice(0, 10).map(t => [s(t[0], 60), s(t[1], 300)]).filter(t => t[0]),
      ev: s(x.ev, 200), tips: (Array.isArray(x.tips) ? x.tips : []).slice(0, 8).map(t => s(t, 200)).filter(Boolean)
    })).filter(x => x.n),
    sched: (d.sched || []).slice(0, 40).map(x => ({ d: date(x.d), e: date(x.e) || date(x.d), t: s(x.t, 60), s: s(x.s, 160) })).filter(x => x.d && x.t)
  };
}
