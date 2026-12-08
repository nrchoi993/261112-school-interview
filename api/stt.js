/* POST /api/stt : 녹음한 답변 받아쓰기 (교사가 고른 회사: OpenAI 또는 Gemini)
   body: { audio: base64, mime, question }  →  { text }
   영상은 보내지 않고 소리만 보내요. Vercel 요청 크기 한도(4.5MB) 안에서 쓰도록 브라우저가 3.2MB까지만 보내요. */
import { handler, send, fail, readJson, requireSession, rateLimit } from '../server/util.js';
import { teacherAI, stt } from '../server/ai.js';

export default handler(async (req, res) => {
  const who = await requireSession(req);
  if(!who) return fail(res, 401, 'session', '로그인이 필요해요.');
  const c = await teacherAI(who.uid);
  if(!c) return fail(res, 503, 'nokey', '서버 받아쓰기를 쓸 수 없어요.');
  if(!(await rateLimit('stt:' + who.id, 80, 3600))) return fail(res, 429, 'rate_local', '받아쓰기 요청을 너무 많이 보냈어요.');
  const b = await readJson(req, 4_600_000);
  const audio = Buffer.from(String(b.audio || ''), 'base64');
  if(audio.length < 500) return fail(res, 400, 'empty', '녹음된 소리가 없어요.');
  const mime = String(b.mime || 'audio/webm').split(';')[0].trim().toLowerCase();
  try{
    const text = await stt(c, audio, mime, String(b.question || '').slice(0, 300));
    if(text === null) return fail(res, 503, 'nostt', '이 AI 설정은 받아쓰기를 쓰지 않아요.');
    send(res, 200, { ok: true, text, provider: c.provider });
  }catch(e){ if(!e.up) throw e; fail(res, e.status >= 400 ? e.status : 502, e.code || 'upstream', e.message); }
});
