/* 입시 자료(학교·학과·모집 정원·전형·일정)
   - 기본은 src/data/schools.js, schedule.js에 들어 있는 2027학년도 자료예요.
   - 선생님이 설정 탭에서 공문·요강 파일을 올려 고친 자료가 있으면, 그 선생님 반 학생들은 고친 자료를 봐요.
   - SCHOOLS·SCHED 배열을 '그 자리에서' 바꿔서, 다른 파일이 가져다 쓰는 배열도 함께 바뀌어요. */
import { SCHOOLS } from './schools.js';
import { SCHED } from './schedule.js';

const BASE = { year: 2027, label: '2027학년도 특성화고 신입생 입학전형 요강(서울시교육청, 2026.8.)', schools: SCHOOLS.slice(), sched: SCHED.slice() };
export const DATASET = { year: BASE.year, label: BASE.label, custom: false, get count(){ return SCHOOLS.length; } };

/* ds: 선생님이 고친 자료({year, label, schools, sched}) 또는 null(기본 자료) */
export function applyDataset(ds){
  const src = ds && Array.isArray(ds.schools) && ds.schools.length ? ds : BASE;
  SCHOOLS.splice(0, SCHOOLS.length, ...src.schools);
  // 일정이 없는 공문(학교만 고친 경우)이면 기본 일정을 그대로 둬요
  SCHED.splice(0, SCHED.length, ...((ds && Array.isArray(ds.sched) && ds.sched.length) ? ds.sched : BASE.sched));
  DATASET.year = (ds && ds.year) || BASE.year;
  DATASET.label = (ds && ds.label) || BASE.label;
  DATASET.custom = src !== BASE;
  paintDataset();
}
/* 화면의 학년도·학교 수 글자 바꾸기: data-ds="year" | "count" | "label" | "prev"(작년 = 학년도-1) */
export function paintDataset(){
  document.querySelectorAll('[data-ds]').forEach(el => {
    const k = el.dataset.ds;
    el.textContent = k === 'year' ? DATASET.year : k === 'count' ? DATASET.count : k === 'label' ? DATASET.label : k === 'prev' ? DATASET.year - 1 : el.textContent;
  });
  document.querySelectorAll('[data-ds-base]').forEach(el => { el.hidden = !DATASET.custom; });
}
export const BASE_DATASET = BASE;
