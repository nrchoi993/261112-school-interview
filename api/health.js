/* GET /api/health : 저장소·로그인·AI 연결 상태 (키 값은 절대 보내지 않아요)
   요청 헤더 X-Session이 있으면 그 사람(학생이면 그 학생의 선생님)의 AI 기능을 알려 줘요.
   배포 점검: 브라우저에서 /api/health?check=1 을 열면 환경 변수가 비었는지·틀렸는지와 Firestore 연결을 실제로 확인해 알려 줘요(비밀 값은 보여 주지 않아요). */
import { handler, send, requireSession, devLoginAllowed } from '../server/util.js';
import { storeMode } from '../server/db.js';
import { webConfig, setupDiag, fs } from '../server/firebase.js';
import { capsOf, teacherAI } from '../server/ai.js';
import { secretReady } from '../server/secret.js';

export default handler(async (req, res) => {
  let caps = capsOf(null), who = null;
  try{
    const s = req.headers['x-session'] ? await requireSession(req) : null;
    if(s){ who = s.who; caps = capsOf(await teacherAI(s.uid)); }
  }catch(e){ /* 저장소가 없으면 기본값 */ }
  const setup = setupDiag();
  let firestore = null;
  if(/[?&]check=1/.test(req.url || '') && storeMode() === 'firestore'){
    // 실제로 한 번 읽어 봐요: 데이터베이스를 안 만들었거나 권한이 없으면 여기서 드러나요
    try{
      await Promise.race([fs().collection('meta').doc('ping').get(), new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('10초 안에 응답이 없어요'), { code:'timeout' })), 10000))]);
      firestore = 'ok';
    }catch(e){
      const c = String(e.code || ''), m = String(e.message || '');
      firestore = /NOT_FOUND|^5$/.test(c) || /NOT_FOUND|does not exist/i.test(m) ? 'Firestore 데이터베이스가 아직 없어요. Firebase 콘솔 → Firestore Database → 데이터베이스 만들기(기본 이름 (default))를 해 주세요.'
        : /PERMISSION_DENIED|^7$/.test(c) || /PERMISSION_DENIED|permission/i.test(m) ? '서비스 계정에 Firestore 권한이 없어요. 같은 프로젝트에서 받은 키인지 확인하세요.'
        : /UNAUTHENTICATED|^16$|invalid_grant|private key/i.test(c + ' ' + m) ? '서비스 계정 키가 잘못됐거나 지워졌어요. Firebase 콘솔에서 새 비공개 키를 다시 만들어 넣어 주세요.'
        : 'Firestore 연결 실패: ' + m.slice(0, 160);
    }
  }
  send(res, 200, {
    setup, ...(firestore ? { firestore } : {}),
    ok: true,
    storage: storeMode(),                 // firestore | memory(로컬 개발) | none(배포됐지만 Firebase 미연결)
    firebase: webConfig(),                // 교사 구글 로그인용 공개 설정(없으면 null)
    devLogin: devLoginAllowed(),
    secret: secretReady(),
    who, ai: caps.text, caps,
    model: caps.model || '',
    tts: { enabled: caps.tts }, stt: { enabled: caps.stt, wav: !!caps.sttWav }
  });
}, { methods: ['GET'] });
