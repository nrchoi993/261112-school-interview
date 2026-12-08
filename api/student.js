/* POST /api/student : 학생 입장·기록 저장
   학생은 구글 계정 없이 '선생님이 보낸 초대 링크(또는 초대 코드) + 학번·이름·비밀번호'로 들어와요.
   action
     class     {code}                         → 초대 코드가 어느 선생님·반인지 {class:{name, teacher, open}}
     login     {code, sid, name, pw}          → 처음이면 {code:'new'}, 맞으면 {token, state, logs, dataset}
     register  {code, sid, name, pw, profile} → 새 학생 만들기(반이 '새 학생 받기' 상태일 때만)
     me        {token}                        → 같은 브라우저 자동 로그인
     save      {token, profile?, answered?, convo?}
     log       {token, entries:[...]}         → 활동 기록 추가(답변·평가, 대화, 실전 면접)
     changepw  {token, cur?, pw}              → 임시 비밀번호(교사 초기화)일 때는 cur 없이 바꿀 수 있어요
     logout    {token}
   같은 선생님의 다른 반으로 옮겨진 학생도, 그 선생님의 어느 초대 링크로든 같은 학번·이름·비밀번호로 들어올 수 있어요. */
import { handler, send, fail, readJson, hashPw, checkPw, newToken, rateLimit, ipOf, studentFromToken, STU_SESSION_SEC } from '../server/util.js';
import { db } from '../server/db.js';
import { cleanSid, cleanName, newStudent, newStudentId, cleanProfile, cleanConvo, cleanEntry, applyToSummary, emptySummary } from '../server/records.js';
import { bundle } from '../server/bundle.js';

const MAX_FAILS = 10, LOCK_SEC = 300;
const pwOk = pw => typeof pw === 'string' && pw.length >= 4 && pw.length <= 32 && !/\s/.test(pw);
const normCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);

async function classOf(code){
  code = normCode(code);
  if(!code) return null;
  const c = await db.get('codes', code);
  if(!c) return null;
  const cls = await db.get('classes', c.classId);
  if(!cls || cls.uid !== c.uid || cls.code !== code) return null;
  return { id: c.classId, ...cls };
}
async function openSession(id){
  const token = newToken();
  await db.sessSet(token, 'stu', id, STU_SESSION_SEC);
  await db.update('students', id, rec => {
    if(!rec) return undefined;
    rec.sessions = [...(rec.sessions || []), token].slice(-10);
    rec.lastAt = new Date().toISOString();
    return rec;
  });
  return token;
}

export default handler(async (req, res) => {
  const b = await readJson(req);
  const action = String(b.action || '');

  if(action === 'class'){
    if(!(await rateLimit('cls:' + ipOf(req), 120, 3600))) return fail(res, 429, 'rate_local', '잠시 뒤 다시 시도해 주세요.');
    const cls = await classOf(b.code);
    if(!cls) return fail(res, 404, 'nocode', '초대 코드를 찾을 수 없어요. 선생님께 받은 링크나 코드를 다시 확인해 주세요.');
    const t = await db.get('teachers', cls.uid);
    return send(res, 200, { ok: true, class: { name: cls.name, teacher: t ? t.name : '', open: cls.open !== false, code: cls.code } });
  }

  if(action === 'login' || action === 'register'){
    const sid = cleanSid(b.sid), name = cleanName(b.name);
    if(!sid || !name) return fail(res, 400, 'input', '학번과 이름을 모두 적어 주세요.');
    if(!pwOk(b.pw)) return fail(res, 400, 'pwrule', '비밀번호는 공백 없이 4~32자로 정해 주세요.');
    const cls = await classOf(b.code);
    if(!cls) return fail(res, 400, 'needcode', '선생님께 받은 초대 링크로 들어오거나, 초대 코드를 입력해 주세요.');
    const lockKey = `lf:${cls.uid}:${sid}|${name}`;
    const lk = await db.limitInfo(lockKey);
    if(lk.n >= MAX_FAILS) return fail(res, 429, 'locked', `비밀번호를 여러 번 틀렸어요. ${Math.max(1, Math.ceil(lk.left / 60))}분 뒤에 다시 시도하거나 선생님께 비밀번호 초기화를 부탁하세요.`);
    const id = await db.findStudent(cls.uid, sid, name);
    const rec = id ? await db.get('students', id) : null;

    if(action === 'login'){
      if(!rec) return send(res, 200, { ok: false, code: 'new', message: '처음 들어오는 학생이에요.', open: cls.open !== false });
      if(rec.virtual) return fail(res, 403, 'virtual', '가상 학생은 교사 화면의 ‘학생 화면으로 보기’로만 들어올 수 있어요.');
      if(!checkPw(b.pw, rec)){
        const n = await db.incr(lockKey, LOCK_SEC);
        return fail(res, 401, 'badpw', `비밀번호가 맞지 않아요. (${n}/${MAX_FAILS})`, { left: Math.max(0, MAX_FAILS - n) });
      }
      await db.resetLimit(lockKey);
      const token = await openSession(id);
      return send(res, 200, { ok: true, token, ...(await bundle(id, await db.get('students', id))) });
    }

    // register
    if(rec) return fail(res, 409, 'exists', '이미 있는 학생이에요. 비밀번호를 입력해 로그인하세요.');
    if(cls.open === false) return fail(res, 403, 'closed', '이 반은 지금 새 학생을 받지 않아요. 선생님께 문의해 주세요.');
    if(!(await rateLimit('reg:' + ipOf(req), 60, 3600))) return fail(res, 429, 'rate_local', '새 계정을 너무 많이 만들었어요. 잠시 뒤 다시 시도하세요.');
    const nid = newStudentId();
    if(!(await db.claimIndex(cls.uid, sid, name, nid))) return fail(res, 409, 'exists', '이미 있는 학생이에요. 비밀번호를 입력해 로그인하세요.');
    const nrec = newStudent({ uid: cls.uid, classId: cls.id, sid, name, ...hashPw(b.pw), profile: cleanProfile(b.profile) });
    await db.set('students', nid, nrec);
    const token = await openSession(nid);
    return send(res, 200, { ok: true, token, created: true, ...(await bundle(nid, await db.get('students', nid))) });
  }

  // ---------- 아래는 로그인이 필요해요 ----------
  const id = await studentFromToken(b.token);
  if(!id) return fail(res, 401, 'session', '로그인이 끝났어요. 다시 로그인해 주세요.');
  const rec = await db.get('students', id);
  if(!rec){ await db.sessDel(b.token); return fail(res, 401, 'session', '학생 정보를 찾을 수 없어요. 다시 로그인해 주세요.'); }
  const nowIso = () => new Date().toISOString();

  if(action === 'me'){
    await db.merge('students', id, { lastAt: nowIso() });
    return send(res, 200, { ok: true, ...(await bundle(id, rec)) });
  }

  if(action === 'save'){
    await db.update('students', id, r => {
      if(!r) return undefined;
      if(b.profile){ r.profile = cleanProfile(b.profile); r.sum = { ...(r.sum || emptySummary(r)), school: r.profile?.schoolName || '', dept: r.profile?.dept || '' }; }
      if(Array.isArray(b.answered)) r.answered = b.answered.slice(-400).map(x => String(x).slice(0, 30));
      if(Array.isArray(b.convo)) r.convo = cleanConvo(b.convo);
      r.lastAt = nowIso();
      return r;
    });
    return send(res, 200, { ok: true });
  }

  if(action === 'log'){
    const entries = (Array.isArray(b.entries) ? b.entries.slice(0, 30) : []).map(cleanEntry).filter(Boolean);
    if(!entries.length) return send(res, 200, { ok: true, added: 0 });
    await db.addLogs(id, entries);
    await db.update('students', id, r => {
      if(!r) return undefined;
      r.sum = applyToSummary(r.sum || emptySummary(r), entries);
      r.lastAt = nowIso();
      return r;
    });
    return send(res, 200, { ok: true, added: entries.length });
  }

  if(action === 'changepw'){
    if(!rec.temp && !checkPw(b.cur, rec)) return fail(res, 401, 'badpw', '지금 비밀번호가 맞지 않아요.');
    if(!pwOk(b.pw)) return fail(res, 400, 'pwrule', '비밀번호는 공백 없이 4~32자로 정해 주세요.');
    await db.merge('students', id, { ...hashPw(b.pw), temp: false, pwAt: nowIso() });
    return send(res, 200, { ok: true });
  }

  if(action === 'logout'){
    await db.update('students', id, r => r ? { ...r, sessions: (r.sessions || []).filter(t => t !== b.token) } : undefined);
    await db.sessDel(b.token);
    return send(res, 200, { ok: true });
  }

  fail(res, 400, 'action', '알 수 없는 요청이에요.');
});
