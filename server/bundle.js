/* 학생 화면에 필요한 것을 한 번에: 학생 정보, 최근 기록, 반·선생님 이름, 선생님이 고친 입시 자료, AI 기능 */
import { db } from './db.js';
import { publicState } from './records.js';
import { capsOf, teacherAI } from './ai.js';

export async function bundle(id, rec){
  const [logs, cls, teacher, dataset, ai] = await Promise.all([
    db.getLogs(id, 400),
    rec.classId ? db.get('classes', rec.classId) : null,
    db.get('teachers', rec.uid),
    db.get('datasets', rec.uid),
    teacherAI(rec.uid).catch(() => null)
  ]);
  return {
    state: { ...publicState({ ...rec, id }), className: cls ? cls.name : '', teacherName: teacher ? teacher.name : '' },
    logs, dataset: dataset && dataset.active && dataset.dataJson ? safeParse(dataset.dataJson) : null, caps: capsOf(ai)
  };
}

function safeParse(s){ try{ return JSON.parse(s); }catch(e){ return null; } }
