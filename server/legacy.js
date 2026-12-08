/* 이전 버전(교사 비밀번호 00000000 버전)의 학생 기록 읽기 — Upstash Redis
   예전에는 학생 기록을 Upstash Redis에 저장했어요. Vercel 프로젝트에 Upstash가 아직 연결돼 있으면
   (KV_REST_API_URL / KV_REST_API_TOKEN 또는 UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN),
   처음 가입한 교사가 '설정 → 이전 기록 가져오기'로 자기 반에 한 번 옮길 수 있어요. 읽기만 하고 지우지 않아요.
   예전 키: iv:students(요약 해시), iv:stu:<학번|이름>(학생), iv:log:<학번|이름>(기록 목록) */
const PREFIX = 'iv:';

function conf(){
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
  return url && token ? { url: url.replace(/\/+$/, ''), token } : null;
}
export const legacyAvailable = () => !!conf();

async function redis(cmd){
  const c = conf();
  const r = await fetch(c.url, { method:'POST', headers:{ Authorization:`Bearer ${c.token}`, 'Content-Type':'application/json' }, body: JSON.stringify(cmd) });
  const j = await r.json().catch(() => null);
  if(!r.ok || !j || j.error) throw new Error('Upstash 오류: ' + (j && j.error || r.status));
  return j.result;
}
const parse = s => { try{ return JSON.parse(s); }catch(e){ return null; } };

/* 예전 학생 목록(가상 학생 제외): [{ rec, logs }] */
export async function readLegacy(){
  if(!conf()) return [];
  const flat = await redis(['HGETALL', PREFIX + 'students']) || [];
  const ids = [];
  if(Array.isArray(flat)) for(let i = 0; i < flat.length; i += 2) ids.push(flat[i]);
  else ids.push(...Object.keys(flat));
  const out = [];
  for(const id of ids){
    const rec = parse(await redis(['GET', PREFIX + 'stu:' + id]));
    if(!rec || rec.virtual) continue;
    const logs = (await redis(['LRANGE', PREFIX + 'log:' + id, 0, -1]) || []).map(parse).filter(Boolean);
    out.push({ rec, logs });
  }
  return out;
}
export async function countLegacy(){
  if(!conf()) return 0;
  const flat = await redis(['HGETALL', PREFIX + 'students']) || [];
  const vals = Array.isArray(flat) ? flat.filter((_, i) => i % 2) : Object.values(flat);
  return vals.map(parse).filter(v => v && !v.virtual).length;
}
