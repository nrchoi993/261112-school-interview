/* 교사가 넣은 AI API 키를 Firestore에 저장할 때 암호화해요(AES-256-GCM).
   - 암호화 열쇠는 Vercel 환경 변수 APP_SECRET(아무 긴 문자열, 32자 이상)에서 만들어요.
   - 그래서 Firestore 자료가 새어 나가도 APP_SECRET 없이는 키를 읽을 수 없어요.
   - 키 원문은 브라우저로 돌려보내지 않아요. 화면에는 앞뒤 몇 글자만 보여요. */
import { isLocalDev } from './env.js';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

function secret(){
  const s = String(process.env.APP_SECRET || '');
  if(s.length >= 32) return s;
  if(isLocalDev()) return 'local-dev-secret-only-for-npm-run-dev-0000';   // 내 컴퓨터에서 개발할 때만
  return '';
}
export const secretReady = () => !!secret();
const keyOf = () => createHash('sha256').update('iv-ai-key|' + secret()).digest();

export function seal(plain){
  if(!secretReady()) throw Object.assign(new Error('서버에 APP_SECRET(32자 이상)이 없어 API 키를 안전하게 저장할 수 없어요. Vercel 환경 변수에 APP_SECRET을 넣고 다시 배포해 주세요.'), { status:503 });
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', keyOf(), iv);
  const enc = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), enc.toString('base64')].join('.');
}
export function open(sealed){
  if(!sealed || !secretReady()) return '';
  try{
    const [v, iv, tag, enc] = String(sealed).split('.');
    if(v !== 'v1') return '';
    const d = createDecipheriv('aes-256-gcm', keyOf(), Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(enc, 'base64')), d.final()]).toString('utf8');
  }catch(e){ return ''; }
}
export const hint = k => { k = String(k || ''); return k ? `${k.slice(0, Math.min(6, Math.floor(k.length / 4)))}…${k.slice(-4)}` : ''; };
