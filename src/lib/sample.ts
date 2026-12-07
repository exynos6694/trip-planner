import type { Trip } from '../types';
import { createTrip, makePlace } from './trip';
import { addDays, today, uid } from './utils';

export const sampleTrip = (homeCurrency: string): Trip => {
  const start = addDays(today(), 21);
  const t = createTrip({
    title: '오사카 먹방 여행 (예시)',
    emoji: '🍜',
    destination: { name: '오사카', lat: 34.6937, lng: 135.5023, countryCode: 'JP', address: '일본 오사카부' },
    startDate: start,
    endDate: addDays(start, 2),
    travelers: ['나', '친구'],
    localCurrency: 'JPY',
    homeCurrency,
    budget: 1200000,
    defaultMode: 'TRANSIT',
  });
  t.rate = 9.2;
  t.days[0].title = '오사카 시내 핵심';
  t.days[0].startTime = '10:00';
  t.days[0].places = [
    makePlace({ name: '오사카성', lat: 34.6873, lng: 135.5262, category: 'sight', memo: '천수각 전망대는 오전에 덜 붐벼요', cost: 600 }, 90),
    makePlace({ name: '쿠로몬 시장', lat: 34.6655, lng: 135.5066, category: 'food', fixedTime: '12:30', memo: '참치·성게 꼬치, 와규 꼬치', cost: 3000 }, 70),
    makePlace({ name: 'Lilo Coffee Roasters', lat: 34.6722, lng: 135.4996, category: 'cafe', memo: '아메리카무라 스페셜티 커피', cost: 700 }, 40),
    makePlace({ name: '신사이바시스지 상점가', lat: 34.674, lng: 135.5013, category: 'shopping', memo: '드럭스토어 쇼핑', cost: 5000 }, 90),
    makePlace({ name: '도톤보리', lat: 34.6687, lng: 135.5013, category: 'sight', fixedTime: '18:30', memo: '글리코상 앞 인증샷 + 타코야키', cost: 2500 }, 90),
  ];
  t.days[1].title = '유니버설 스튜디오';
  t.days[1].startTime = '08:00';
  t.days[1].places = [
    makePlace({ name: '유니버설 스튜디오 재팬', lat: 34.6654, lng: 135.4323, category: 'activity', memo: '익스프레스 패스 미리 구매, 닌텐도 월드 정리권 확인', cost: 9800 }, 540),
    makePlace({ name: '우메다 스카이 빌딩 공중정원', lat: 34.7053, lng: 135.4896, category: 'sight', memo: '야경 명소', cost: 2000 }, 60),
  ];
  t.days[2].title = '신세카이 & 출국';
  t.days[2].places = [
    makePlace({ name: '츠텐카쿠', lat: 34.6525, lng: 135.5063, category: 'sight', memo: '신세카이 쿠시카츠 골목', cost: 1000 }, 60),
    makePlace({ name: '아베노 하루카스 300', lat: 34.646, lng: 135.5136, category: 'sight', cost: 2000 }, 60),
    makePlace({ name: '간사이 국제공항', lat: 34.432, lng: 135.2304, category: 'transport', fixedTime: '17:00' }, 30),
  ];
  t.wishlist = [makePlace({ name: '나라 공원 (사슴공원)', lat: 34.685, lng: 135.843, category: 'sight', memo: '시간 남으면 반나절' }, 180)];
  t.reservations = [
    { id: uid(), kind: 'flight', title: '인천 → 간사이 KE723', start: `${start}T08:10`, end: `${start}T09:55`, code: 'ABC123' },
    { id: uid(), kind: 'hotel', title: '난바 호텔 (2박)', start: `${start}T15:00`, end: `${addDays(start, 2)}T11:00`, address: '오사카 난바' },
  ];
  t.expenses = [
    { id: uid(), title: '항공권', amount: 380000, currency: homeCurrency, category: 'transport', paidBy: '나', split: ['나', '친구'], date: today(), createdAt: Date.now() },
    { id: uid(), title: '호텔 2박', amount: 32000, currency: 'JPY', category: 'lodging', paidBy: '친구', split: ['나', '친구'], date: today(), createdAt: Date.now() },
  ];
  return t;
};
