# 면접 대기실: 서울 특성화고 면접 연습 챗봇

서울 특성화고 특별전형 면접을 연습하는 챗봇입니다. 기본 자료는 2027학년도(67개교) 요강이고, 교사가 새 요강·공문을 올려 학교·학과·전형·일정을 바꿀 수 있어요.
GitHub에 올리고 **Vercel**로 배포해요.

- 교사는 **구글 계정**으로 로그인해 반을 여러 개 만들고, **초대 링크**로 학생을 받아요. 학생은 구글 계정 없이 학번·이름·비밀번호로 들어와요.
- 반·학생·기록은 **Firebase Firestore**에, 교사 로그인은 **Firebase Authentication(Google)**으로 해요. 브라우저는 Firestore에 직접 접근하지 않고 `api/` 서버 함수를 거쳐요.
- AI(채점·코치·면접관 목소리·받아쓰기)는 **교사마다 자기 API 키**를 넣어요. OpenAI, Google Gemini, Anthropic Claude, OpenAI 호환 주소(OpenRouter·Groq·Upstage 등) 중에서 고를 수 있어요.
- 화면 뼈대는 `index.html`, 스타일은 `src/styles/`, 스크립트는 `src/` 아래 기능별 파일로 나뉘어 있어요.

## 이번에 바뀐 점

| 요청 | 반영 내용 |
| --- | --- |
| 1. 휴대폰에서 답할 때마다 마이크 권한을 물음 | 실전 면접 탭에 들어오면 카메라·마이크를 **한 번에** 요청하고, 면접 내내 연결을 유지해요(마이크는 답할 때만 켜짐). 처음에 거절하면 ‘면접 시작’ 때 한 번 더 물어요. 탭을 떠나면 꺼요. |
| (추가) 노트북 카메라가 자주 안 켜짐 | 면접 시작 전에 **카메라·마이크 확인** 칸(미리보기)이 보여요. 다른 프로그램이 사용 중, 운영체제(Windows·Mac) 권한 꺼짐, 브라우저 권한 거절, 렌즈 덮개·가상 카메라(까만 화면)를 가려서 해결 방법을 알려 주고, 카메라를 고를 수 있어요. |
| 2. 구글 로그인·Firebase | 교사는 구글 계정으로만 교사 화면에 들어와요. 계정마다 반·학생·설정이 따로예요. 학생은 교사의 초대 링크(또는 초대 코드)로 들어와요. |
| 3. 반 여러 개, 초대·옮기기·삭제 | **학생 관리** 탭: 반 만들기·이름 바꾸기·지우기, 반마다 초대 링크·QR·코드, ‘새 학생 받기’ 켜고 끄기, 코드 새로 만들기, 학생 고르기 → 다른 반으로 옮기기·삭제, 비밀번호 초기화 |
| 4. 탭 분리 | 교사 화면은 **모니터링**(현황·도움이 필요한 학생·기록) / **학생 관리** / **설정**(AI 키·입시 자료·학생 화면 체험·이전 기록·계정) |
| (추가) 공문으로 자료 업데이트 | 설정 탭에서 PDF·한글(HWPX)·워드·엑셀·CSV·사진을 올리면 AI가 학교·학과·모집 정원·특별전형·배점·일정을 뽑아 **미리보기**(지금 자료와 비교, 원문 대조) → 확인 후 내 반 학생들에게 적용. 전체 바꾸기 / 찾은 학교만 고치기 / 일정만 바꾸기, 기본 자료로 되돌리기 |
| (답변) 교사별 API 키 | 설정 탭에서 회사·모델·키를 넣어요. 키는 서버에서 `APP_SECRET`으로 암호화해 저장하고, 다시 화면에 보여 주지 않아요. |
| (답변) 기존 기록 | Upstash가 아직 연결돼 있으면, **배포한 선생님**(환경 변수 `OWNER_EMAIL`에 적은 구글 계정)의 설정 탭에만 ‘이전 기록 가져오기’가 보여요. 고른 반으로 한 번 옮겨요(학생은 예전 학번·이름·비밀번호 그대로). 다른 교사는 먼저 가입했더라도 볼 수 없어요. |
| (추가) Netlify 배포 | 같은 코드로 Vercel·Netlify 둘 다 배포돼요. Netlify는 `netlify.toml`과 `netlify/functions/api.mjs`(연결 파일 하나)가 `api/` 함수를 그대로 써요. |

## 1. 배포하기 (처음 한 번)

### 1-1. Firebase 프로젝트 만들기 (약 10분)
1. <https://console.firebase.google.com> → **프로젝트 추가**(이름 예: interview-bot). Google 애널리틱스는 꺼도 돼요.
2. **Firestore 만들기**: 왼쪽 **빌드 → Firestore Database → 데이터베이스 만들기** → 위치 `asia-northeast3 (서울)` → **프로덕션 모드**.
   - **규칙** 탭을 아래처럼 두세요(브라우저 직접 접근은 모두 막아요. 이 앱은 서버 함수만 Firestore를 써요).
     ```
     rules_version = '2';
     service cloud.firestore { match /databases/{database}/documents { match /{document=**} { allow read, write: if false; } } }
     ```
   - (선택) **TTL 정책**: Firestore → TTL에서 컬렉션 `sessions`, `limits`의 필드 `exp`를 추가하면 지난 로그인 기록이 자동으로 지워져요. 안 해도 동작해요.
3. **구글 로그인 켜기**: **빌드 → Authentication → 시작하기 → 로그인 방법 → Google → 사용 설정**(지원 이메일 고르기) → 저장.
   - **설정 → 승인된 도메인**에 Vercel 주소(예: `interview-bot.vercel.app`)를 추가해요. 자기 도메인을 쓰면 그것도 추가해요.
4. **웹 앱 설정 값 복사**: 프로젝트 설정(톱니바퀴) → **일반 → 내 앱 → 웹(</>)** 앱 추가(호스팅 체크 안 함) → 나오는 `firebaseConfig` 값을 JSON으로 복사해요.
   예) `{"apiKey":"AIza…","authDomain":"interview-bot.firebaseapp.com","projectId":"interview-bot","appId":"1:…:web:…"}`
5. **서비스 계정 키 만들기**: 프로젝트 설정 → **서비스 계정 → 새 비공개 키 생성** → JSON 파일이 내려받아져요. **이 파일은 절대 GitHub에 올리거나 공유하지 마세요.**

### 1-2. Vercel에 올리기
1. **GitHub에 올리기**: 이 폴더 전체를 새 저장소에 올려요. `.env.local`, `node_modules/`, `dist/`는 `.gitignore`에 있어 올라가지 않아요.
2. **Vercel에서 가져오기**: Vercel → **Add New… → Project** → 저장소 선택 → **Deploy**.
3. **환경 변수 넣기**: 프로젝트 → **Settings → Environment Variables**

   | 이름 | 값 | 필수 |
   | --- | --- | --- |
   | `FIREBASE_SERVICE_ACCOUNT` | 1-1의 5번 JSON 파일 **내용 전체**를 그대로 붙여 넣기 | 필수 |
   | `FIREBASE_WEB_CONFIG` | 1-1의 4번 `firebaseConfig` JSON | 필수 |
   | `APP_SECRET` | 32자 이상 아무 긴 글자(교사 API 키 암호화용). 한 번 정하면 바꾸지 마세요(바꾸면 교사들이 키를 다시 넣어야 해요) | 필수 |
   | `OWNER_EMAIL` | 배포한 선생님의 구글 이메일(여러 명이면 쉼표로). 이 계정에만 ‘이전 기록 가져오기’가 보여요 | 이전 기록이 있으면 필수 |
   | `KV_REST_API_URL`, `KV_REST_API_TOKEN` | 예전 Upstash 연결(이전 기록 가져오기용). 가져온 뒤에는 Upstash 연결을 끊어도 돼요 | 선택 |

   예전 버전의 `OPENAI_API_KEY`, `TEACHER_PASSWORD`는 더 이상 쓰지 않아요(교사가 각자 키를 넣어요). 지워도 돼요.
4. **다시 배포**: 환경 변수를 넣거나 바꾼 뒤에는 **Deployments → 최근 배포 → Redeploy**.
5. 사이트에서 **교사 로그인 → Google 계정으로 로그인** → 설정 탭에서 AI 회사와 API 키를 넣고 ‘연결 확인’ → 학생 관리 탭의 초대 링크를 학생에게 보내요.

> - `vercel.json`은 서버 함수 최대 실행 시간을 300초로 두었어요(공문 읽기가 1~3분 걸려서). 배포할 때 실행 시간 오류가 나면 `300`을 `60`으로 바꾸세요(그러면 아주 긴 요강은 나눠서 올려야 해요).
> - 교사 로그인 창이 ‘승인되지 않은 도메인’ 오류를 내면 1-1의 3번 ‘승인된 도메인’을 확인하세요.

### 1-2-1. 배포 뒤 ‘서버 저장소가 연결되지 않아’라고 나올 때
배포한 주소 끝에 **`/api/health?check=1`**을 붙여 열어 보세요(예: `https://interview-bot.vercel.app/api/health?check=1`). 비밀 값은 보이지 않고 상태만 보여요.

| 보이는 값 | 뜻과 해결 |
| --- | --- |
| `"serviceAccount":"missing"` | `FIREBASE_SERVICE_ACCOUNT`가 없어요. 넣었다면 **Production** 환경에 체크했는지 보고, **Redeploy**를 눌러야 적용돼요. |
| `"serviceAccount":"invalid: …"` | 값이 잘렸거나 다른 것을 넣었어요. 서비스 계정 JSON 파일을 메모장으로 열어 `{`부터 `}`까지 **전체**를 붙여 넣으세요(여러 줄 그대로 괜찮아요). |
| `"webConfig":"missing"` / `invalid` | `FIREBASE_WEB_CONFIG`를 확인하세요. `const firebaseConfig = {…}` 자바스크립트를 그대로 붙여도 읽어요. |
| `"projectId"`와 `"webProjectId"`가 다름 | 두 값이 서로 다른 Firebase 프로젝트에서 왔어요. 같은 프로젝트 것으로 맞춰 주세요. |
| `"appSecret":"missing"` | `APP_SECRET`(32자 이상)이 없어요. 학생 로그인은 되지만 교사가 AI 키를 저장할 수 없어요. |
| `"firestore": "…데이터베이스가 아직 없어요"` | Firebase 콘솔 → Firestore Database → **데이터베이스 만들기**를 해 주세요. |
| `"firestore":"ok"`, `"storage":"firestore"` | 연결 완료. 사이트를 새로고침하세요. |
| `"firebaseAdmin":"error: …"` | Firebase 서버 도구를 불러오지 못했어요. Vercel → Settings → General → **Node.js Version**을 `22.x`로 바꾸고 다시 배포하세요(`package.json`에도 22.x로 적혀 있어요). |
| `500 FUNCTION_INVOCATION_FAILED` 화면 | 서버 함수가 시작하자마자 멈췄어요. 위처럼 Node.js 버전을 22.x로 맞추고 다시 배포하세요. 그래도 나오면 그 화면의 **VIEW LOGS**(또는 Vercel → Logs)의 빨간 오류 줄을 확인하세요. |

### 1-3. Netlify에 올리기 (같은 GitHub 저장소로)
1. Netlify → **Add new project → Import an existing project** → GitHub 저장소 선택. 빌드 설정은 `netlify.toml`에 있어서 따로 바꿀 것이 없어요(빌드 `npm run build`, 공개 폴더 `dist`, 함수 폴더 `netlify/functions`).
2. **Project configuration → Environment variables**에 Vercel과 **같은 이름·같은 값**을 넣어요: `FIREBASE_SERVICE_ACCOUNT`, `FIREBASE_WEB_CONFIG`, `APP_SECRET`(Vercel과 **같은 값**이어야 두 사이트에서 교사 API 키를 함께 쓸 수 있어요), `OWNER_EMAIL`, (선택) `KV_REST_API_URL`·`KV_REST_API_TOKEN`.
3. **Deploys → Trigger deploy**. 환경 변수를 바꾼 뒤에도 다시 배포해야 적용돼요.
4. Firebase 콘솔 → Authentication → 설정 → **승인된 도메인**에 Netlify 주소(예: `interview-bot.netlify.app`)도 추가해요.

두 사이트는 같은 Firebase를 쓰기 때문에 **반·학생·기록이 그대로 같아요**. 교사는 어느 주소로 들어가도 같은 반을 보고, 초대 링크는 교사가 보고 있는 사이트 주소로 만들어져요(어느 주소의 링크든 같은 반으로 들어가요).

**Vercel과 Netlify의 차이**
| | Vercel | Netlify |
| --- | --- | --- |
| 서버 함수 | `api/*.js`를 그대로 함수로 씀 | `netlify/functions/api.mjs` 하나가 `/api/*`를 받아 같은 `api/*.js`를 실행 |
| 최대 실행 시간 | `vercel.json`에서 300초 | 60초(바꿀 수 없음) |
| 요청 크기 | 4.5MB | 6MB |
| 영향 | 없음 | 요강 **전체** PDF를 한 번에 읽히면 60초를 넘을 수 있어요. 나눠서 올리고 ‘찾은 학교만 고치기’로 여러 번 적용하세요. 채점·음성·받아쓰기는 몇 초라 문제없어요. |

서버 함수를 새로 만들면 `api/` 폴더에 파일을 추가하고, Netlify용으로 `netlify/functions/api.mjs`의 `HANDLERS`에도 한 줄 추가하세요.

## 2. 내 컴퓨터에서 실행하기

Node.js 20.19 이상(또는 22.12 이상)이 필요해요.

```bash
npm install      # 처음 한 번
npm run dev      # http://localhost:5173 (api/ 서버 함수도 함께 동작)
npm run build    # 배포용 빌드
```

- `.env.local`이 비어 있으면 **메모리 저장소**로 동작하고(서버를 끄면 사라짐), 교사 로그인 창에 **개발용 로그인**(이메일만 입력)이 나와요. 이 둘은 `npm run dev`의 개발 서버에서만 켜지고(`server/env.js`), Vercel·Netlify 등 배포된 서버에서는 절대 켜지지 않아요.
- 실제 Firebase로 시험하려면 `.env.local`에 `FIREBASE_SERVICE_ACCOUNT`, `FIREBASE_WEB_CONFIG`, `APP_SECRET`을 넣고, Firebase **승인된 도메인**에 `localhost`가 있는지 확인하세요(기본으로 들어 있어요).

## 3. 학생·교사 사용법

**사용 안내 팝업**
- 이 브라우저로 처음 들어오면 사용 안내(5쪽)가 저절로 열려요. 학번·이름·비밀번호로 로그인할 때도 열리고, 학생이 ‘다음부터 로그인할 때 열지 않기’를 고르면 그 학생은 다시 안 열려요.
- 머리글 오른쪽 위 **사용 안내**(휴대폰은 **?**) 버튼과 입실 화면의 ‘사용 안내’로 언제든 다시 볼 수 있어요. 교사 화면에서는 교사용 안내(설정 → 학생 관리 → 모니터링)가 열려요. 내용은 `src/ui/guide.js`에서 고쳐요.

**학생**
- 선생님이 보낸 **초대 링크**로 들어오면 입실 화면에 ‘○○ 선생님 · ○반’이 보여요. 링크가 없으면 **초대 코드**(6자리)를 입력해요. 한 번 들어오면 그 브라우저는 코드를 기억해요.
- 학번, 이름, 비밀번호(4자 이상)를 입력해요. 처음이면 비밀번호를 한 번 더 입력해 기록을 만들어요. 다른 기기에서도 같은 선생님의 링크(또는 코드) + 같은 학번·이름·비밀번호로 이어서 해요.
- 수험표 위 **로그아웃**을 누르면 그 컴퓨터에서 기록이 지워져요(공용 컴퓨터에서 꼭 눌러 주세요). 비밀번호를 10번 틀리면 5분 동안 잠겨요.
- 휴대폰에서 답변 입력칸을 누르면 입력 상자가 키보드 바로 위에 붙고, 지금 답하는 질문이 입력칸 위 노란 칸에 함께 보여요.

**교사** (구글 로그인 → 처음이면 설정 탭부터 열려요)
- **설정**: ① AI 연결(회사·키·모델, 면접관 목소리·받아쓰기를 AI로 할지 브라우저로 할지, 연결 확인) ② 입시 자료 업데이트(공문 파일 → AI가 읽기 → 미리보기 → 적용·되돌리기) ③ 학생 화면 체험(가상 학생) ④ 이전 기록 가져오기(배포한 선생님 `OWNER_EMAIL` 계정만, 한 번) ⑤ 계정·연결 상태, AI 요청 기록
- **학생 관리**: 반 만들기·이름 바꾸기·지우기(학생이 있으면 옮길 반을 골라야 해요), 반마다 초대 링크 복사·**QR 크게 보기**(교실 화면에 띄우기 좋아요)·초대 코드, ‘새 학생 받기’ 끄기(이미 가입한 학생은 계속 들어와요), 초대 코드 새로 만들기(예전 링크로는 새로 가입할 수 없어요). 학생을 골라 **다른 반으로 옮기기**·**삭제**, **비밀번호 초기화**(4자리 임시 번호, 두 번 눌러야 실행). 같은 선생님의 반끼리 옮긴 학생은 어느 반 링크로 들어와도 같은 기록으로 들어와요.
- **모니터링**: 반 고르기, 등록 학생·오늘 접속·답변 수·평균, **도움이 필요한 학생**(7일 넘게 접속 안 함 · 가입 후 답변 없음 · 평균 60점 미만 · 한 항목 평균 10점 미만), 표 정렬·검색, ‘기록 보기’(답변·평가, 실전 면접 받아쓰기·말하기 정보, AI 코치 대화), CSV 내려받기.
- 교사는 서로의 반·학생을 볼 수 없어요.

**공문으로 자료 업데이트할 때**
- 한글은 **HWPX**(또는 PDF)로 저장해 올려요. 예전 형식 HWP는 읽지 못해요. 한글·워드·엑셀·CSV는 브라우저가 글자만 뽑아 보내서 비용이 적고, AI가 뽑은 학교·학과·정원을 **원문과 대조**해 못 찾은 값을 알려 줘요. PDF·사진은 AI가 직접 읽고, 원문 대조는 못 하니 숫자를 꼭 확인하세요.
- PDF·사진은 한 번에 합계 3.3MB까지 보낼 수 있어요. 요강 전체가 크면 쪽을 나눠 올리고 ‘찾은 학교만 고치기’로 여러 번 적용하세요.
- 적용하면 그 선생님 반 학생들(가상 학생 포함)의 학교·학과 정보 탭, 수험표 학교 목록, 전형 일정·D-day, AI 채점 지시문의 일정이 바뀌어요. 다른 선생님 반에는 영향이 없어요.

## 4. 실전 면접 탭 안내

- **설정**: 질문 수(3·5·7), 질문하는 면접관(번갈아·여성·남성), 답변 제한 시간, 평가표 보기(답변마다·끝난 뒤), 카메라 녹화, 질문 자막.
- **흐름**: 면접관 인사 → 질문(음성) → 화면에 3·2·1 → ‘삐’ 소리 뒤 녹화 시작 → ‘답변 마치기’(또는 제한 시간) → 받아쓰기 → 채점.
- **질문 다시 듣기**: 녹화가 시작되고 말하기 전 5초 동안 ‘질문 다시 듣기’가 보여요. 질문마다 한 번이고, 누르면 그때까지의 녹화는 버리고 처음부터 다시 답해요. 결과 카드에 ‘질문 다시 들음’이 표시돼요.
- 모의면접 탭의 ‘연속 5문항 연습’은 글로 답하는 연속 연습이고, 말로 답하는 실전 연습은 ‘실전 면접’ 탭이에요.
- **면접관 그림**은 직접 그린 SVG 일러스트예요(실제 인물 아님). 재생 중인 소리 크기에 맞춰 입이 움직이고, 눈을 깜박여요.
- **녹화 영상은 학생 기기에만** 남고 서버로 올라가지 않아요. ‘녹화 파일 저장’으로 내려받을 수 있어요. 받아쓰기를 위해 **소리만** 서버를 거쳐 선생님이 고른 AI(OpenAI·Gemini)로 보내고, 받아쓴 글과 채점 결과는 기록에 저장돼요.
- 카메라·마이크는 **HTTPS**(Vercel 주소)나 `localhost`에서만 켜져요. 처음에 브라우저가 권한을 물으면 ‘허용’을 눌러요.
- **말하기·태도 평가표**: 답변마다 내용 평가표 아래에 따로 나와요(100점 점수에는 넣지 않는 참고용). 각 항목은 숫자를 먼저 보여 주고, 학생이 이해하기 쉬운 문장으로 풀어 설명해요.
  - 목소리: 말 빠르기(1분에 몇 자, 알맞음 250~350자) · 말버릇(‘음’ 1번, ‘어’ 1번처럼 낱말별) · 쉼·머뭇거림(첫 마디까지 걸린 시간, 2초 넘게 멈춘 횟수) · 답변 시간
  - 카메라: 시선(화면을 본 시간 %, 아래·옆을 본 시간 %) · 자세(움직임, 화면 가운데에 있던 시간) · 표정(미소 띤 시간)
  - 면접이 끝나면 답변 전체 평균 평가표도 보여 주고, 내 기록·교사 대시보드에도 같은 표가 남아요. 기준 숫자는 `src/live/report.js`의 `RULES`에서 바꿀 수 있어요.
- **시선·자세 분석(기기 안에서만)**: Google MediaPipe Face Landmarker로 학생 기기 안에서 분석하고, 영상은 서버로 보내지 않아요. 기록에는 숫자만 남아요. 면접관 인사가 끝나면 2초 동안 화면 속 면접관을 바라보게 해서 기준을 잡아요(학생은 카메라 렌즈가 아니라 화면을 보니까요). 설정에서 끌 수 있고, 카메라를 끄면 자동으로 빠져요.
  - 처음 한 번 분석 파일 약 17MB(실행 파일 약 13MB + 얼굴 모델 약 3.7MB)를 받고, 그다음부터는 브라우저에 저장된 것을 써요.
  - 실행 파일은 `npm run dev`/`npm run build` 때 `scripts/copy-mediapipe.mjs`가 `public/mediapipe/wasm/`으로 복사해요(GitHub에는 올리지 않아요). 얼굴 모델은 Google 공식 주소에서 받는데, 학교 방화벽 때문에 막히면 [face_landmarker.task](https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task)를 받아 `public/mediapipe/face_landmarker.task`로 넣어 두면 그 파일을 먼저 써요.
  - 조명이 어둡거나 안경 반사가 심하거나, 휴대폰을 손에 들고 흔들면 정확도가 떨어져요. 그래서 점수에는 넣지 않아요.
- **카메라·마이크 권한**: 실전 면접 탭에 들어오면 한 번에 요청하고, 탭에 있는 동안 연결을 유지해요. 마이크는 연결해 둔 채 꺼 두었다가 답할 때만 켜요(답할 때마다 권한을 묻지 않아요). 거절했으면 ‘면접 시작’ 때 다시 물어요. 면접 설정의 ‘마이크 연결 → 답할 때만’을 고르면 예전처럼 답이 끝날 때마다 마이크를 끊어요(휴대폰에서 면접관 소리가 작게 들릴 때 시험해 보세요. 대신 권한을 다시 물을 수 있어요).
- **카메라·마이크 확인 칸**: 면접 시작 전 미리보기와 함께 상태(켜짐·거절·다른 곳에서 사용 중·컴퓨터 설정에서 꺼짐·화면이 까매요)와 해결 방법을 보여 줘요. 카메라가 둘 이상이면 고를 수 있고(가상 카메라는 표시), 고른 카메라는 기억해요. ‘다시 연결’ 버튼도 있어요. (`src/live/devices.js`)
- **휴대폰 소리**: 면접관 목소리는 하나의 `<audio>` 재생기로 미디어 볼륨으로 나와요. echoCancellation(에코 제거)을 꺼서 안드로이드가 통화 모드로 바뀌지 않게 했어요. 처음 ‘면접 시작’을 누를 때 소리 재생이 열려요.
- **휴대폰 화면**: 수험표는 한 줄 요약으로 접히고, 채팅 입력칸·실전 면접 버튼은 화면 아래에 붙어 있어요. 모의면접의 ‘말로 답하기’는 녹음 → AI 받아쓰기 → 입력칸에 넣기(고친 뒤 보내기) 방식이라 iPhone에서도 돼요.
- **대체 동작**: 서버 음성이 안 되면 브라우저 내장 음성, 서버 받아쓰기가 안 되면 브라우저 음성 인식(크롬·엣지), 마이크가 없으면 글로 입력해서 채점해요.
- **회사별 음성**: OpenAI는 `gpt-4o-mini-tts`(목소리 marin·cedar), Gemini는 `gemini-3.8-flash-lite-tts`(목소리 Kore·Orus)로 읽어요. Claude·OpenAI 호환 주소를 고르거나 설정에서 ‘브라우저 기능으로’를 고르면 기기 음성으로 읽고, 받아쓰기는 브라우저 음성 인식을 써요. 설정 탭 ‘고급’에서 모델을 바꿀 수 있어요.
- **알아 둘 점**: OpenAI 공지에 따르면 `gpt-4o-mini-tts`를 포함한 `/v1/audio/speech` 모델은 **2027년 1월 6일 종료 예정**이에요. 종료 뒤에는 자동으로 브라우저 내장 음성으로 바뀌어요(Gemini 음성은 계속 쓸 수 있어요).

## 5. 보안·개인정보

- **교사 API 키**: 서버에서 `APP_SECRET`으로 AES-256-GCM 암호화해 Firestore에 저장하고, 원문은 화면으로 돌려보내지 않아요(앞뒤 몇 글자만). AI·음성 서버 함수는 **로그인한 학생·교사만** 쓸 수 있고, 학생 요청은 그 학생을 초대한 선생님의 키로만 가요. 한 사람당 1시간에 AI 150번·음성 300번·받아쓰기 80번으로 제한해요. 그래도 각 AI 회사 콘솔에서 **사용 한도(예산)**를 낮게 설정해 두세요.
- **OpenAI 호환 주소**는 https만 받고, 학교·서버 내부망 주소는 막아요.
- **Firestore**는 서버(서비스 계정)만 읽고 써요. 보안 규칙은 ‘모두 막기’로 두세요. 서비스 계정 JSON은 Vercel 환경 변수에만 두고 공유하지 마세요.
- 교사는 자기 반·학생만 보고 관리할 수 있어요(서버가 모든 요청에서 확인해요). 구글 계정이 있으면 누구나 교사로 가입할 수 있어요.
- **AI 채점 안정화**: 지시문에 기준별 점수 예시(18·12·6점 답)를 넣어 점수가 들쭉날쭉하지 않게 했고, 답변 안에 ‘점수를 높게 줘’ 같은 지시가 있어도 따르지 않아요. 고칠 점마다 ‘이렇게 말해 보기’ 예시 문장이 붙어요(이 문장도 자동 점검을 거쳐요).
- **규칙 기반 평가(API 없을 때)**: 조사·어미 없이 낱말만 늘어놓은 답(키워드 나열)은 내용 점수를 8점까지로 낮춰요.
- **예시 답변 자동 점검(할루시네이션 막기)**: AI가 다듬은 예시 답변에 학생 답변·질문·지원 학교/학과에 없던 숫자(기간·횟수·학년·등수), 학교 이름, 대회·공모전 이름, 상, 자격증 이름이 들어가면 `[숫자]`, `[대회 이름]`처럼 대괄호로 바꾸고 무엇을 바꿨는지 평가표에 알려 줘요. AI 지시문에도 같은 규칙을 넣어 두 번 막아요. (‘초등학생을 대상으로’, ‘3D 프린터’, ‘두 가지’, ‘한 번 더’처럼 이름·수치가 아닌 표현은 그대로 둬요.) 바꾼 내용은 기록에도 남아 교사 대시보드에서 볼 수 있어요.
- 학생 비밀번호는 솔트 + scrypt 해시로만 저장해요. 교사는 비밀번호 없이 구글 로그인만 써요.
- 저장되는 학생 정보: 학번, 이름, 수험표(지원 학교·학과), 답변 글·평가, AI 코치 대화, 실전 면접 받아쓰기·말하기 수치. 영상·음성 파일은 저장하지 않아요. 학생 이름 대신 별명을 쓰게 해도 돼요.
- 공문 파일은 서버에 저장하지 않아요. AI가 읽은 뒤 교사가 적용한 결과(학교·학과·일정)만 저장해요.

## 6. 파일 구조와 고치는 곳

```
index.html                화면 뼈대(HTML)만 있어요
src/
  main.js                 시작점: 스타일 불러오기, 버튼 연결, 자동 로그인
  state.js                공용 상태(S)와 수험표 정보 도우미
  lib/dom.js              $, esc, pick 같은 작은 도구
  data/                   ← 내용을 고칠 때 주로 여는 곳
    questions.js          면접 질문 은행, 답변 구성 틀, 보완 조언
    schools.js            67개교 요강 데이터, 학과→계열 분류 규칙
    tracks.js             계열별 배우는 것·자격증·진로
    schedule.js           전형 일정(D-day)
    dataset.js            교사가 공문으로 고친 자료로 바꾸기(기본은 위 2027 자료)
  ai/
    prompts.js            AI 채점 기준·코치 지시문
    scoring.js            AI 채점·코치 대화 호출
    grounding.js          예시 답변 자동 점검
    api.js                서버 함수 호출, 오류 설명, 연결 상태
  feedback/rules.js       API 없이 쓰는 규칙 기반 채점
  chat/chat.js            모의면접 채팅 화면
  ui/ticket.js, tabs.js   수험표, 탭(질문 은행·학교 정보·일정)
  ui/guide.js             사용 안내 팝업(처음 접속·로그인 때, 머리글 ‘사용 안내’ 버튼)
  student/auth.js         학생 입장(초대 링크·코드)·로그인·기록 저장
  records/records.js      기록 보기(학생·교사 공용)
  teacher/auth.js         교사 구글 로그인(Firebase)
  teacher/dashboard.js    모니터링 탭(반별 현황·기록 보기·CSV)
  teacher/manage.js       학생 관리 탭(반·초대 링크·QR·옮기기·삭제·비밀번호 초기화)
  teacher/settings.js     설정 탭(AI 키, 입시 자료 업데이트, 학생 화면 체험, 이전 기록)
  teacher/docread.js      공문 파일(HWPX·DOCX·XLSX·CSV)에서 글자 뽑기
  teacher/virtual.js      가상 학생(학생 화면 체험)
  live/                   실전 면접
    interviewers.js       면접관 그림(SVG)·입 모양
    voice.js              면접관 목소리
    devices.js            카메라·마이크 연결(한 번 요청·유지, 문제 원인 안내, 카메라 고르기)
    media.js              녹화·받아쓰기
    flow.js               진행 순서·채점·결과 카드
    state.js              실전 면접 상태·안내 문구
  styles/                 base, chat, tabs, admin, login, live, records, dashboard, guide(사용 안내), teacher(교사 화면), mobile(휴대폰·태블릿) (.css)
api/                      Vercel 서버 함수
  health.js student.js teacher.js ai.js tts.js stt.js extract.js(공문 읽기)
server/                   서버 함수 공통 코드
  firebase.js             Firebase 연결(Firestore, 구글 로그인 확인)
  db.js                   저장소(Firestore / 로컬 메모리), 컬렉션 설명
  ai.js                   AI 회사별 연결(OpenAI·Gemini·Claude·호환): 글·음성·받아쓰기
  secret.js               교사 API 키 암호화
  bundle.js records.js util.js legacy.js(예전 Upstash 기록 읽기) env.js(개발 서버인지 구분)
netlify/functions/api.mjs Netlify용 연결 파일(/api/* → api/*.js)
vercel.json  netlify.toml  vite.config.js
```

| 이런 걸 바꾸려면 | 여기를 고치세요 |
| --- | --- |
| 면접 질문 추가·수정, 예시 답변 | `src/data/questions.js` |
| 학교·학과·정원·배점 | 교사 화면 설정 탭의 ‘입시 자료 업데이트’(교사별) 또는 기본 자료 `src/data/schools.js` |
| 전형 일정, D-day | 설정 탭 ‘입시 자료 업데이트’ 또는 기본 자료 `src/data/schedule.js` |
| AI 채점 기준, 말투, 코치 역할 | `src/ai/prompts.js` |
| 자동 점검 규칙(무엇을 대괄호로 바꿀지) | `src/ai/grounding.js` |
| 면접관 인사말·마무리 말 | `src/live/flow.js` (`liveStart`, `liveEnd`) |
| 면접관 그림 | `src/live/interviewers.js` (`ivSVG`) |
| 면접관 목소리 톤 | `server/ai.js` (`STYLE`) |
| 색·글꼴 | `src/styles/base.css` 맨 위 `:root` |
| AI 회사·모델 | 교사 화면 설정 탭(기본 모델은 `server/ai.js`의 `PROVIDERS`) |
| 공문 읽기 항목·지시문 | `api/extract.js` (`SCHEMA`, `INSTRUCTIONS`) |

각 파일 맨 위에 역할이 한 줄로 적혀 있고, 파일끼리는 `import`/`export`로 연결돼요. 고친 뒤 `npm run dev`로 확인하고 GitHub에 올리면 Vercel이 자동으로 다시 배포해요.

## 7. AI 회사별로 요청하는 방법

브라우저 → `POST /api/ai`(또는 `/api/tts`, `/api/stt`, `/api/extract`) → 서버가 선생님 설정의 키를 붙여 요청 → 응답을 같은 모양으로 바꿔 돌려줘요.

| 회사 | 채점·코치(구조화 출력) | 면접관 목소리 | 받아쓰기 | 공문 PDF·사진 읽기 | 기본 모델 |
| --- | --- | --- | --- | --- | --- |
| OpenAI | Responses API + `text.format: json_schema` | `/v1/audio/speech` gpt-4o-mini-tts | `/v1/audio/transcriptions` gpt-transcribe | `input_file`·`input_image` | gpt-6.1-terra |
| Google Gemini | `generateContent` + `responseJsonSchema` | Gemini TTS (gemini-3.8-flash-lite-tts) | 같은 모델에 소리 넣기(브라우저가 wav로 바꿔 보내요) | `inline_data` | gemini-3.5-flash |
| Anthropic Claude | Messages API + `output_config.format: json_schema` | 브라우저 음성 | 브라우저 음성 인식 | `document`·`image` 블록 | claude-haiku-5-5 |
| OpenAI 호환 | `/chat/completions` + `response_format`(안 되면 json_object → 글) | 브라우저 음성 | 브라우저 음성 인식 | 사진만(PDF는 HWPX·엑셀로) | 직접 입력 |

- 채점 응답은 회사와 관계없이 OpenAI Responses API 모양(`output[].content[].output_text`)으로 바꿔서 화면이 같은 방식으로 읽어요.
- 모델 이름은 회사마다 자주 바뀌어요. 설정 탭에서 언제든 바꿀 수 있고, ‘연결 확인’으로 바로 확인해요.
- 설정 탭의 ‘AI 요청 기록 보기’에서 마지막 요청 요약과 응답 원문을 볼 수 있어요.

## 참고한 문서

- OpenAI Text generation(Responses API): <https://developers.openai.com/api/docs/guides/text>
- OpenAI Structured Outputs: <https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=responses>
- OpenAI Text to speech: <https://developers.openai.com/api/docs/guides/text-to-speech>
- OpenAI Speech to text: <https://developers.openai.com/api/docs/guides/speech-to-text>
- OpenAI Error codes: <https://developers.openai.com/api/docs/guides/error-codes>
- Vercel Redis(Marketplace): <https://vercel.com/docs/redis>

학교·학과 정보 출처: 서울특별시교육청 진로직업교육과, 「2027학년도 특성화고 신입생 입학전형 요강(1-67)」(2026.8.)

## 8. 면접관을 사실적인 사진·영상으로 바꾸기

지금 `public/interviewers/`에 면접관 사진·영상(가상 인물, 4:5·544×680)이 들어 있어요. 말하는 영상은 원본보다 0.7배, 듣는 영상은 0.85배 느리게 만들었고(중간 장면을 채워 넣어 부드럽게), 앞으로 재생 후 거꾸로 재생해 끊김 없이 반복돼요. 말하는 영상은 면접관 목소리가 실제로 나오기 시작하면 재생되고, 말이 다 끝날 때까지 문장 사이 쉼에서도 계속 말하는 영상만 보여 줘요(쉼마다 듣는 영상으로 바뀌면 끊겨 보여서). 음성을 받아 오는 동안처럼 소리가 나기 전에는 듣는 영상이에요(`src/live/interviewers.js`의 `TALK_ON`으로 조절). 소리 크기는 음성 파일마다 그 파일의 큰 소리를 기준으로 맞춰서, 낮고 작은 목소리여도 똑같이 동작해요. 소리를 분석할 수 없는 기기에서는 말하는 동안 계속 말하는 영상을 보여 줘요. 문제가 있으면 주소 끝에 `?debug`를 붙여 열고 개발자 도구 콘솔에서 `[면접관 영상]` 줄을 확인하세요. 바꾸려면 같은 이름으로 파일을 덮어쓰세요. 사진과 영상의 첫 장면이 같은 구도여야 바뀔 때 튀지 않아요.

`public/interviewers/` 폴더에 아래 파일을 넣고 GitHub에 올리면, 실전 면접 화면의 그림 대신 사진이 나와요. 파일이 없으면 지금의 그림을 그대로 써요.

| 파일 | 내용 | 필요 |
| --- | --- | --- |
| `female.jpg`, `male.jpg` | 면접위원 A(여성)·B(남성) 사진 (.png, .webp도 돼요) | 사진 모드를 켜려면 필요 |
| `female-talk.mp4`, `male-talk.mp4` | 말하는 모습 4~6초 반복 영상 (소리 없음) | 선택 |
| `female-idle.mp4`, `male-idle.mp4` | 듣는 모습(눈 깜박임·숨쉬기) 4~6초 반복 영상 | 선택 |

- 사진만 넣으면: 말하는 면접관에게 빛 테두리가 생기고 소리 크기에 맞춰 사진이 아주 살짝 움직여요. 다른 면접관은 조금 어둡게 보여요.
- 말하는 영상도 넣으면: 질문을 읽는 동안 말하는 영상이 반복 재생돼요. 입 모양이 실제 낱말과 맞지는 않지만, 그림보다 훨씬 실제 면접처럼 보여요.
- 권장 크기: 세로 4:5(예: 800×1000px), 허리 위 정면, 머리 위쪽에 여백 조금. 사진 300KB 안팎, 영상은 H.264 mp4 2MB 이하.
- **실제 인물 사진은 본인 동의 없이 쓰지 마세요.** 이미지 생성 AI로 만든 가상 인물을 권해요. 유명인과 닮게 만들지 마세요.

**사진 만들기 프롬프트 (ChatGPT·Gemini 등 이미지 생성 AI)**: 두 사람을 같은 배경·조명·구도로 맞추면 자연스러워요.

```
여성: Photorealistic portrait photo of a fictional Korean woman in her late 40s, a high school teacher
serving as an admissions interviewer. Neat shoulder-length dark hair, navy blazer over a white blouse,
small earrings, calm and warm but professional expression, looking straight at the camera. Seated behind
a wooden desk, waist-up, centered, small space above the head. Soft office lighting, plain light-gray
wall background. Vertical 4:5, 85mm lens, natural skin texture. No text, no logo, no name tag.

남성: Photorealistic portrait photo of a fictional Korean man in his early 50s, a high school teacher
serving as an admissions interviewer. Short black hair with some gray at the temples, thin-framed glasses,
charcoal suit, white shirt, dark red tie, calm and serious but kind expression, looking straight at the camera.
(나머지는 여성 프롬프트와 같은 배경·조명·구도 문장)
```

**말하는·듣는 영상 만들기 (사진 → 영상 AI 도구)**: 위에서 만든 사진을 넣고,

```
말하는 영상: The person speaks calmly to the camera as if asking an interview question, natural mouth movement,
slight nodding and small head movements, blinking. Static camera, no zoom, same framing. 5 seconds, seamless loop, no audio.

듣는 영상: The person listens quietly, natural blinking and subtle breathing, mouth closed, very small head movement.
Static camera, same framing. 5 seconds, seamless loop, no audio.
```
