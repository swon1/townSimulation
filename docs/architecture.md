# townSimulation (리치타운) 아키텍처 설계서

## 1. 시스템 개요

**townSimulation (리치타운)**은 2.5D 2:1 아이소메트릭 시점의 마을 경영 웹게임입니다.  
고화질 스프라이트 렌더링 성능과 직관적인 웹 UI 생산성을 동시에 확보하기 위해 **PixiJS 월드 엔진**과 **React UI 오버레이**를 완전히 분리하고, **데이터 드리븐 JSON**과 **추상화된 저장소 인터페이스**를 기반으로 설계했습니다.

```mermaid
flowchart TD
    subgraph UI["React UI 오버레이 (HTML/CSS)"]
        App["App.tsx"]
        HUD["HudOverlay.tsx"]
        CanvasHost["WorldCanvas.tsx"]
    end

    subgraph Bridge["상태 브릿지"]
        Store["useTownStore (Zustand)"]
    end

    subgraph Engine["PixiJS 월드 엔진 (React 무의존)"]
        TownApp["TownApp"]
        Camera["CameraController"]
        Renderer["IsoWorldRenderer"]
        Assets["AssetManager"]
        IsoMath["IsometricMath"]
    end

    subgraph Data["데이터 및 영속성"]
        JSON["src/data/*.json"]
        Storage["src/services/storage.ts"]
        PublicAssets["public/assets/*.png|webp"]
    end

    App --> CanvasHost
    App --> HUD
    HUD <--> Store
    CanvasHost --> TownApp
    TownApp <--> Store
    TownApp --> Camera
    TownApp --> Renderer
    Renderer --> Assets
    Renderer --> IsoMath
    Camera --> IsoMath
    Assets --> PublicAssets
    Store --> Storage
    Storage --> JSON
```

---

## 2. 디렉터리 구조 및 모듈 책임

| 경로 | 역할 | 비고 |
| :--- | :--- | :--- |
| `src/engine/IsometricMath.ts` | 2:1 타일 ↔ 월드 좌표 변환, 다중 타일 발끝 계산, Y-소팅 깊이 산출 | 순수 함수 모듈 |
| `src/engine/AssetManager.ts` | `public/assets/` PNG/WebP 로드 및 누락 시 임시 플레이스홀더 텍스처 생성 | 자동 캐싱 |
| `src/engine/CameraController.ts` | 마우스 드래그 패닝, 커서 기준 휠 줌, 월드 경계 클램핑 | 클릭/드래그 임계값 분리 |
| `src/engine/IsoWorldRenderer.ts` | 지형·하이라이트·오브젝트 레이어 관리, 발끝 기준 Y-소팅, 호버 반응 | `sortableChildren` 활용 |
| `src/engine/TownApp.ts` | PixiJS `Application` 초기화/정리, 리사이즈, 스토어 구독 생명주기 관리 | React StrictMode 안전 대응 |
| `src/data/` | `tiles.json`, `buildings.json`, `initialMap.json` | 데이터 드리븐 정의 |
| `src/services/storage.ts` | `TownStorageService` 인터페이스 및 Phase 1 `LocalTownStorage` 구현 | Supabase/Firebase 교체 지점 |
| `src/store/useTownStore.ts` | 맵 상태, 호버 정보, 줌 배율, 저장 상태 관리 | UI ↔ 엔진 동기화 |
| `src/components/` | `WorldCanvas.tsx`, `HudOverlay.tsx` 등 React 오버레이 UI | `pointer-events` 계층 분리 |

---

## 3. 2:1 아이소메트릭 좌표계 및 Y-소팅 설계

### 3.1 논리 타일 규격
- 논리 타일 너비 `TILE_WIDTH = 128`
- 논리 타일 높이 `TILE_HEIGHT = 64` (정확한 **2:1** 아이소메트릭 비율)
- 고화질 확대(최대 `2.5x`)에서도 선명한 화질을 유지하기 위해, 실제 스프라이트 이미지는 논리 크기의 2배 이상(예: 1×1 타일 너비 `256px`) 제작 후 렌더러가 논리 폭에 맞춰 스케일링하는 방식을 지원합니다.

### 3.2 타일 좌표 ↔ 월드 좌표 변환
그리드 좌표 `(gx, gy)`의 **상단 꼭짓점(북쪽 모서리)**을 기준으로 다음과 같이 투영합니다.

- **타일 → 월드(타일 중심점)**:
  - `worldX = (gx - gy) * (TILE_WIDTH / 2)`
  - `worldY = (gx + gy + 1) * (TILE_HEIGHT / 2)`
- **타일 → 월드(타일 발끝 / 최남단 꼭짓점)**:
  - 1×1 타일: `footX = (gx - gy) * (TILE_WIDTH / 2)`, `footY = (gx + gy + 2) * (TILE_HEIGHT / 2)`
  - 다중 타일 `w × h` (시작 좌표 `gx, gy`):
    - 점유 영역의 최남단 꼭짓점은 `(gx + w - 1, gy + h - 1)` 타일의 남쪽 꼭짓점과 일치합니다.
    - `footX = ((gx + w - 1) - (gy + h - 1)) * (TILE_WIDTH / 2)` (단, 직사각형 `w ≠ h`인 경우 바닥 중심 정렬을 위해 `((gx + w - gy - h) * TILE_WIDTH) / 2`로 보정하여 정확히 남쪽 꼭짓점에 맞춥니다.)
    - `footY = (gx + w + gy + h) * (TILE_HEIGHT / 2)`
- **월드 → 타일 역변환**:
  - 월드 좌표 `(wx, wy)`에 대해:
    - `halfW = TILE_WIDTH / 2`, `halfH = TILE_HEIGHT / 2`
    - `gx = Math.floor((wx / halfW + wy / halfH) / 2)`
    - `gy = Math.floor((wy / halfH - wx / halfW) / 2)`

### 3.3 발끝(Anchor Bottom) 기준 Y-소팅
- 모든 지형 타일은 `groundLayer`에 배치되어 항상 오브젝트 아래에 렌더링됩니다.
- 모든 건물·나무 스프라이트는 `objectLayer` (`sortableChildren = true`)에 배치되며, 스프라이트 앵커를 `(0.5, 1.0)`(가로 중앙, 세로 맨 아래 = 발끝)으로 설정합니다.
- 오브젝트의 `zIndex`는 발끝의 화면 Y 좌표(`footY`)를 주 키로, 미세한 타이브레이커(`gx * 0.001`)를 보조 키로 산출합니다.
  - 남쪽(화면 아래쪽)에 발끝이 위치한 오브젝트가 북쪽(위쪽) 오브젝트를 자연스럽게 가립니다.
  - 2×2 건물 역시 실제 바닥 발끝(`footY`)을 기준으로 정렬되므로 주변 1×1 나무나 주택과의 전후 가림이 자연스럽게 유지됩니다.

---

## 4. 에셋 로딩 및 플레이스홀더 전략

`AssetManager`는 다음과 같은 순서로 텍스처를 확보합니다.

1. `buildings.json` / `tiles.json`에 정의된 `assetPath` (예: `/assets/buildings/house_cottage.png`)로 `Pixi.Assets.load()`를 시도합니다.
2. 실제 PNG/WebP 이미지가 존재하면 해당 텍스처를 캐싱하고 `isPlaceholder: false`로 기록합니다.
3. 파일이 아직 없거나 로드에 실패하면(404 등), **임시 플레이스홀더 텍스처**를 1회 생성해 캐싱하고 `isPlaceholder: true`로 기록합니다.
   - 지형 타일 플레이스홀더: 2:1 마름모 바닥 가이드와 은은한 격자선
   - 건물/자연물 플레이스홀더: 점유 타일 크기(`w × h`)에 맞춘 바닥 발판 + 점선 실루엣 프레임 + 한국어 이름/크기 배지
4. 이후 개발자 또는 디자이너가 `public/assets/`에 실제 투명 PNG/WebP 파일을 넣기만 하면 새로고침 즉시 실제 스프라이트가 렌더링됩니다.

---

## 5. 저장소 추상화 및 온라인 멀티플레이 확장 계획

`src/services/storage.ts`는 `TownStorageService` 인터페이스를 통해 저장소 구현을 숨깁니다.

```ts
export interface TownStorageService {
  loadTown(townId?: string): Promise<TownSaveData | null>;
  saveTown(data: TownSaveData): Promise<void>;
  resetTown(townId?: string): Promise<TownSaveData>;
  listNeighborTowns(): Promise<NeighborTownSummary[]>;
}
```

### 향후 Phase 확장 로드맵
- **Phase 1 (현재)**: `LocalTownStorage` (`localStorage` 기반), 16×16 테스트 맵, 2:1 에셋 렌더러, 카메라, 호버, Y-소팅.
- **Phase 2**: 건설/배치/이동/철거 모드, 점유 충돌 검사, 건설 미리보기 고스트, React 건설 메뉴 및 재화(골드/인구) 루프.
- **Phase 3**: 생산 타이머, 수확 아이콘, 주민 AI 산책(길찾기), 주야간/날씨 분위기 효과.
- **Phase 4 (온라인 멀티플레이)**: `SupabaseTownStorage` 또는 `FirebaseTownStorage` 구현체 주입, 인증(`ownerId`), `loadTown(neighborTownId)`를 활용한 **서로이웃 마을 방문(읽기 전용/방명록/도움주기)** 모드 활성화.
