/* =========================================================
   저장소: Firestore(배포) 또는 메모리(내 컴퓨터에서 개발할 때)
   - Vercel에 FIREBASE_SERVICE_ACCOUNT가 있으면 Firestore를 써요.
   - 없으면: 내 컴퓨터(npm run dev)에서는 메모리 저장소(서버를 끄면 사라짐), 배포된 서버(Vercel·Netlify)에서는 '저장소 없음'.

   Firestore 컬렉션(모두 서버만 읽고 써요)
     teachers/{uid}            교사: email, name, photo, createdAt, lastAt, ai{provider, model, keyEnc, keyHint, ...}
     classes/{classId}         반: uid(담당 교사), name, code(초대 코드), open(새 학생 받기), createdAt, order
     codes/{code}              초대 코드 → { uid, classId }
     students/{id}             학생: uid, classId, sid, name, salt, hash, temp, virtual, profile, answered, convo,
                               sessions, sum(대시보드 요약), createdAt, lastAt
     students/{id}/logs/{auto} 활동 기록(답변·평가, 코치 대화, 실전 면접)
     sidx/{uid}__{학번|이름}   같은 교사 안에서 학번·이름으로 학생 찾기 → { id }
     sessions/{token}          로그인 세션 { kind:'stu'|'tea', ref, exp }  (exp가 지나면 무효)
     limits/{key}              요청 횟수 제한 { n, exp }
     datasets/{uid}            교사가 공문으로 고친 학교·학과·일정 자료
     meta/{key}                사이트 전체 정보(처음 가입한 교사, 이전 기록 가져오기 여부)
   ========================================================= */
import { firebaseReady, fs } from './firebase.js';
import { isLocalDev } from './env.js';

export function storeMode(){
  if(firebaseReady()) return 'firestore';
  return isLocalDev() ? 'memory' : 'none';
}
const nostore = () => Object.assign(new Error('저장소가 연결되지 않았어요.'), { code:'nostore' });
const now = () => Date.now();
const idxId = (uid, sid, name) => `${uid}__${sid}|${name}`.replace(/\//g, '_').slice(0, 1400);

/* ---------- 메모리 저장소 ---------- */
const M = globalThis.__ivMem || (globalThis.__ivMem = { col:new Map(), logs:new Map(), seq:0 });
const C = name => { if(!M.col.has(name)) M.col.set(name, new Map()); return M.col.get(name); };
const clone = v => v == null ? v : JSON.parse(JSON.stringify(v));

const mem = {
  async get(col, id){ return clone(C(col).get(id) || null); },
  async set(col, id, data){ C(col).set(id, clone(data)); },
  async merge(col, id, data){ C(col).set(id, { ...(C(col).get(id) || {}), ...clone(data) }); },
  async del(col, id){ C(col).delete(id); if(col === 'students') M.logs.delete(id); },
  async where(col, field, val, select){
    const out = [];
    for(const [id, v] of C(col)) if(v && v[field] === val) out.push({ id, ...(select ? Object.fromEntries(select.map(k => [k, clone(v[k])])) : clone(v)) });
    return out;
  },
  async count(col){ return C(col).size; },
  async update(col, id, fn){
    const cur = clone(C(col).get(id) || null);
    const next = await fn(cur);
    if(next === undefined) return cur;
    if(next === null) C(col).delete(id); else C(col).set(id, clone(next));
    return next;
  },
  async create(col, id, data){ if(C(col).has(id)) return false; C(col).set(id, clone(data)); return true; },
  async addLogs(id, entries){
    const l = M.logs.get(id) || [];
    for(const e of entries) l.push({ ...clone(e), _ts: now() * 1000 + (M.seq++ % 1000) });
    M.logs.set(id, l.slice(-5000));
  },
  async getLogs(id, limit){ const l = M.logs.get(id) || []; return clone(l.slice(-limit)).map(({ _ts, ...e }) => e); },
  async incr(key, ttlSec){
    const L = C('limits'), cur = L.get(key);
    if(!cur || cur.exp <= now()){ L.set(key, { n:1, exp: now() + ttlSec * 1000 }); return { n:1, exp: now() + ttlSec * 1000 }; }
    cur.n++; return { ...cur };
  }
};

/* ---------- Firestore ---------- */
const fire = {
  async get(col, id){ const s = await fs().collection(col).doc(id).get(); return s.exists ? s.data() : null; },
  async set(col, id, data){ await fs().collection(col).doc(id).set(data); },
  async merge(col, id, data){ await fs().collection(col).doc(id).set(data, { merge:true }); },
  async del(col, id){
    if(col === 'students'){
      const ref = fs().collection('students').doc(id);
      // 하위 기록(logs)까지 지워요(500개씩)
      for(;;){
        const snap = await ref.collection('logs').limit(400).get();
        if(snap.empty) break;
        const b = fs().batch(); snap.docs.forEach(d => b.delete(d.ref)); await b.commit();
      }
      await ref.delete(); return;
    }
    await fs().collection(col).doc(id).delete();
  },
  async where(col, field, val, select){
    let q = fs().collection(col).where(field, '==', val);
    if(select) q = q.select(...select);
    const snap = await q.get();
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  },
  async count(col){ const s = await fs().collection(col).count().get(); return s.data().count; },
  async update(col, id, fn){
    const ref = fs().collection(col).doc(id);
    return fs().runTransaction(async tx => {
      const s = await tx.get(ref);
      const next = await fn(s.exists ? s.data() : null);
      if(next === undefined) return s.exists ? s.data() : null;
      if(next === null) tx.delete(ref); else tx.set(ref, next);
      return next;
    });
  },
  async create(col, id, data){
    try{ await fs().collection(col).doc(id).create(data); return true; }
    catch(e){ if(e.code === 6 || /already exists/i.test(e.message)) return false; throw e; }
  },
  async addLogs(id, entries){
    const ref = fs().collection('students').doc(id).collection('logs');
    const b = fs().batch(); const base = now() * 1000;
    entries.forEach((e, i) => b.set(ref.doc(), { ...e, _ts: base + i }));
    await b.commit();
  },
  async getLogs(id, limit){
    const snap = await fs().collection('students').doc(id).collection('logs').orderBy('_ts', 'desc').limit(limit).get();
    return snap.docs.map(d => { const { _ts, ...e } = d.data(); return e; }).reverse();
  },
  async incr(key, ttlSec){
    const ref = fs().collection('limits').doc(key.replace(/\//g, '_'));
    return fs().runTransaction(async tx => {
      const s = await tx.get(ref); const cur = s.exists ? s.data() : null;
      const next = !cur || cur.exp <= now() ? { n:1, exp: now() + ttlSec * 1000 } : { n: cur.n + 1, exp: cur.exp };
      tx.set(ref, next); return next;
    });
  }
};

function B(){
  const m = storeMode();
  if(m === 'firestore') return fire;
  if(m === 'memory') return mem;
  throw nostore();
}

/* =========================================================
   쓰기 쉬운 함수들
   ========================================================= */
export const db = {
  /* 공통 */
  get: (col, id) => B().get(col, id),
  set: (col, id, v) => B().set(col, id, v),
  merge: (col, id, v) => B().merge(col, id, v),
  del: (col, id) => B().del(col, id),
  where: (col, f, v, sel) => B().where(col, f, v, sel),
  count: col => B().count(col),
  update: (col, id, fn) => B().update(col, id, fn),
  create: (col, id, v) => B().create(col, id, v),

  /* 세션: 만료 시각(exp)이 지나면 없는 것으로 봐요 */
  async sessGet(token, kind){
    if(!token || typeof token !== 'string' || token.length > 80 || /[/]/.test(token)) return null;
    const s = await B().get('sessions', token);
    if(!s || s.kind !== kind) return null;
    if(s.exp <= now()){ B().del('sessions', token).catch(() => {}); return null; }
    return s;
  },
  sessSet: (token, kind, ref, ttlSec, extra) => B().set('sessions', token, { kind, ref, exp: now() + ttlSec * 1000, at: new Date().toISOString(), ...(extra || {}) }),
  sessDel: token => token && !/[/]/.test(token) ? B().del('sessions', token) : null,

  /* 요청 횟수 제한 */
  async incr(key, ttlSec){ return (await B().incr(key, ttlSec)).n; },
  async limitInfo(key){ const s = await B().get('limits', key.replace(/\//g, '_')); return s && s.exp > now() ? { n: s.n, left: Math.ceil((s.exp - now()) / 1000) } : { n:0, left:0 }; },
  resetLimit: key => B().del('limits', key.replace(/\//g, '_')),

  /* 학생 찾기(같은 교사 안에서 학번·이름) */
  async findStudent(uid, sid, name){ const x = await B().get('sidx', idxId(uid, sid, name)); return x ? x.id : null; },
  setIndex: (uid, sid, name, id) => B().set('sidx', idxId(uid, sid, name), { id, uid }),
  delIndex: (uid, sid, name) => B().del('sidx', idxId(uid, sid, name)),
  claimIndex: (uid, sid, name, id) => B().create('sidx', idxId(uid, sid, name), { id, uid }),

  /* 기록 */
  addLogs: (id, entries) => entries.length ? B().addLogs(id, entries) : null,
  getLogs: (id, limit = 400) => B().getLogs(id, limit),

  /* 교사의 학생 목록(대시보드용, 무거운 필드는 빼고) */
  listStudents: uid => B().where('students', 'uid', uid, ['sid', 'name', 'classId', 'virtual', 'temp', 'createdAt', 'lastAt', 'sum']),
  listClasses: async uid => (await B().where('classes', 'uid', uid)).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.createdAt).localeCompare(String(b.createdAt)))
};
