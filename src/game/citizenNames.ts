import { CITIZEN_JOB_DEFINITIONS } from '../data/registry';
import type {
  CitizenEventKind,
  CitizenJobDefinition,
  CitizenMood,
  SeasonType,
  TimeOfDayMode,
  WeatherType,
} from '../types/world';

/**
 * 중복 없는 한국인 이름 생성기 및 시민 직업 · 기분 · 대사 사전
 *
 * - 성씨(28종)와 2글자 이름(46종) + 외자 이름(16종)을 조합해
 *   약 1,736개의 자연스러운 한국인 이름을 생성합니다.
 * - Set<string> 기반으로 마을 내 시민 이름이 절대 중복되지 않도록 보장합니다.
 */

const KOREAN_SURNAMES: readonly string[] = [
  '김', '이', '박', '최', '정', '강', '조', '윤', '장', '임',
  '한', '오', '서', '신', '권', '황', '안', '송', '류', '전',
  '홍', '고', '문', '양', '손', '배', '백', '허',
];

const TWO_CHAR_GIVEN_NAMES: readonly string[] = [
  '민수', '서연', '지훈', '하은', '도윤', '서윤', '시우', '지우',
  '예준', '수아', '주원', '지아', '현우', '채원', '유준', '다은',
  '건우', '소율', '우진', '지유', '선우', '유진', '준서', '하윤',
  '연우', '은서', '민재', '나은', '태윤', '윤서', '승현', '가은',
  '시현', '채은', '지호', '아린', '은우', '혜원', '성민', '보라',
  '준호', '소희', '재원', '다인', '태호', '수빈',
];

const ONE_CHAR_GIVEN_NAMES: readonly string[] = [
  '민', '솔', '윤', '별', '빈', '봄', '결', '진',
  '준', '현', '율', '담', '린', '호', '원', '찬',
];

/** 대표 SD 시민 스프라이트 개수 (citizen_01.png ~ citizen_06.png) */
export const CITIZEN_SPRITE_COUNT = 6;

/** 성능을 위한 맵 위 동시 보행 시민 최대 상한 */
export const MAX_VISIBLE_CITIZENS = 18;

/** 비 올 때 사용할 파스텔 컬러 우산 팔레트 */
export const PASTEL_UMBRELLA_COLORS: readonly number[] = [
  0xf28b82, // 파스텔 코랄
  0xf7d070, // 버터 옐로우
  0x81c995, // 파스텔 민트
  0x8ab4f8, // 하늘 파스텔
  0xc58af9, // 라벤더
  0xffb38a, // 피치
];

/** 겨울에 두를 따뜻한 목도리 색상 팔레트 */
export const WINTER_SCARF_COLORS: readonly number[] = [
  0xd95d52, // 크리스마스 레드
  0x4b8f68, // 포레스트 그린
  0xe5a93b, // 머스타드 골드
  0x7c9ec2, // 스노우 블루
  0xd98aa8, // 로즈 핑크
  0xc97b4b, // 시나몬
];

/** 100종 한국어 시민 직업 정의 목록 (src/data/citizenJobs.json 연동) */
export const CITIZEN_JOBS: readonly CitizenJobDefinition[] =
  CITIZEN_JOB_DEFINITIONS;

/** 인덱스에 따라 100종 직업을 고르게 배정합니다. */
export function pickCitizenJob(index: number): CitizenJobDefinition {
  const safeIdx =
    ((Math.floor(index) % CITIZEN_JOBS.length) + CITIZEN_JOBS.length) %
    CITIZEN_JOBS.length;
  return CITIZEN_JOBS[safeIdx];
}

/** 기분별 한국어 표시 정보 */
export const MOOD_LABELS: Record<CitizenMood, { label: string; emoji: string }> = {
  happy: { label: '행복해요', emoji: '😊' },
  excited: { label: '신나요', emoji: '✨' },
  relaxed: { label: '여유로워요', emoji: '☕' },
  cozy: { label: '포근해요', emoji: '🧣' },
};

/**
 * 현재 사용 중인 이름 Set을 받아 절대 중복되지 않는 한국인 이름을 생성합니다.
 * 외자 이름은 `최 민`, `한 솔`처럼 가독성 좋게 띄어쓰기를 적용합니다.
 */
export function generateUniqueKoreanName(usedNames: Set<string>): string {
  // 최대 80회 무작위 조합 시도 (외자 약 22% 비율)
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const surname =
      KOREAN_SURNAMES[Math.floor(Math.random() * KOREAN_SURNAMES.length)];
    const isSingleChar = Math.random() < 0.22;

    let candidate: string;
    if (isSingleChar) {
      const given =
        ONE_CHAR_GIVEN_NAMES[
          Math.floor(Math.random() * ONE_CHAR_GIVEN_NAMES.length)
        ];
      candidate = `${surname} ${given}`;
    } else {
      const given =
        TWO_CHAR_GIVEN_NAMES[
          Math.floor(Math.random() * TWO_CHAR_GIVEN_NAMES.length)
        ];
      candidate = `${surname}${given}`;
    }

    if (!usedNames.has(candidate)) {
      usedNames.add(candidate);
      return candidate;
    }
  }

  // 매우 드문 충돌 시 전체 조합을 순회해 빈 이름 탐색
  for (const surname of KOREAN_SURNAMES) {
    for (const given of TWO_CHAR_GIVEN_NAMES) {
      const candidate = `${surname}${given}`;
      if (!usedNames.has(candidate)) {
        usedNames.add(candidate);
        return candidate;
      }
    }
    for (const given of ONE_CHAR_GIVEN_NAMES) {
      const candidate = `${surname} ${given}`;
      if (!usedNames.has(candidate)) {
        usedNames.add(candidate);
        return candidate;
      }
    }
  }

  // 1,700명 초과 극한 상황에서도 중복 방지
  let seq = 2;
  while (usedNames.has(`한 솔 ${seq}`)) {
    seq += 1;
  }
  const fallback = `한 솔 ${seq}`;
  usedNames.add(fallback);
  return fallback;
}

/** 마을 인구수에 비례한 화면 표시 보행 시민 수를 계산합니다. */
export function getTargetVisibleCitizenCount(population: number): number {
  if (population <= 0) return 0;
  const scaled = Math.max(4, Math.round(population * 0.45));
  return Math.min(population, MAX_VISIBLE_CITIZENS, scaled);
}

/** 무작위 초기 기분 선택 */
export function pickRandomMood(): CitizenMood {
  const moods: CitizenMood[] = ['happy', 'excited', 'relaxed', 'cozy'];
  return moods[Math.floor(Math.random() * moods.length)];
}

/** 직업과 날씨·계절·시간대를 반영한 따뜻한 한국어 대화 문구를 생성합니다. */
export function buildCitizenDialogue(params: {
  name: string;
  job: string;
  season: SeasonType;
  weather: WeatherType;
  timeMode: TimeOfDayMode;
}): string {
  const { job, season, weather, timeMode } = params;

  const contextual: string[] = [];

  if (weather === 'drizzle' || weather === 'heavy_rain') {
    contextual.push(
      '빗소리가 참 포근하네요! 우산 쓰고 동네 한 바퀴 돌고 있어요.',
      '비 오는 날엔 따뜻한 빵집과 카페가 제일 인기랍니다.',
    );
  } else if (weather === 'snow' || weather === 'heavy_snow') {
    contextual.push(
      '눈이 소복소복 내리네요! 목도리 단단히 두르고 나왔어요.',
      '하얀 눈 덕분에 우리 마을이 동화 속처럼 예뻐졌어요!',
    );
  }

  if (timeMode === 'night') {
    contextual.push(
      '밤에 창문 불빛이 은은하게 켜지니 마을이 정말 아늑해요.',
      '별빛 아래 산책하는 기분이 최고예요!',
    );
  } else if (timeMode === 'sunset') {
    contextual.push(
      '노을빛에 물든 지붕들이 너무 따뜻하고 예쁘지 않나요?',
    );
  }

  if (season === 'winter') {
    contextual.push('겨울 공기가 상쾌해요! 크리스마스 분위기가 물씬 나네요.');
  } else if (season === 'spring') {
    contextual.push('봄바람이 살랑살랑 불어서 산책하기 딱 좋은 날이에요.');
  } else if (season === 'autumn') {
    contextual.push('선선한 가을바람에 마을 풍경이 그림 같아요!');
  }

  const jobLines: string[] = [
    `${job} 일을 하며 우리 마을이 점점 커지는 걸 보는 게 제일 뿌듯해요.`,
    '시장님 덕분에 골목길이 깨끗하고 걷기 정말 좋아졌어요!',
    '오늘도 이웃들과 인사 나누며 즐겁게 보내고 있답니다.',
  ];

  const pool = [...contextual, ...jobLines];
  return pool[Math.floor(Math.random() * pool.length)];
}

/** 시민 간 6종 자율 상호작용 메타데이터 (이모지 및 한국어 소식 템플릿) */
export const AUTONOMOUS_EVENT_META: Record<
  CitizenEventKind,
  {
    icon: string;
    bubbleA: string;
    bubbleB: string;
    hasFlash?: boolean;
    formatNews: (nameA: string, nameB: string) => string;
    formatActivity: (partnerName: string) => string;
  }
> = {
  greet: {
    icon: '👋',
    bubbleA: '👋',
    bubbleB: '😊',
    formatNews: (a, b) => `${a}님과 ${b}님이 길에서 반갑게 인사를 나누었어요.`,
    formatActivity: (p) => `${p}님과 반갑게 인사 중`,
  },
  chat: {
    icon: '💬',
    bubbleA: '💬',
    bubbleB: '😆',
    formatNews: (a, b) => `${a}님과 ${b}님이 동네 맛집 이야기를 나누며 웃고 있어요.`,
    formatActivity: (p) => `${p}님과 즐겁게 수다 중`,
  },
  highfive: {
    icon: '🙌',
    bubbleA: '🙌',
    bubbleB: '✨',
    formatNews: (a, b) => `${a}님과 ${b}님이 신나게 하이파이브를 했어요!`,
    formatActivity: (p) => `${p}님과 하이파이브!`,
  },
  coffee: {
    icon: '☕',
    bubbleA: '☕',
    bubbleB: '💛',
    formatNews: (a, b) => `${a}님과 ${b}님이 따뜻한 커피 한 잔을 나누어 마셨어요.`,
    formatActivity: (p) => `${p}님과 커피 타임`,
  },
  photo: {
    icon: '📸',
    bubbleA: '📸',
    bubbleB: '✌️',
    hasFlash: true,
    formatNews: (a, b) => `${a}님과 ${b}님이 예쁜 거리에서 함께 기념사진을 찍었어요!`,
    formatActivity: (p) => `${p}님과 기념사진 촬영`,
  },
  heart_walk: {
    icon: '💕',
    bubbleA: '💕',
    bubbleB: '🥰',
    formatNews: (a, b) => `${a}님과 ${b}님이 다정하게 나란히 산책하고 있어요.`,
    formatActivity: (p) => `${p}님과 다정하게 산책 중`,
  },
};

export const ALL_AUTONOMOUS_EVENT_KINDS: readonly CitizenEventKind[] = [
  'greet',
  'chat',
  'highfive',
  'coffee',
  'photo',
  'heart_walk',
];
