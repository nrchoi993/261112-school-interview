/* 어디서 돌고 있는지: 내 컴퓨터의 개발 서버(npm run dev)인지, 배포된 서버(Vercel·Netlify 등)인지
   - vite.config.js의 개발용 서버가 IV_LOCAL_DEV=1을 켜요. 이 값이 없으면 모두 '배포된 서버'로 봐요.
   - 그래서 Vercel·Netlify 어디에 배포해도 개발용 로그인·메모리 저장소·내부망 주소 허용이 절대 켜지지 않아요. */
export const isLocalDev = () => process.env.IV_LOCAL_DEV === '1';
