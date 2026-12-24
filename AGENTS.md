# townSimulation (리치타운) 프로젝트 개발 규칙

이 문서는 **townSimulation (리치타운)** 프로젝트의 모든 코드 작성, 리팩터링, 기능 확장 시 반드시 지켜야 하는 핵심 원칙을 정의합니다.

---

## 1. 언어 및 문서화 규칙
- **모든 화면 UI 텍스트(버튼, 레이블, 툴팁, 알림, 오류 메시지)는 자연스러운 한국어**로 작성한다.
- **모든 코드 주석(TSDoc, 인라인 주석)과 프로젝트 문서는 한국어**로 작성한다.
- 코드 식별자(파일명, 타입명, 변수명, 함수명, JSON `id`)는 영문 `camelCase` / `PascalCase` / `snake_case`를 일관되게 사용한다.

## 2. 렌더링 및 에셋 우선 원칙
- **도형(Vector/Graphics)으로 최종 건물이나 지형을 그리지 않는다.** 모든 지형·건물·자연물·소품은 `public/assets/` 하위의 투명 PNG 또는 WebP 스프라이트를 불러와 `Pixi.Sprite`로 배치하는 것을 기본으로 한다.
- **플레이스홀더는 오직 에셋 파일이 누락되었거나 로드에 실패했을 때만 예외적으로 표시**한다. `AssetManager`가 이를 전담하며, 실제 이미지 파일을 해당 경로에 추가하면 코드 수정 없이 즉시 스프라이트로 전환되어야 한다.
- **2:1 아이소메트릭 표준 비율**을 유지한다(논리 타일 크기 `128 × 64`).
- **발끝(Anchor Bottom) 기준 정렬 및 Y-소팅**:
  - 건물·나무 등 모든 월드 오브젝트는 점유 영역의 최남단(발끝) 좌표를 기준으로 배치하며 기본 앵커는 `(0.5, 1.0)`을 사용한다(필요 시 JSON의 `anchorOffset`으로 미세 보정).
  - 깊이 정렬(`zIndex`)은 점유 영역의 남동/남서 끝단 그리드 깊이 및 화면 Y 좌표를 기준으로 일관되게 계산한다.
- **고화질 줌 유지**: CSS `transform: scale(...)`로 캔버스를 확대하지 않는다. PixiJS `Application`에 HiDPI(`resolution`, `autoDensity: true`)를 적용하고, 카메라 줌은 월드 컨테이너의 스케일 변환으로 처리한다.

## 3. UI와 월드 엔진의 엄격한 레이어 분리
- **UI 레이어 (`src/components/`)**: HUD, 건설 메뉴, 모달, 툴팁 등 모든 인터페이스는 React(HTML/CSS) 오버레이로 구현한다. 오버레이 루트는 `pointer-events: none`을 기본으로 하고, 클릭 가능한 UI 요소에만 `pointer-events: auto`를 부여해 월드 드래그·줌 입력을 방해하지 않는다.
- **월드 엔진 레이어 (`src/engine/`)**: PixiJS 기반 렌더링, 카메라 제어, 좌표 변환, 입력 처리를 전담한다. **`src/engine/` 내부에서는 `react`나 `react-dom`을 절대 import하지 않는다.**
- **상태 브릿지 (`src/store/`)**: React UI와 PixiJS 엔진 간 통신은 Zustand 스토어(`useTownStore`)와 엔진 컨트롤러 메서드를 통해서만 수행한다.

## 4. 데이터 드리븐(Data-Driven) 원칙
- 지형 타일, 건물, 자연물, 초기 맵 배치 정보는 코드에 하드코딩하지 않고 `src/data/` 폴더의 JSON 파일로 분리한다.
- 새로운 건물이나 타일을 추가할 때 렌더링 코드는 수정하지 않고 JSON 정의와 `public/assets/` 이미지 추가만으로 동작해야 한다.

## 5. 저장소 추상화 및 멀티플레이 확장성 원칙
- 컴포넌트나 엔진에서 `localStorage`, `fetch`, Supabase/Firebase SDK를 직접 호출하지 않는다.
- 모든 마을 데이터 읽기·쓰기·초기화·이웃 마을 조회는 반드시 `src/services/storage.ts`의 `TownStorageService` 인터페이스를 거친다.
- 세이브 데이터(`TownSaveData`)는 항상 `schemaVersion`, `townId`, `ownerId`, `updatedAt` 메타데이터를 포함하여 향후 온라인 멀티플레이(서로이웃 방문, 클라우드 동기화)로 무중단 마이그레이션할 수 있게 유지한다.
