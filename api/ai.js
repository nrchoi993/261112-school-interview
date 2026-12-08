/* POST /api/ai : 채점·코치 대화. 브라우저 대신 서버가 AI 회사에 요청해요.
   - 학생이면 그 학생을 초대한 선생님의 AI 설정(회사·모델·키)을, 교사면 자기 설정을 써요.
   - 브라우저는 instructions·input·text.format·max_output_tokens만 보내요. 모델·키는 서버가 정해요.
   - 한 사람당 1시간에 150번까지예요.
   응답은 회사와 관계없이 OpenAI Responses API와 같은 모양(output[].content[].output_text)으로 돌려줘요. */
import { handler, send, fail, readJson, requireSession, rateLimit } from '../server/util.js';
import { teacherAI, generate } from '../server/ai.js';

export default handler(async (req, res) => {
  const who = await requireSession(req);
  if(!who) return fail(res, 401, 'session', '로그인이 필요해요. 다시 로그인해 주세요.');
  const c = await teacherAI(who.uid);
  if(!c) return fail(res, 503, 'nokey', who.who === 'teacher' ? '아직 AI 키를 넣지 않았어요. 교사 화면 → 설정에서 AI 회사와 API 키를 넣어 주세요.' : '선생님이 아직 AI를 연결하지 않았어요. 기본 평가로 채점해요.');
  if(!(await rateLimit('ai:' + who.id, 150, 3600))) return fail(res, 429, 'rate_local', 'AI 요청을 너무 많이 보냈어요. 잠시 뒤 다시 시도하세요.');

  const b = (await readJson(req)).request || {};
  const q = {
    instructions: String(b.instructions || '').slice(0, 20000),
    input: Array.isArray(b.input) ? b.input : String(b.input || '').slice(0, 6000),
    format: b.text && b.text.format && b.text.format.type === 'json_schema' ? b.text.format : null,
    maxTokens: Math.min(8000, Math.max(16, Number(b.max_output_tokens) || 2000))
  };
  const request = { provider: c.provider, model: c.model, max_output_tokens: q.maxTokens, structured: !!q.format };
  const t0 = Date.now();
  try{
    const out = await generate(c, q);
    send(res, 200, { ok: true, request, ms: Date.now() - t0,
      upstream: { status:'completed', model: c.model, provider: c.provider, usage: out.usage, output:[{ type:'message', content:[{ type:'output_text', text: out.text }] }] } });
  }catch(e){
    if(!e.up) throw e;
    if(e.code === 'incomplete') return send(res, 200, { ok: true, request, upstream: { status:'incomplete', incomplete_details:{ reason:'max_output_tokens' } } });
    if(e.code === 'refusal') return send(res, 200, { ok: true, request, upstream: { status:'completed', output:[{ type:'message', content:[{ type:'refusal', refusal: e.raw || e.message }] }] } });
    send(res, e.status >= 400 ? e.status : 502, { ok: false, request, upstream: { error: { code: e.code, message: e.message, provider: c.provider } } });
  }
});
