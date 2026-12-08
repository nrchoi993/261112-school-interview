/* 공문·요강 파일 읽기 (브라우저 안에서)
   - PDF·사진: 그대로(base64) 서버로 보내 AI가 직접 읽어요.
   - 한글(HWPX)·워드(DOCX)·엑셀(XLSX)·CSV·TXT: 여기서 글자만 뽑아 보내요(파일 크기와 비용이 줄고, 원문 대조도 할 수 있어요).
   - 한글 예전 형식(HWP)은 읽을 수 없어요. 한글에서 'PDF로 저장' 또는 'HWPX로 저장'해서 올려 주세요. */
import { unzipSync, strFromU8 } from 'fflate';

const MAX_BIN = 3_300_000;            // Vercel 요청 한도(4.5MB) 안에 들어가게(base64로 바꾸면 1.33배)

const ext = n => (String(n).toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || '';
const decodeXml = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');
const tidy = s => s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

function b64(buf){
  let s = ''; const u = new Uint8Array(buf), CH = 0x8000;
  for(let i = 0; i < u.length; i += CH) s += String.fromCharCode.apply(null, u.subarray(i, i + CH));
  return btoa(s);
}
function textOf(bytes){
  const u8 = new Uint8Array(bytes);
  let t = new TextDecoder('utf-8').decode(u8);
  if((t.match(/�/g) || []).length > 5){ try{ t = new TextDecoder('euc-kr').decode(u8); }catch(e){} }   // 예전 엑셀 CSV(EUC-KR)
  return t.replace(/^﻿/, '');
}

/* 한글 HWPX: Contents/section*.xml의 문단·표를 글로 */
function hwpx(files){
  const secs = Object.keys(files).filter(k => /^Contents\/section\d+\.xml$/i.test(k)).sort((a, b) => +a.match(/\d+/)[0] - +b.match(/\d+/)[0]);
  if(!secs.length) throw new Error('HWPX 안에서 본문을 찾지 못했어요.');
  return tidy(secs.map(k => decodeXml(strFromU8(files[k])
    .replace(/<hp:tab\/>/g, '\t').replace(/<\/hp:tc>/g, ' | ').replace(/<\/hp:tr>/g, '\n').replace(/<\/hp:p>/g, '\n').replace(/<hp:lineBreak\/>/g, ' ')
    .replace(/<[^>]+>/g, ''))).join('\n\n'));
}
/* 워드 DOCX */
function docx(files){
  const x = files['word/document.xml']; if(!x) throw new Error('DOCX 본문을 찾지 못했어요.');
  return tidy(decodeXml(strFromU8(x).replace(/<w:tab\/>/g, '\t').replace(/<\/w:tc>/g, ' | ').replace(/<\/w:tr>/g, '\n').replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '')));
}
/* 엑셀 XLSX: 시트마다 표를 탭으로 구분한 글로 */
function xlsx(files){
  const P = new DOMParser();
  const ss = files['xl/sharedStrings.xml'] ? [...P.parseFromString(strFromU8(files['xl/sharedStrings.xml']), 'application/xml').getElementsByTagName('si')].map(si => [...si.getElementsByTagName('t')].map(t => t.textContent).join('')) : [];
  const names = (() => { try{ return [...P.parseFromString(strFromU8(files['xl/workbook.xml']), 'application/xml').getElementsByTagName('sheet')].map(s => s.getAttribute('name')); }catch(e){ return []; } })();
  const sheets = Object.keys(files).filter(k => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort((a, b) => +a.match(/\d+/)[0] - +b.match(/\d+/)[0]);
  const col = r => { let n = 0; for(const ch of r.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  return tidy(sheets.map((k, i) => {
    const doc = P.parseFromString(strFromU8(files[k]), 'application/xml');
    const lines = [...doc.getElementsByTagName('row')].map(row => {
      const cells = [];
      for(const c of row.getElementsByTagName('c')){
        const t = c.getAttribute('t'), v = c.getElementsByTagName('v')[0], is = c.getElementsByTagName('is')[0];
        let val = t === 's' && v ? ss[+v.textContent] ?? '' : t === 'inlineStr' && is ? is.textContent : v ? v.textContent : '';
        cells[col(c.getAttribute('r') || 'A')] = String(val).replace(/\s+/g, ' ').trim();
      }
      return [...cells].map(x => x ?? '').join('\t').replace(/\t+$/, '');
    }).filter(Boolean);
    return `[시트: ${names[i] || i + 1}]\n` + lines.join('\n');
  }).join('\n\n'));
}

/* 파일 목록 → { files:[{name,mime,data}], texts:[{name,text}], skipped:[이유] } */
export async function readDocs(fileList){
  const out = { files: [], texts: [], skipped: [] };
  let bin = 0;
  for(const f of fileList){
    const e = ext(f.name);
    try{
      if(e === 'hwp'){ out.skipped.push(`${f.name}: 한글 예전 형식(HWP)은 읽을 수 없어요. 한글에서 [파일 → 다른 이름으로 저장 → PDF 또는 HWPX]로 저장해 올려 주세요.`); continue; }
      if(e === 'pdf' || /^image\//.test(f.type) || ['png', 'jpg', 'jpeg', 'webp'].includes(e)){
        if(bin + f.size > MAX_BIN){ out.skipped.push(`${f.name}: 파일이 커서 한 번에 보낼 수 없어요(PDF·사진 합계 3.3MB까지). 쪽을 나누거나 HWPX·엑셀로 올려 주세요.`); continue; }
        bin += f.size;
        const mime = e === 'pdf' ? 'application/pdf' : (f.type || (e === 'png' ? 'image/png' : e === 'webp' ? 'image/webp' : 'image/jpeg'));
        out.files.push({ name: f.name, mime, data: b64(await f.arrayBuffer()) });
        continue;
      }
      if(['hwpx', 'docx', 'xlsx'].includes(e)){
        const files = unzipSync(new Uint8Array(await f.arrayBuffer()));
        const text = e === 'hwpx' ? hwpx(files) : e === 'docx' ? docx(files) : xlsx(files);
        if(text.length < 20) throw new Error('글자를 거의 찾지 못했어요');
        out.texts.push({ name: f.name, text: text.slice(0, 400_000) });
        continue;
      }
      if(['csv', 'txt', 'tsv', 'md'].includes(e) || /^text\//.test(f.type)){
        out.texts.push({ name: f.name, text: textOf(await f.arrayBuffer()).slice(0, 400_000) });
        continue;
      }
      out.skipped.push(`${f.name}: 이 형식은 읽을 수 없어요(PDF·HWPX·DOCX·XLSX·CSV·TXT·사진만).`);
    }catch(err){ out.skipped.push(`${f.name}: 파일을 읽지 못했어요(${err.message}).`); }
  }
  const textLen = out.texts.reduce((t, x) => t + x.text.length, 0);
  if(textLen + bin * 1.34 > 4_200_000) out.skipped.push('파일이 너무 많거나 커요. 나눠서 올려 주세요.');
  return out;
}
