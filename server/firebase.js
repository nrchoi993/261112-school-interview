/* Firebase 연결 (서버 전용)
   - Firestore: 반·학생·기록을 저장해요. 브라우저는 Firestore에 직접 접근하지 않고, 꼭 이 서버 함수를 거쳐요.
     (그래서 Firestore 보안 규칙은 '모두 막기'로 두면 돼요. README 참고)
   - Firebase Authentication: 교사가 구글로 로그인했는지 서버에서 확인해요(ID 토큰 검증).

   필요한 Vercel 환경 변수
     FIREBASE_SERVICE_ACCOUNT  서비스 계정 키(JSON 파일 내용 그대로, 또는 base64로 바꾼 값)
     FIREBASE_WEB_CONFIG       웹 앱 설정(JSON). Firebase 콘솔 → 프로젝트 설정 → 내 앱 → SDK 설정 및 구성의 firebaseConfig
                               예) {"apiKey":"...","authDomain":"xxx.firebaseapp.com","projectId":"xxx","appId":"..."}
   웹 앱 설정 값은 공개돼도 되는 값이에요(브라우저가 구글 로그인 창을 띄울 때 써요). 서비스 계정 키는 절대 공개하면 안 돼요. */
/* firebase-admin은 '불러오다 실패해도 서버 함수 전체가 죽지 않게' 따로 불러요.
   (예: Vercel의 Node 버전이 맞지 않을 때) 실패하면 /api/health?check=1 에 이유가 나와요. */
let A = null, LOAD_ERR = '';
try{
  const [app, firestore, auth] = await Promise.all([import('firebase-admin/app'), import('firebase-admin/firestore'), import('firebase-admin/auth')]);
  A = { initializeApp: app.initializeApp, cert: app.cert, getApps: app.getApps, getFirestore: firestore.getFirestore, getAuth: auth.getAuth };
}catch(e){ LOAD_ERR = String(e && e.message || e).slice(0, 300); console.error('[firebase-admin 불러오기 실패]', e); }
const need = () => { if(!A) throw Object.assign(new Error('Firebase 서버 도구를 불러오지 못했어요: ' + LOAD_ERR), { code:'nostore' }); return A; };

/* 환경 변수 값 읽기: 붙여 넣을 때 흔한 실수(앞뒤 따옴표, 따옴표로 한 번 더 감싼 JSON, base64)를 너그럽게 받아요 */
function looseJson(raw){
  let t = String(raw || '').trim();
  if(!t) return { empty:true };
  try{ const v = JSON.parse(t); if(v && typeof v === 'object') return { value: v }; if(typeof v === 'string') t = v.trim(); }catch(e){}   // 바로 읽히면 그대로(문자열로 한 번 더 감싼 JSON도)
  if(/^['"`]/.test(t) && t[t.length - 1] === t[0] && !t.startsWith('{')) t = t.slice(1, -1).trim();   // 'xxx' "xxx"
  if(!t.startsWith('{') && /^[A-Za-z0-9+/=\s]+$/.test(t)){ try{ t = Buffer.from(t, 'base64').toString('utf8').trim(); }catch(e){} }
  // const firebaseConfig = { apiKey: "..." }; 처럼 자바스크립트 그대로 붙여 넣은 경우
  const m = t.match(/\{[\s\S]*\}/); if(m) t = m[0];
  for(let i = 0; i < 2; i++){
    try{ const v = JSON.parse(t); if(typeof v === 'string'){ t = v; continue; } return { value: v }; }
    catch(e){
      const js = t.replace(/\/\/[^\n]*/g, '').replace(/([{,]\s*)([A-Za-z_$][\w$]*)\s*:/g, '$1"$2":').replace(/'([^'\\]*)'/g, '"$1"').replace(/,\s*}/g, '}');
      try{ return { value: JSON.parse(js) }; }catch(e2){ return { error:'JSON 형식이 아니에요' }; }
    }
  }
  return { error:'JSON 형식이 아니에요' };
}
const DIAG = { sa:'missing', web:'missing' };
function serviceAccount(){
  const r = looseJson(process.env.FIREBASE_SERVICE_ACCOUNT);
  if(r.empty){ DIAG.sa = 'missing'; return null; }
  if(r.error){ DIAG.sa = 'invalid: ' + r.error; return null; }
  const sa = r.value;
  if(sa.private_key) sa.private_key = String(sa.private_key).replace(/\\n/g, '\n');   // 줄바꿈이 \n 글자로 들어간 경우
  if(sa.apiKey && !sa.private_key){ DIAG.sa = 'invalid: 웹 앱 설정(firebaseConfig)을 넣은 것 같아요. 서비스 계정 비공개 키(JSON 파일 내용)를 넣어야 해요'; return null; }
  if(sa.type && sa.type !== 'service_account'){ DIAG.sa = 'invalid: 서비스 계정 키가 아니에요(웹 앱 설정을 넣은 것 같아요)'; return null; }
  if(!sa.client_email || !sa.private_key || !sa.project_id){ DIAG.sa = 'invalid: client_email·private_key·project_id 중 빠진 것이 있어요'; return null; }
  DIAG.sa = 'ok';
  return sa;
}
/* 배포 점검용: 비밀 값은 빼고, 무엇이 비었는지·틀렸는지만 알려 줘요 */
export function setupDiag(){
  const sa = serviceAccount(); webConfig();
  return { serviceAccount: DIAG.sa, webConfig: DIAG.web, projectId: sa ? sa.project_id : '',
    webProjectId: (webConfig() || {}).projectId || '', appSecret: String(process.env.APP_SECRET || '').length >= 32 ? 'ok' : (process.env.APP_SECRET ? 'invalid: 32자보다 짧아요' : 'missing'),
    ownerEmail: process.env.OWNER_EMAIL ? 'ok' : 'missing',
    firebaseAdmin: A ? 'ok' : 'error: ' + LOAD_ERR, node: process.version };
}

export function firebaseReady(){ return !!(globalThis.__ivTestFirestore || (A && serviceAccount())); }   // __ivTestFirestore: 자동 테스트용 가짜 저장소

let APP = null;
export function app(){
  if(APP) return APP;
  const sa = serviceAccount();
  if(!sa) throw Object.assign(new Error('Firebase 서비스 계정(FIREBASE_SERVICE_ACCOUNT)이 설정되지 않았어요.'), { code:'nostore' });
  const { getApps, initializeApp, cert } = need();
  APP = getApps()[0] || initializeApp({ credential: cert(sa), projectId: sa.project_id });
  return APP;
}
let FS = null;
export function fs(){
  if(globalThis.__ivTestFirestore) return globalThis.__ivTestFirestore;
  if(FS) return FS;
  FS = need().getFirestore(app());
  try{ FS.settings({ ignoreUndefinedProperties: true }); }catch(e){}
  return FS;
}

/* 구글 로그인 확인: 브라우저가 보낸 ID 토큰이 우리 Firebase 프로젝트에서 발급된 진짜인지 검사해요 */
export async function verifyGoogle(idToken){
  if(globalThis.__ivTestVerify) return globalThis.__ivTestVerify(idToken);   // 자동 테스트용
  const d = await need().getAuth(app()).verifyIdToken(String(idToken || ''), true);
  const provider = d.firebase && d.firebase.sign_in_provider;
  if(provider !== 'google.com') throw Object.assign(new Error('구글 계정으로만 교사 로그인할 수 있어요.'), { status:403 });
  if(!d.email || d.email_verified === false) throw Object.assign(new Error('이메일이 확인된 구글 계정이 필요해요.'), { status:403 });
  return { uid: d.uid, email: d.email, name: d.name || d.email.split('@')[0], photo: d.picture || '' };
}

/* 브라우저용 Firebase 설정(공개 값) */
export function webConfig(){
  const r = looseJson(process.env.FIREBASE_WEB_CONFIG);
  if(!r.empty && !r.error){
    const c = r.value;
    if(c.apiKey && c.projectId){ DIAG.web = 'ok'; return { apiKey:c.apiKey, authDomain:c.authDomain || `${c.projectId}.firebaseapp.com`, projectId:c.projectId, appId:c.appId || '' }; }
    DIAG.web = c.type === 'service_account' ? 'invalid: 서비스 계정 키를 넣은 것 같아요(웹 앱 설정 firebaseConfig를 넣어야 해요)' : 'invalid: apiKey·projectId가 없어요';
  } else DIAG.web = r.empty ? 'missing' : 'invalid: ' + r.error;
  const apiKey = process.env.FIREBASE_API_KEY, projectId = process.env.FIREBASE_PROJECT_ID;
  if(apiKey && projectId){ DIAG.web = 'ok'; return { apiKey, authDomain: process.env.FIREBASE_AUTH_DOMAIN || `${projectId}.firebaseapp.com`, projectId, appId: process.env.FIREBASE_APP_ID || '' }; }
  return null;
}
