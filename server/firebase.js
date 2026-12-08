/* Firebase 연결 (서버 전용)
   - Firestore: 반·학생·기록을 저장해요. 브라우저는 Firestore에 직접 접근하지 않고, 꼭 이 서버 함수를 거쳐요.
     (그래서 Firestore 보안 규칙은 '모두 막기'로 두면 돼요. README 참고)
   - Firebase Authentication: 교사가 구글로 로그인했는지 서버에서 확인해요(ID 토큰 검증).

   필요한 Vercel 환경 변수
     FIREBASE_SERVICE_ACCOUNT  서비스 계정 키(JSON 파일 내용 그대로, 또는 base64로 바꾼 값)
     FIREBASE_WEB_CONFIG       웹 앱 설정(JSON). Firebase 콘솔 → 프로젝트 설정 → 내 앱 → SDK 설정 및 구성의 firebaseConfig
                               예) {"apiKey":"...","authDomain":"xxx.firebaseapp.com","projectId":"xxx","appId":"..."}
   웹 앱 설정 값은 공개돼도 되는 값이에요(브라우저가 구글 로그인 창을 띄울 때 써요). 서비스 계정 키는 절대 공개하면 안 돼요. */
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

function serviceAccount(){
  const raw = String(process.env.FIREBASE_SERVICE_ACCOUNT || '').trim();
  if(!raw) return null;
  try{
    const txt = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    const sa = JSON.parse(txt);
    if(sa.private_key) sa.private_key = String(sa.private_key).replace(/\\n/g, '\n');   // 줄바꿈이 \n 글자로 들어간 경우
    return sa.client_email && sa.private_key ? sa : null;
  }catch(e){ return null; }
}

export function firebaseReady(){ return !!(globalThis.__ivTestFirestore || serviceAccount()); }   // __ivTestFirestore: 자동 테스트용 가짜 저장소

let APP = null;
export function app(){
  if(APP) return APP;
  const sa = serviceAccount();
  if(!sa) throw Object.assign(new Error('Firebase 서비스 계정(FIREBASE_SERVICE_ACCOUNT)이 설정되지 않았어요.'), { code:'nostore' });
  APP = getApps()[0] || initializeApp({ credential: cert(sa), projectId: sa.project_id });
  return APP;
}
let FS = null;
export function fs(){
  if(globalThis.__ivTestFirestore) return globalThis.__ivTestFirestore;
  if(FS) return FS;
  FS = getFirestore(app());
  try{ FS.settings({ ignoreUndefinedProperties: true }); }catch(e){}
  return FS;
}

/* 구글 로그인 확인: 브라우저가 보낸 ID 토큰이 우리 Firebase 프로젝트에서 발급된 진짜인지 검사해요 */
export async function verifyGoogle(idToken){
  if(globalThis.__ivTestVerify) return globalThis.__ivTestVerify(idToken);   // 자동 테스트용
  const d = await getAuth(app()).verifyIdToken(String(idToken || ''), true);
  const provider = d.firebase && d.firebase.sign_in_provider;
  if(provider !== 'google.com') throw Object.assign(new Error('구글 계정으로만 교사 로그인할 수 있어요.'), { status:403 });
  if(!d.email || d.email_verified === false) throw Object.assign(new Error('이메일이 확인된 구글 계정이 필요해요.'), { status:403 });
  return { uid: d.uid, email: d.email, name: d.name || d.email.split('@')[0], photo: d.picture || '' };
}

/* 브라우저용 Firebase 설정(공개 값) */
export function webConfig(){
  const raw = String(process.env.FIREBASE_WEB_CONFIG || '').trim();
  if(raw){
    try{
      const c = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
      if(c.apiKey && c.projectId) return { apiKey:c.apiKey, authDomain:c.authDomain || `${c.projectId}.firebaseapp.com`, projectId:c.projectId, appId:c.appId || '' };
    }catch(e){}
  }
  const apiKey = process.env.FIREBASE_API_KEY, projectId = process.env.FIREBASE_PROJECT_ID || (serviceAccount() || {}).project_id;
  if(apiKey && projectId) return { apiKey, authDomain: process.env.FIREBASE_AUTH_DOMAIN || `${projectId}.firebaseapp.com`, projectId, appId: process.env.FIREBASE_APP_ID || '' };
  return null;
}
