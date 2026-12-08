/* GET /api/health : 저장소·로그인·AI 연결 상태 (키 값은 절대 보내지 않아요)
   요청 헤더 X-Session이 있으면 그 사람(학생이면 그 학생의 선생님)의 AI 기능을 알려 줘요. */
import { handler, send, requireSession, devLoginAllowed } from '../server/util.js';
import { storeMode } from '../server/db.js';
import { webConfig } from '../server/firebase.js';
import { capsOf, teacherAI } from '../server/ai.js';
import { secretReady } from '../server/secret.js';

export default handler(async (req, res) => {
  let caps = capsOf(null), who = null;
  try{
    const s = req.headers['x-session'] ? await requireSession(req) : null;
    if(s){ who = s.who; caps = capsOf(await teacherAI(s.uid)); }
  }catch(e){ /* 저장소가 없으면 기본값 */ }
  send(res, 200, {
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
