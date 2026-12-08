/* Netlify용 연결 파일
   api/ 폴더의 서버 함수는 Vercel 방식(req, res)으로 쓰여 있어요. Netlify Functions는 Request → Response 방식이라,
   이 파일 하나가 /api/* 요청을 받아 같은 함수에 넘기고 결과를 Response로 바꿔 돌려줘요.
   그래서 서버 코드(api/, server/)는 Vercel·Netlify가 똑같아요. 함수를 새로 만들면 아래 HANDLERS에 한 줄 추가하세요. */
import health from '../../api/health.js';
import student from '../../api/student.js';
import teacher from '../../api/teacher.js';
import ai from '../../api/ai.js';
import tts from '../../api/tts.js';
import stt from '../../api/stt.js';
import extract from '../../api/extract.js';

const HANDLERS = { health, student, teacher, ai, tts, stt, extract };

export default async (request, context) => {
  const url = new URL(request.url);
  const name = (url.pathname.match(/^\/api\/([a-z]+)\/?$/) || [])[1];
  const fn = name && HANDLERS[name];
  if(!fn) return new Response(JSON.stringify({ ok:false, error:{ code:'notfound', message:'없는 주소예요.' } }), { status:404, headers:{ 'Content-Type':'application/json' } });

  // Vercel 방식의 req 흉내: 헤더는 소문자, 본문은 Buffer로 미리 읽어 req.body에 넣어요(server/util.js readJson이 처리)
  const headers = {};
  request.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });
  if(context && context.ip && !headers['x-forwarded-for']) headers['x-forwarded-for'] = context.ip;
  const body = ['GET', 'HEAD'].includes(request.method) ? undefined : Buffer.from(await request.arrayBuffer());
  const req = { method: request.method, url: url.pathname + url.search, headers, body: body && body.length ? body : undefined, socket: { remoteAddress: context && context.ip || '' } };

  // res 흉내: statusCode, setHeader, end를 모아 Response로
  return await new Promise(resolve => {
    const out = { status: 200, headers: new Headers() };
    const res = {
      get statusCode(){ return out.status; }, set statusCode(v){ out.status = v; },
      setHeader(k, v){ out.headers.set(k, String(v)); }, getHeader(k){ return out.headers.get(k); },
      headersSent: false,
      end(data){ this.headersSent = true; resolve(new Response(data == null ? null : (typeof data === 'string' ? data : new Uint8Array(data)), { status: out.status, headers: out.headers })); }
    };
    Promise.resolve(fn(req, res)).catch(e => {
      console.error(e);
      if(!res.headersSent) resolve(new Response(JSON.stringify({ ok:false, error:{ code:'server', message:'서버 오류가 났어요.' } }), { status:500, headers:{ 'Content-Type':'application/json' } }));
    });
  });
};

// /api/* 주소를 이 함수가 받아요(netlify.toml에 리다이렉트를 따로 쓰지 않아도 돼요)
export const config = { path: '/api/*' };
