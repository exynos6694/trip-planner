// 앱의 일정 계산·캘린더 코드를 서버용 한 파일(server/ics.mjs)로 묶는다.
// 서버의 캘린더 구독 주소가 앱과 똑같은 시간표를 내보내도록.
import { build } from 'rolldown';

await build({
  input: 'src/lib/ics.ts',
  platform: 'node',
  logLevel: 'warn',
  output: {
    file: 'server/ics.mjs',
    format: 'esm',
    banner: '// 자동 생성 파일: npm run build 때 scripts/build-ics.mjs가 src/lib/ics.ts에서 만든다. 직접 고치지 마세요.',
  },
});
console.log('server/ics.mjs built');
