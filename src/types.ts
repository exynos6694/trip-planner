export type TravelMode = 'WALK' | 'TRANSIT' | 'DRIVE' | 'BICYCLE';

export type PlaceCategory =
  | 'sight'
  | 'food'
  | 'cafe'
  | 'shopping'
  | 'hotel'
  | 'activity'
  | 'transport'
  | 'etc';

export interface OpeningPoint {
  day: number; // 0 = 일요일
  hour: number;
  minute: number;
}

export interface OpeningPeriod {
  open: OpeningPoint;
  close?: OpeningPoint | null;
}

export interface Place {
  id: string;
  /** 구글 장소 ID */
  placeId?: string;
  /** OpenStreetMap ID (예: N123, W456) */
  osmId?: string;
  name: string;
  /** 현지(일본어 등) 상호 — 타베로그 검색용. 한 번 찾으면 저장해 둔다 */
  localName?: string;
  address?: string;
  lat: number;
  lng: number;
  category: PlaceCategory;
  rating?: number;
  ratingCount?: number;
  priceLevel?: number;
  photoUrl?: string;
  mapsUrl?: string;
  website?: string;
  phone?: string;
  hours?: string[];
  periods?: OpeningPeriod[];
  summary?: string;
  /** 고정 방문 시각 "HH:MM" */
  fixedTime?: string;
  /** 머무는 시간(분) */
  duration: number;
  memo?: string;
  /** 1인 예상 비용 (현지 통화) */
  cost?: number;
  visited?: boolean;
  /** 다음 장소까지 이동수단 (없으면 여행 기본값) */
  modeToNext?: TravelMode;
  /** AI가 알려준 '이전 장소에서 오는 방법' (일정에 넣을 때 legNotes로 옮겨지고 지워짐) */
  aiMove?: AIMove;
  /** 추가한 사람 (공유 모드) */
  by?: string;
}

export interface AIMove {
  text?: string;
  min?: number;
  mode?: TravelMode;
}

/** 구간별 이동 안내 (AI 등). 키: `${출발장소id}>${도착장소id}` */
export interface LegNote {
  text: string;
  min?: number;
  mode: TravelMode;
  at: number;
}

export interface Day {
  id: string;
  title?: string;
  /** 하루 시작 시각 "HH:MM" */
  startTime: string;
  places: Place[];
  note?: string;
}

export interface Leg {
  durationSec: number;
  distanceM: number;
  /** 인코딩된 폴리라인 */
  path?: string;
  /** google: 구글 경로, osrm: 무료 경로(OpenStreetMap), ai: AI 안내, estimate: 직선거리 추정 */
  source: 'google' | 'osrm' | 'ai' | 'estimate';
  at: number;
}

export type ExpenseCategory = 'food' | 'transport' | 'lodging' | 'sight' | 'shopping' | 'etc';

export interface Expense {
  id: string;
  title: string;
  amount: number;
  currency: string;
  /** 적은 때의 환율 (1 currency = rate 홈 통화). 없으면 여행의 지금 환율을 따른다 */
  rate?: number;
  category: ExpenseCategory;
  paidBy?: string;
  split: string[];
  date: string;
  memo?: string;
  /** 교통패스·예약에서 옮겨 적은 지출이면 그 id */
  srcId?: string;
  createdAt: number;
  by?: string;
}

/** 송금 완료 기록: from이 to에게 amount(홈 통화)를 보냈다 */
export interface Settlement {
  id: string;
  from: string;
  to: string;
  amount: number;
  at: number;
  by?: string;
}

export interface ChecklistItem {
  id: string;
  text: string;
  /** 혼자 쓸 때의 체크 (함께 쓰기에서는 checks를 쓴다) */
  done: boolean;
  group: string;
  by?: string;
  /** 함께 쓰기: 챙긴 사람 이름 → 체크한 시각. 각자 따로 체크한다 */
  checks?: Record<string, number>;
  /** 이 사람만 챙길 항목 (없으면 모두가 각자 챙길 항목) */
  owner?: string;
}

export type ReservationKind = 'flight' | 'hotel' | 'train' | 'bus' | 'car' | 'tour' | 'restaurant' | 'etc';

export interface Reservation {
  id: string;
  kind: ReservationKind;
  title: string;
  start?: string; // datetime-local
  end?: string;
  code?: string;
  address?: string;
  memo?: string;
  cost?: number;
  currency?: string;
  by?: string;
}

/** 패스로 타지만 일정에는 없는 탑승 (공항 왕복 등) */
export interface PassRide {
  id: string;
  title: string;
  /** 1인 1회 요금 (현지 통화) */
  fare: number;
  count?: number;
}

/** 교통패스 (손익 계산용) */
export interface TransitPass {
  id: string;
  name: string;
  /** 1인 가격 */
  price: number;
  currency: string;
  /** 쓰기 시작하는 일차 (0부터) */
  startDay: number;
  /** 유효 일수 */
  days: number;
  rides: PassRide[];
  /** 이 패스로 못 타는 구간. 키: `${출발장소id}>${도착장소id}` */
  skip?: Record<string, true>;
  by?: string;
}

export interface ChatMsg {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  at: number;
  error?: boolean;
}

export interface Destination {
  name: string;
  lat: number;
  lng: number;
  placeId?: string;
  address?: string;
  countryCode?: string;
}

export interface Trip {
  id: string;
  title: string;
  emoji?: string;
  destination: Destination;
  startDate: string; // YYYY-MM-DD
  endDate: string;
  travelers: string[];
  localCurrency: string;
  homeCurrency: string;
  /** 1 현지통화 = rate 홈통화 */
  rate?: number;
  rateUpdatedAt?: number;
  manualRate?: boolean;
  /** 총 예산 (홈 통화) */
  budget?: number;
  defaultMode: TravelMode;
  days: Day[];
  wishlist: Place[];
  expenses: Expense[];
  /** 정산에서 송금을 마친 기록 */
  settlements?: Settlement[];
  checklist: ChecklistItem[];
  reservations: Reservation[];
  notes: string;
  legs: Record<string, Leg>;
  legNotes?: Record<string, LegNote>;
  /** 교통패스 손익 계산 */
  passes?: TransitPass[];
  /** 직접 적은 구간 요금 (1인, 현지 통화). 키는 legNotes와 같다 */
  fares?: Record<string, number>;
  chat: ChatMsg[];
  coverUrl?: string;
  /** 여행을 만든 사람 (공유 모드) */
  createdBy?: string;
  createdAt: number;
  updatedAt: number;
}

/** baze: BAZE API 게이트웨이 (키 하나로 Claude·GPT·Gemini 등) */
export type AIProvider = 'baze' | 'anthropic' | 'openai' | 'gemini' | 'custom';

export type MapEngine = 'free' | 'google';

export interface Settings {
  /** free: OpenFreeMap(무료, 키 없음) / google: 구글 지도(키 필요) */
  mapEngine: MapEngine;
  /** 지도를 직접 골랐는지 (안 골랐으면 함께 쓰는 구글 키가 있을 때 구글 지도) */
  mapEngineSet?: boolean;
  mapsKey: string;
  mapId: string;
  theme: 'system' | 'light' | 'dark';
  homeCurrency: string;
  defaultMode: TravelMode;
  defaultDuration: number;
  aiProvider: AIProvider;
  aiKeys: Record<AIProvider, string>;
  aiModels: Record<AIProvider, string>;
  customBaseUrl: string;
  claudeEffort: '' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';
}
