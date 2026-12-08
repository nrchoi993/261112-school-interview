/* =========================================================
   AI 연결: 교사마다 자기 API 키와 회사를 골라요.
   - openai     OpenAI (Responses API, 음성 gpt-4o-mini-tts, 받아쓰기 gpt-transcribe)
   - gemini     Google Gemini (generateContent, 음성 Gemini TTS, 받아쓰기는 같은 모델에 소리를 넣어서)
   - anthropic  Anthropic Claude (Messages API). 음성·받아쓰기 기능이 없어서 브라우저 음성·음성 인식을 써요.
   - compat     OpenAI 호환 주소(직접 입력: 예 OpenRouter, Groq, Upstage 등 /chat/completions를 지원하는 곳)
   학생의 요청은 그 학생을 초대한 교사의 설정으로 보내요. 키는 서버에서만 꺼내 쓰고 브라우저로 보내지 않아요.
   ========================================================= */
import { db } from './db.js';
import { open } from './secret.js';
import { isLocalDev } from './env.js';

export const PROVIDERS = {
  openai:    { label:'OpenAI',            model:'gpt-6.1-terra',  tts:'gpt-4o-mini-tts',            stt:'gpt-transcribe', files:true,  keyHint:'sk-로 시작', site:'https://platform.openai.com/api-keys' },
  gemini:    { label:'Google Gemini',     model:'gemini-3.5-flash', tts:'gemini-3.8-flash-lite-tts', stt:'(같은 모델)',     files:true,  keyHint:'AIza로 시작', site:'https://aistudio.google.com/apikey' },
  anthropic: { label:'Anthropic Claude',  model:'claude-haiku-5-5', tts:'',                         stt:'',               files:true,  keyHint:'sk-ant-로 시작', site:'https://platform.claude.com/settings/keys' },
  compat:    { label:'OpenAI 호환(직접 주소)', model:'',             tts:'',                         stt:'',               files:false, keyHint:'사이트에서 받은 키', site:'' }
};

const UpErr = (status, code, message, raw) => Object.assign(new Error(message), { up:true, status, code, raw: raw || '' });

/* 주소 검사: 직접 넣은 주소가 학교 내부망·서버 내부로 향하지 않게 막아요 */
export function checkBaseUrl(u){
  let url; try{ url = new URL(String(u || '')); }catch(e){ return '주소 형식이 올바르지 않아요. https://로 시작하는 전체 주소를 넣어 주세요.'; }
  const local = isLocalDev();
  if(url.protocol !== 'https:' && !(local && url.protocol === 'http:')) return 'https:// 주소만 쓸 수 있어요.';
  const h = url.hostname.toLowerCase();
  if(!local && (/^(localhost|0\.0\.0\.0|\[?::1\]?)$/.test(h) || /^(10|127)\./.test(h) || /^192\.168\./.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || /^169\.254\./.test(h) || h.endsWith('.internal') || h.endsWith('.local')))
    return '내부망 주소는 쓸 수 없어요.';
  return '';
}

/* 교사의 AI 설정 읽기(키는 복호화). 설정이 없으면 null */
export async function teacherAI(uid){
  if(!uid) return null;
  const t = await db.get('teachers', uid);
  const a = t && t.ai;
  if(!a || !a.provider) return null;
  const key = open(a.keyEnc);
  if(!key) return null;
  const P = PROVIDERS[a.provider] || PROVIDERS.openai;
  return {
    provider: a.provider, key,
    model: a.model || P.model,
    baseUrl: a.provider === 'compat' ? a.baseUrl : a.provider === 'openai' ? (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1') : '',
    ttsModel: a.ttsModel || P.tts, sttModel: a.sttModel || '',
    voice: a.voice === 'browser' ? 'browser' : 'ai'
  };
}
/* 화면에 알려 줄 기능(키 값은 빼고) */
export function capsOf(c){
  if(!c) return { text:false, tts:false, stt:false, provider:'', model:'' };
  const voiceAI = c.voice !== 'browser';
  return {
    text: true, provider: c.provider, providerLabel: (PROVIDERS[c.provider] || {}).label || c.provider, model: c.model,
    tts: voiceAI && (c.provider === 'openai' || c.provider === 'gemini'),
    stt: voiceAI && (c.provider === 'openai' || c.provider === 'gemini'),
    sttWav: c.provider === 'gemini'           // Gemini는 webm을 못 읽어서 브라우저가 wav로 바꿔 보내요
  };
}

/* ---------- 공통: 대화 정리 ---------- */
function msgs(input){
  if(Array.isArray(input)) return input.slice(-30).map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 6000) })).filter(m => m.content);
  return [{ role:'user', content: String(input || '').slice(0, 60000) }];
}
/* Claude·Gemini는 같은 역할이 연달아 오면 안 돼서 합쳐요. 첫 메시지는 학생(user)이어야 해요 */
function alternate(list){
  const out = [];
  for(const m of list){ const last = out[out.length - 1]; if(last && last.role === m.role) last.content += '\n\n' + m.content; else out.push({ ...m }); }
  if(out.length && out[0].role !== 'user') out.unshift({ role:'user', content:'(대화 시작)' });
  return out;
}
async function call(url, init, label){
  let r;
  try{ r = await fetch(url, init); }
  catch(e){ throw UpErr(502, 'upstream_network', `서버에서 ${label}에 연결하지 못했어요.`, e.message); }
  const txt = await r.text();
  let j = null; try{ j = JSON.parse(txt); }catch(e){}
  return { r, j, txt };
}

/* ---------- 오류를 공통 형태로 ---------- */
function upFail(provider, status, j, txt){
  const e = (j && (j.error || j)) || {};
  const msg = String(e.message || (typeof e === 'string' ? e : '') || txt || '').slice(0, 600);
  const typ = String(e.type || e.status || e.code || '');
  let code = String(e.code || e.status || e.type || '');
  let st = status;
  if(/api key not valid|invalid api key|incorrect api key|authentication|invalid x-api-key|API_KEY_INVALID|unauthenticated/i.test(msg + ' ' + typ)) st = 401;
  if(/credit balance|insufficient_quota|billing|quota/i.test(msg + ' ' + typ + ' ' + code)){ st = 429; code = 'insufficient_quota'; }
  if(/not.?found|does not exist|model_not_found|is not found/i.test(msg + ' ' + code) && st === 400) st = 404;
  return UpErr(st, code || 'upstream', msg || `HTTP ${status}`, msg);
}

/* =========================================================
   글 만들기(채점·코치·자료 읽기)
   req: { instructions, input, format(OpenAI json_schema 형식, 없으면 글), maxTokens, files:[{name, mime, data(base64)}] }
   → { text, usage:{input_tokens, output_tokens} }
   ========================================================= */
export async function generate(c, req){
  const fn = { openai: genOpenAI, gemini: genGemini, anthropic: genClaude, compat: genCompat }[c.provider];
  if(!fn) throw UpErr(400, 'provider', '알 수 없는 AI 회사예요.');
  return fn(c, req);
}

async function genOpenAI(c, q){
  const input = q.files && q.files.length
    ? [{ role:'user', content: [
        ...q.files.map(f => f.mime.startsWith('image/')
          ? { type:'input_image', image_url:`data:${f.mime};base64,${f.data}` }
          : { type:'input_file', filename: f.name || 'file.pdf', file_data:`data:${f.mime};base64,${f.data}` }),
        { type:'input_text', text: String(q.input || '') } ] }]
    : (Array.isArray(q.input) ? msgs(q.input) : String(q.input || '').slice(0, 60000));
  const body = { model: c.model, store:false, instructions: q.instructions || '', input, max_output_tokens: q.maxTokens || 2000 };
  if(/^(gpt-5|gpt-6|o\d)/i.test(c.model)) body.reasoning = { effort:'low' };
  if(q.format) body.text = { format: q.format };
  const { r, j, txt } = await call(c.baseUrl.replace(/\/+$/, '') + '/responses', { method:'POST', headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${c.key}` }, body: JSON.stringify(body) }, 'OpenAI');
  if(!r.ok) throw upFail('openai', r.status, j, txt);
  if(j.status === 'incomplete') throw UpErr(200, 'incomplete', j.incomplete_details && j.incomplete_details.reason === 'max_output_tokens' ? '답이 최대 길이에 걸려 끊겼어요.' : '답이 끝까지 만들어지지 않았어요.');
  const parts = (j.output || []).filter(o => o.type === 'message').flatMap(o => o.content || []);
  const ref = parts.find(p => p.type === 'refusal'); if(ref) throw UpErr(200, 'refusal', '모델이 이 요청에 답하지 않았어요.', ref.refusal);
  return { text: parts.filter(p => p.type === 'output_text').map(p => p.text).join(''), usage: j.usage || null };
}

async function genGemini(c, q){
  const base = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(c.model) + ':generateContent';
  const contents = q.files && q.files.length
    ? [{ role:'user', parts:[ ...q.files.map(f => ({ inline_data:{ mime_type: f.mime, data: f.data } })), { text: String(q.input || '') } ] }]
    : alternate(msgs(q.input)).map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts:[{ text: m.content }] }));
  const gen = { maxOutputTokens: Math.min(65536, Math.max(1024, (q.maxTokens || 2000) * 2)) };   // 생각(thinking) 토큰까지 들어가서 넉넉히
  const schema = q.format && q.format.schema;
  const make = withSchema => JSON.stringify({ contents, ...(q.instructions ? { systemInstruction:{ parts:[{ text: q.instructions + (schema && !withSchema ? '\n\n반드시 다음 JSON 스키마에 맞는 JSON만 출력하세요:\n' + JSON.stringify(schema) : '') }] } } : {}),
    generationConfig: { ...gen, ...(schema ? { responseMimeType:'application/json', ...(withSchema ? { responseJsonSchema: schema } : {}) } : {}) } });
  let { r, j, txt } = await call(base, { method:'POST', headers:{ 'Content-Type':'application/json', 'x-goog-api-key': c.key }, body: make(true) }, 'Google Gemini');
  if(!r.ok && r.status === 400 && schema && /schema|responseJsonSchema/i.test(txt)) ({ r, j, txt } = await call(base, { method:'POST', headers:{ 'Content-Type':'application/json', 'x-goog-api-key': c.key }, body: make(false) }, 'Google Gemini'));
  if(!r.ok) throw upFail('gemini', r.status, j, txt);
  if(j.promptFeedback && j.promptFeedback.blockReason) throw UpErr(200, 'refusal', '모델이 이 요청에 답하지 않았어요.', j.promptFeedback.blockReason);
  const cand = (j.candidates || [])[0] || {};
  const text = ((cand.content && cand.content.parts) || []).filter(p => !p.thought && p.text).map(p => p.text).join('');
  if(cand.finishReason === 'MAX_TOKENS' && !text) throw UpErr(200, 'incomplete', '답이 최대 길이에 걸려 끊겼어요.');
  if(/SAFETY|PROHIBITED|BLOCKLIST/.test(cand.finishReason || '')) throw UpErr(200, 'refusal', '모델이 이 요청에 답하지 않았어요.', cand.finishReason);
  const u = j.usageMetadata || {};
  return { text, usage:{ input_tokens: u.promptTokenCount || 0, output_tokens: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) } };
}

/* Claude 구조화 출력은 숫자 범위(minimum 등)·글자 수 제한 등을 받지 않아서 빼고 설명으로 옮겨요 */
function claudeSchema(s){
  if(Array.isArray(s)) return s.map(claudeSchema);
  if(!s || typeof s !== 'object') return s;
  const out = {}; const notes = [];
  for(const [k, v] of Object.entries(s)){
    if(['minimum','maximum','exclusiveMinimum','exclusiveMaximum','multipleOf','minLength','maxLength','pattern','maxItems'].includes(k)){ notes.push(`${k} ${v}`); continue; }
    if(k === 'minItems' && v > 1){ notes.push(`minItems ${v}`); continue; }
    if(k === 'strict' || k === 'name') continue;
    out[k] = (k === 'properties') ? Object.fromEntries(Object.entries(v).map(([pk, pv]) => [pk, claudeSchema(pv)])) : claudeSchema(v);
  }
  if(out.type === 'object' && out.additionalProperties === undefined) out.additionalProperties = false;
  if(notes.length) out.description = [out.description, `(${notes.join(', ')})`].filter(Boolean).join(' ');
  return out;
}
async function genClaude(c, q){
  const url = 'https://api.anthropic.com/v1/messages';
  const headers = { 'Content-Type':'application/json', 'x-api-key': c.key, 'anthropic-version':'2023-06-01' };
  const messages = q.files && q.files.length
    ? [{ role:'user', content:[ ...q.files.map(f => f.mime.startsWith('image/')
          ? { type:'image', source:{ type:'base64', media_type: f.mime, data: f.data } }
          : { type:'document', source:{ type:'base64', media_type: f.mime, data: f.data } }),
        { type:'text', text: String(q.input || '') } ] }]
    : alternate(msgs(q.input));
  const schema = q.format && q.format.schema;
  const make = withSchema => JSON.stringify({ model: c.model, max_tokens: Math.min(64000, q.maxTokens || 2000),
    system: (q.instructions || '') + (schema && !withSchema ? '\n\n반드시 다음 JSON 스키마에 맞는 JSON만, 다른 글 없이 출력하세요:\n' + JSON.stringify(schema) : ''),
    messages, ...(schema && withSchema ? { output_config:{ format:{ type:'json_schema', schema: claudeSchema(schema) } } } : {}) });
  let { r, j, txt } = await call(url, { method:'POST', headers, body: make(true) }, 'Anthropic');
  if(!r.ok && r.status === 400 && schema && /output_config|json_schema|schema/i.test(txt)) ({ r, j, txt } = await call(url, { method:'POST', headers, body: make(false) }, 'Anthropic'));
  if(!r.ok) throw upFail('anthropic', r.status, j, txt);
  if(j.stop_reason === 'refusal') throw UpErr(200, 'refusal', '모델이 이 요청에 답하지 않았어요.');
  let text = (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  if(j.stop_reason === 'max_tokens') throw UpErr(200, 'incomplete', '답이 최대 길이에 걸려 끊겼어요.');
  if(schema) text = text.replace(/^```(?:json)?\s*|\s*```$/g, '');
  return { text, usage:{ input_tokens: j.usage?.input_tokens || 0, output_tokens: j.usage?.output_tokens || 0 } };
}

async function genCompat(c, q){
  const bad = checkBaseUrl(c.baseUrl); if(bad) throw UpErr(400, 'baseurl', bad);
  if(q.files && q.files.some(f => !f.mime.startsWith('image/'))) throw UpErr(400, 'files', 'OpenAI 호환 주소로는 PDF를 직접 읽을 수 없어요. 한글(HWPX)·엑셀·글 파일로 올리거나, 설정에서 OpenAI·Gemini·Claude를 골라 주세요.');
  const url = c.baseUrl.replace(/\/+$/, '') + '/chat/completions';
  const user = q.files && q.files.length
    ? [{ role:'user', content:[ ...q.files.map(f => ({ type:'image_url', image_url:{ url:`data:${f.mime};base64,${f.data}` } })), { type:'text', text:String(q.input || '') } ] }]
    : msgs(q.input);
  const schema = q.format && q.format.schema;
  const messages = [...(q.instructions ? [{ role:'system', content: q.instructions + (schema ? '\n\n반드시 JSON만 출력하세요. 스키마:\n' + JSON.stringify(schema) : '') }] : []), ...user];
  const tries = schema ? [{ type:'json_schema', json_schema:{ name: q.format.name || 'result', schema, strict:true } }, { type:'json_object' }, null] : [null];
  let last;
  for(const rf of tries){
    const body = { model: c.model, messages, max_tokens: q.maxTokens || 2000, ...(rf ? { response_format: rf } : {}) };
    const { r, j, txt } = await call(url, { method:'POST', headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${c.key}` }, body: JSON.stringify(body) }, '입력한 AI 주소');
    if(r.ok){
      const ch = (j.choices || [])[0] || {};
      if(ch.finish_reason === 'length') throw UpErr(200, 'incomplete', '답이 최대 길이에 걸려 끊겼어요.');
      let text = String((ch.message && ch.message.content) || '');
      if(schema) text = text.replace(/^[\s\S]*?```(?:json)?\s*/, s => /```/.test(s) ? '' : s).replace(/\s*```[\s\S]*$/, '');
      return { text, usage: j.usage ? { input_tokens: j.usage.prompt_tokens || 0, output_tokens: j.usage.completion_tokens || 0 } : null };
    }
    last = upFail('compat', r.status, j, txt);
    if(r.status !== 400 || !rf) break;
  }
  throw last;
}

/* =========================================================
   면접관 목소리(TTS): { buf, mime } 또는 null(이 회사는 음성 없음)
   ========================================================= */
const STYLE = {
  female: '서울 특성화고 입학 면접의 여성 면접관이에요. 평소보다 낮고 차분한 중저음 목소리로, 또박또박 조금 천천히, 정중하고 따뜻하게 말해요. 표준 한국어 억양을 써요.',
  male: '서울 특성화고 입학 면접의 남성 면접관이에요. 낮고 안정적인 중저음 목소리로, 또박또박 조금 천천히, 정중하고 차분하게 말해요. 표준 한국어 억양을 써요.'
};
export async function tts(c, text, gender){
  if(!capsOf(c).tts) return null;
  if(c.provider === 'openai'){
    const payload = { model: c.ttsModel, voice: gender === 'male' ? 'cedar' : 'marin', input: text, response_format:'mp3' };
    if(!/^tts-1/.test(c.ttsModel)) payload.instructions = STYLE[gender];
    let r;
    try{ r = await fetch(c.baseUrl.replace(/\/+$/, '') + '/audio/speech', { method:'POST', headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${c.key}` }, body: JSON.stringify(payload) }); }
    catch(e){ throw UpErr(502, 'upstream_network', '서버에서 OpenAI에 연결하지 못했어요.', e.message); }
    if(!r.ok){ const txt = await r.text(); let j = null; try{ j = JSON.parse(txt); }catch(e){} throw upFail('openai', r.status, j, txt); }
    return { buf: Buffer.from(await r.arrayBuffer()), mime: r.headers.get('content-type') || 'audio/mpeg' };
  }
  // Gemini TTS: 3.8 모델은 voiceConfig.voice, 예전 모델은 prebuiltVoiceConfig
  const model = c.ttsModel || PROVIDERS.gemini.tts;
  const voice = gender === 'male' ? 'Orus' : 'Kore';
  const isNew = /gemini-(3\.[89]|[4-9])/.test(model);
  const body = isNew
    ? { contents:[{ role:'user', parts:[{ text, speech_metadata:{ style: STYLE[gender] } }] }], generationConfig:{ responseModalities:['AUDIO'], speechConfig:{ voiceConfig:{ voice } } } }
    : { contents:[{ role:'user', parts:[{ text: `${STYLE[gender]} 다음 문장을 그대로 읽어 주세요: ${text}` }] }], generationConfig:{ responseModalities:['AUDIO'], speechConfig:{ voiceConfig:{ prebuiltVoiceConfig:{ voiceName: voice } } } } };
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent';
  const { r, j, txt } = await call(url, { method:'POST', headers:{ 'Content-Type':'application/json', 'x-goog-api-key': c.key }, body: JSON.stringify(body) }, 'Google Gemini');
  if(!r.ok) throw upFail('gemini', r.status, j, txt);
  const part = ((((j.candidates || [])[0] || {}).content || {}).parts || []).find(p => p.inlineData || p.inline_data);
  const inl = part && (part.inlineData || part.inline_data);
  if(!inl) throw UpErr(502, 'empty', '음성을 받지 못했어요.');
  let buf = Buffer.from(inl.data, 'base64');
  if(buf.slice(0, 4).toString() !== 'RIFF'){                      // 머리말 없는 PCM이면 wav 머리말을 붙여요
    const rate = Number((String(inl.mimeType || inl.mime_type || '').match(/rate=(\d+)/) || [])[1]) || 24000;
    buf = Buffer.concat([wavHeader(buf.length, rate), buf]);
  }
  return { buf, mime:'audio/wav' };
}
function wavHeader(n, rate){
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + n, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(n, 40);
  return h;
}

/* =========================================================
   받아쓰기(STT): text 또는 null(이 회사는 받아쓰기 없음)
   ========================================================= */
const STT_PROMPT = q => `중학교 3학년 학생이 특성화고 입학 면접 질문에 한국어로 답한 녹음이에요. 질문: "${q}" 학생이 말한 그대로 적고, "음", "어" 같은 머뭇거림도 빼지 말고 적어 주세요. 문장 부호를 넣어 주세요.`;
const EXT = { 'audio/webm':'webm', 'video/webm':'webm', 'audio/ogg':'ogg', 'audio/mp4':'mp4', 'video/mp4':'mp4', 'audio/mpeg':'mp3', 'audio/wav':'wav', 'audio/x-m4a':'m4a', 'audio/aac':'m4a' };
export async function stt(c, audio, mime, question){
  if(!capsOf(c).stt) return null;
  if(c.provider === 'openai'){
    const model = c.sttModel || PROVIDERS.openai.stt;
    const fd = new FormData();
    fd.append('file', new Blob([audio], { type: mime }), 'answer.' + (EXT[mime] || 'webm'));
    fd.append('model', model);
    if(/^gpt-transcribe/.test(model)) fd.append('languages[]', 'ko'); else fd.append('language', 'ko');
    fd.append('prompt', STT_PROMPT(question));
    const { r, j, txt } = await call(c.baseUrl.replace(/\/+$/, '') + '/audio/transcriptions', { method:'POST', headers:{ Authorization:`Bearer ${c.key}` }, body: fd }, 'OpenAI');
    if(!r.ok) throw upFail('openai', r.status, j, txt);
    return String((j && j.text) || '').trim();
  }
  const out = await genGemini({ ...c, model: c.sttModel || c.model }, {
    instructions: '너는 한국어 받아쓰기 도구야. 녹음에서 들린 말만 그대로 적고, 설명·따옴표·제목 없이 받아쓴 문장만 출력해.',
    input: STT_PROMPT(question), files:[{ mime, data: Buffer.from(audio).toString('base64'), name:'answer' }], maxTokens: 1500 });
  return out.text.trim();
}

/* 연결 확인: 짧은 요청 하나 */
export async function testAI(c){
  const t0 = Date.now();
  const out = await generate(c, { instructions:'한 단어로만 답해.', input:'연결 확인입니다. "확인"이라고만 답해 주세요.', maxTokens: 200 });
  return { ms: Date.now() - t0, text: out.text.slice(0, 40) };
}
