/* POST /api/tts : 면접관 목소리 만들기 (교사가 고른 회사: OpenAI 또는 Gemini)
   body: { text, voice: 'female' | 'male' }  →  소리 파일(mp3 또는 wav)
   Claude·OpenAI 호환 주소를 쓰거나 '브라우저 음성'을 골랐으면 503을 돌려주고, 브라우저가 기기 음성으로 읽어요. */
import { handler, fail, readJson, requireSession, rateLimit } from '../server/util.js';
import { teacherAI, tts } from '../server/ai.js';

export default handler(async (req, res) => {
  const who = await requireSession(req);
  if(!who) return fail(res, 401, 'session', '로그인이 필요해요.');
  const c = await teacherAI(who.uid);
  if(!c) return fail(res, 503, 'nokey', '서버 음성 합성을 쓸 수 없어요.');
  if(!(await rateLimit('tts:' + who.id, 300, 3600))) return fail(res, 429, 'rate_local', '음성 요청을 너무 많이 보냈어요.');
  const b = await readJson(req);
  const text = String(b.text || '').trim().slice(0, 600);
  if(!text) return fail(res, 400, 'empty', '읽을 문장이 없어요.');
  let out;
  try{ out = await tts(c, text, b.voice === 'male' ? 'male' : 'female'); }
  catch(e){ if(!e.up) throw e; return fail(res, e.status >= 400 ? e.status : 502, e.code || 'upstream', e.message); }
  if(!out) return fail(res, 503, 'notts', '이 AI 설정은 음성 합성을 쓰지 않아요.');
  res.statusCode = 200;
  res.setHeader('Content-Type', out.mime);
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.end(out.buf);
});
