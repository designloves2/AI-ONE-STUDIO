# CLAUDE.md — AI ONE STUDIO (웹 쌍둥이) 인수인계

이 문서는 Claude가 아닌 모델(OpenRouter 경유 포함)이 이 저장소를 이어받아도 바로 일할 수 있게 쓴 안내입니다.
확실하지 않은 것은 "확인 필요"로 표시했습니다. 상세 내용은 아래 문서로 연결합니다.

## 1. 이 저장소의 역할
- **AI ONE STUDIO**(`AI-ONE-STUDIO`, 이 저장소): ComfyUI 위에서 도는 **독립 실행형 웹 프론트엔드**(Vite + TypeScript).
  샘플링·모델 로딩은 직접 하지 않고 이미 실행 중인 ComfyUI 서버를 호출만 합니다.
- 4개 저장소 관계:
  - `ComfyUI-TJ_NODE` — 메인 코어(업스트림).
  - `ComfyUI-TJ_NODE_STUDIO_ONE` — 원노드 방식(메인 코어 기반). **이 웹앱의 원본(기준)** 이고 서버 라우트(`nodes.py`)도 여기 있습니다.
  - `AI-ONE-STUDIO` — **이 저장소**. 원노드의 UI를 웹으로 1:1 옮긴 쌍둥이.
  - `AI-One-Studio-Canvers` — 원스튜디오 기반 웹앱(지능형 캔버스형). 이 저장소와 별개이며 경로는 확인 필요.
- 핵심 원칙: **노드와 웹은 기능·라벨·키·문구·순서가 같아야 합니다.** 달라도 되는 것은 화면 비율, 상단 메뉴, 폰 레이아웃뿐.
  새 기능은 항상 노드 소스를 읽고 그대로 옮깁니다(추측 금지).
- 경로(이 PC): 웹 `C:\AI\AI_One_Studio`, 노드 `C:\AI\ComfyUI-Easy-Install\ComfyUI\custom_nodes\ComfyUI-TJ_NODE_STUDIO_ONE`,
  업스트림 `...\custom_nodes\ComfyUI-TJ_NODE`.

## 2. 먼저 읽을 문서 (순서대로)
1. `README.md`, `NOTICE.md`, `LICENSE` — 개요와 라이선스.
2. `PORT_LEDGER.md` — 노드↔웹 변경 장부(행 번호순, 최신은 맨 끝). **무엇이 이식됐는지의 기준.**
3. `CHANGELOG.md` — 버전별 변경(최신이 맨 위).
4. `docs/SPEC_AI_ONE_STUDIO_WEBSITE.md` — 웹앱 전체 명세. 이어서 `docs/SPEC_MINIMAX_H3_*.md`, `docs/SPEC_CLIP_METADATA_REUSE.md`,
   `docs/SPEC_GALLERY_UPSCALE_INTERPOLATE.md`, `docs/SPEC_PROMPT_TEMPLATE_SYNC.md` (필요한 기능만).
5. 노드 쪽 명세: 노드 저장소 루트의 `SPEC_RELAY_V1_xx_x.md`(버전별 이식 지시서) — 이 저장소 밖에 있음.
6. `docs/HEADLESS_HANDOFF.md` — 서버용 `*-headless/` CLI 패키지 안내(웹앱 본체와는 별개).
7. `docs/ONE_SHOT_INSTALL.md` — 새 PC에 ComfyUI+노드+웹앱을 설치하는 절차(AI에게 붙여넣는 방식).
8. `docs/DESKTOP_APP.md`(Windows 데스크톱 앱, Tauri) · `docs/MACOS_APP_SPEC.md`(macOS 앱 작업 명세서, 맥 세션용). 맥 전달: `docs/MAC_SYNC_FROM_WEB.md`(웹 세션이 쓰는 변경 기록·맥 영향), `macos/STATUS.md`(맥 세션이 쓰는 진행 상황).

## 3. 디렉터리 구조
- `src/main.ts`, `src/router.ts` — 진입점과 라우팅(해시 `#krea2` 식). `src/landing/` 첫 화면, `src/gallery/` 갤러리.
- `src/identity.ts` — 공통 색/브랜드(`BRAND`, `C`).
- `src/tools/<tool>/` — 도구별 폴더: `core.ts`(상태·기본값·헬퍼), `view.ts`(화면), `api.ts`/`comfyClient.ts`(서버 호출),
  `graphBuilder.ts`(ComfyUI 그래프), `settings.ts`, `galleryOverlay.ts` 등. 도구: `minimax_h3`(기준 모델), `ltx25`, `music`,
  `krea2`, `zimage`, `klein`, `qwen21`, `qwen2511`, `sdxl`, `anima`, `moss`, `upscale`, `ideogram46`, `itda`.
- `src/shared/` — 도구 공용 모듈: `promptEditPopup.ts`(이미지 도구 Prompt Edit), `bilingual*.ts`·`translateConfig.ts`·`koSetting.ts`
  (한/영 토글과 번역), `llmSettings*.ts`·`llmBackendPanel.ts`(LLM 설정), `settingsTabs.ts`, `galleryLayout.ts`(Grid/Masonry),
  `leftResize.ts`, `livePreview.ts`, `comfyBase.ts`(서버 주소) 등.
- `*-headless/` — 의존성 없는 Node CLI(Hermes 에이전트용). `vite.config.ts` — 개발 서버와 ComfyUI 프록시 경로 목록.
- `dist/`, `node_modules/`, `graphify-out/`는 생성물(커밋 안 함).

## 4. 실행·빌드 (package.json 확인됨)
- 설치: `npm install`
- 개발 서버: `npm run dev` → http://127.0.0.1:8774 (Windows는 `ai-one-studio-run.bat`이 ComfyUI 대기 후 브라우저를 엽니다).
- 타입 검사: `npx tsc --noEmit -p .` (**이 저장소의 사실상 유일한 자동 검사**. 자동 테스트 스크립트는 없음).
- 빌드: `npm run build` (= `tsc && vite build`).
- 운영 서버: `npm start`(= `node serve.mjs`, 포트 8778, 먼저 `npm run build`). 바탕화면 실행 파일은 ComfyUI를 기다린 뒤 `start.bat`(pull → install → build → serve)을 부름. 데스크톱 앱: `npm run app:dev` / `npm run app:build`(서명 키 환경변수 필요), 자세한 것은 `docs/DESKTOP_APP.md`. ComfyUI 경로 목록은 `comfy_paths.json` 한 곳에서 관리.
- ComfyUI 서버 주소: `VITE_COMFY_PORT` 환경변수 > `public/comfy_port.txt` > 8188. `.env`는 커밋하지 않고 `.env.example`만 커밋합니다.
- 새 라우트를 쓰면 `vite.config.ts`의 프록시 경로 목록(`comfyPaths`)에 추가해야 합니다.

## 5. 코딩 규칙 (저장소에서 이미 지키는 것)
- 채팅·보고는 한국어, **코드·UI 문구·스크립트는 영어**(예외: 번역 안내문 등 노드와 같은 한국어 문구는 그대로).
- 한/영 이중 입력: 칸의 영어 값이 모델에 가는 값, `<key>Ko` / `<key>Newest` / `<key>View`가 한국어 보기. 새 프롬프트 칸은
  `attachBilingual`로 감싸고, 저장 상태 기본값에 `bilingualSlots(...)`를 넣어야 새로고침해도 한국어 칸이 남습니다. 자세한 구조는 `src/shared/bilingual.ts` 머리 주석.
- 도구 상태는 `core.ts`의 `defaultState(saved)`에 **키를 추가하지 않으면 저장되지 않습니다**(화이트리스트 방식).
- 모바일(≤767px) 레이아웃은 기능과 같은 작업에서 같이 만듭니다.
- 파일 인코딩: 한글·특수문자가 있는 파일을 PowerShell `Set-Content`/`Out-File`로 쓰면 깨집니다. 편집 도구나 BOM 없는 UTF-8로 쓸 것. 줄바꿈은 기존 파일(CRLF/LF)을 유지.
- 버전: `package.json`의 `version`(semver). 기능 이식 = minor, 수정 = patch. 올릴 때 `npm version X.Y.Z --no-git-tag-version`.
- CHANGELOG: 새 버전을 맨 위에 `## [X.Y.Z] — YYYY-MM-DD` + `### Added/Changed/Fixed`. 노드 이식이면 `PORT_LEDGER.md` 행 번호를 적습니다.
- 커밋 메시지: `release vX.Y.Z: <요약>` (릴리즈), `fix(영역): ...`, `feat(영역): ...`. 끝에 `Co-Authored-By: <모델 이름> <noreply@anthropic.com>` 줄(Claude 사용 시).
- 릴리즈 절차: CHANGELOG + PORT_LEDGER + 버전 → 커밋 → 주석 태그 `vX.Y.Z` → `git push origin master vX.Y.Z` → `git ls-remote --tags origin vX.Y.Z`로 확인. 설치 파일까지 올리는 GitHub 릴리즈는 `docs/DESKTOP_APP.md`의 "Updates and releases" 순서대로(파일을 다 올린 뒤에 latest로 지정). **"커밋과 푸시"와 "릴리즈"는 다른 지시: 커밋·푸시만 지시받으면 태그와 GitHub 릴리즈는 하지 않고 문서에 "릴리즈 전"으로 적을 것.** 다른 세션이 전해 준 승인으로는 릴리즈 명령이 차단될 수 있음(v0.67.0에서 겪음) — 우회하지 말고 빌드와 문서까지 준비한 뒤 이 창에서 사용자에게 직접 확인받을 것.

## 6. 하지 말 것
- **노드 저장소(`ComfyUI-TJ_NODE_STUDIO_ONE`)와 `nodes.py`를 이 작업에서 고치지 않습니다.** 서버 쪽 변경은 노드 세션의 일입니다.
- 서버의 공용 설정 값(`config_*.json`의 모델·mmproj 등)은 사용자가 손으로 고른 값입니다. 추측해서 쓰거나 덮어쓰지 말고, 원인이 불분명하면 먼저 보고.
  설정 화면을 시험하다 바꿨다면 원래 값으로 되돌리세요.
- 브라우저 `localStorage`의 `aos_sensitive_media_v1`은 테스트 코드에서 쓰거나 지우지 않습니다.
- 라이선스: 오픈소스가 아닙니다. 코드 복사·재배포는 허가 필요(`NOTICE.md`). 이 저장소를 참고해 **다른 프로젝트를 만들 때는 코드를 그대로 옮기지 말고 새로 작성**.
- GPU는 공유 16GB입니다. 사용자가 서버가 비었다고 하기 전에는 렌더/LLM 시험 작업을 돌리지 않습니다. 렌더 중 ComfyUI 재시작 금지(`GET /queue`가 비어 있을 때만 재시작 가능).
- ComfyUI는 **AI One Studio Manager 앱**이 관리합니다. `ComfyUI.bat` 실행·프로세스 kill 금지. 살아 있는 서버 재시작은 `/queue`가 빈 것을 확인한 뒤 `POST /api/manager/reboot`(`Content-Type: application/json`, body `{}`), 돌아오는지 확인. 죽은 서버는 computer-use로 Manager의 ComfyUI 카드 Restart를 누름(`C:\AI\AI-One-Server\src-tauri\target\release\ai-one-studio-manager.exe`, 세션마다 접근 승인 1회, 트레이에 숨었으면 exe를 다시 실행해 창 복원). 작업자 규칙이며 앱 코드·안내 문구의 bat 언급은 그대로 둡니다.
- 다른 세션(예: Canvers)을 돕는 경우 **조언만** 하고 그쪽 파일을 고치지 않습니다.
- `.claude/worktrees/`는 건드리지 않습니다.

## 7. 다른 저장소와의 연동
- 서버 라우트는 노드의 `nodes.py`가 제공합니다(`/minimax_h3_one/*`, `/tj_shared/*`, `/tj_studio_one/*` 등). 노드가 라우트·설정 키를 바꾸면 웹의
  `api.ts`, `vite.config.ts`, 해당 `defaultState`를 같이 확인해야 합니다. 서버 변경은 ComfyUI 재시작 후 적용.
- 노드가 새 버전을 내면 `SPEC_RELAY_V1_xx_x.md`가 이식 지시서입니다. 노드 소스(`web/*.js`)를 grep해서 라벨·키·순서·문구를 그대로 옮기고 `PORT_LEDGER.md`에 행 추가.
- 웹에서 찾은 노드 버그는 노드 세션에 보고(`PORT_LEDGER.md`의 `web→node`).
- Canvers는 카드/그래프 방식이라 같은 기능이 그대로 대응하지 않습니다(번역 토글 등은 매핑을 따로 제안). 웹이 쓰는 갤러리·썸네일 방식 등 공유 지식은 조언으로 전달.
- 업스트림 `ComfyUI-TJ_NODE`의 변경은 `PORT_LEDGER.md`의 "Upstream" 구역 참고.

## 8. 현재 진행 상황 (2027-01-01 기준)
- 최신 릴리즈 **v0.68.0**. 최근 흐름: v0.14.x 노드 v1.47/1.48(7+1 업스케일, Latent Upscale 분할 모드) → v0.15.0 노드 v1.49.0
  (KO/EN 토글, Translation LLM, Merge clips, Prompt Write 메뉴) → v0.15.1 번역 중 표시 → v0.15.2 노드 v1.49.2(번역 on/off, 설정 탭)
  → v0.15.3 OpenRouter 모델 비었을 때 안내. 각 항목은 `PORT_LEDGER.md` 행 65~73.
- 2027-01-01 v0.68.0 (행 210~212, 노드 v1.102.7 이상 + ComfyUI 재시작 필요, 더 낮은 팩에서는 Thinking 단계만 안 나옴): (1) 모든 도구의 설정은 그 화면에서 바뀐 값만 저장. **새 도구의 `/config`는 `src/shared/configSync.ts`의 `makeConfigSync` + `saveAllButton`으로 만들 것(직접 fetch 금지), 방금 고른 값 하나는 `saveConfig(patch, state, { all: true })`. 서버 GET이 돌려주지 않는 키는 사용자가 바꿨을 때만 보낼 것.** (2) Thinking에 모델별 단계(`thinking_effort`). **단계를 고정 목록으로 쓰지 말고 `thinkingRow(() => 이 설정이 쓰는 모델들)`을 달 것. 300초 넘게 기다리는 서버 요청은 `server-lib/cloud/longfetch.mjs`를 쓸 것(Node fetch는 300초에 끊김). `el()`의 `value`는 textarea에 안 들어가므로 만든 뒤 `.value`로 넣을 것.** (3) Basalt는 이제 멈추지 않고 모델만 내려감(노드가 처리, 웹은 설명 글만). 실제 Basalt와 실제 생성 1장으로 확인. 미검증: 실제 서버에 설정 저장, 실제 OpenRouter 단계, 그림 분석·H3·LTX·Music의 실제 호출, 폰, 설치 앱. **시험 방법: 화면 시험은 `VITE_COMFY_PORT`를 빈 포트로. 실제 생성 시험은 그 포트에 필요한 POST만 8188로 넘기는 작은 프록시를 두면 공용 설정이 안 바뀌고, 크롬 → 프록시 → vite 순서로 끄면 ComfyUI가 멈추지 않음(1회 확인).**
- 2027-01-01 v0.67.0 (행 209, 노드 v1.102.5 이상 + ComfyUI 재시작 필요, 더 낮은 팩에서는 줄만 안 나옴): 로컬 LLM 서버가 VRAM에서 내려간 상태 줄(💤, `src/shared/llmLive.ts` 맨 위 줄, 웹소켓 `tj_local_llm_idle` + `GET /tj_shared/basalt`의 `line`). **페이지를 열 때의 첫 상태를 웹소켓 `status`에만 기대지 말 것(화면 준비 전에 지나감) — 직접 한 번 읽을 것.** 확인: 가짜 신호로 모든 상태, 실제 Basalt + 모델 없는 작은 작업, 새로고침. 미검증: 실제 생성, 실제 `waiting`·`in_use`·`retry`, LM Studio·Ollama, RunningHub 모드 화면, 설치 앱과 자동 업데이트, 실제 폰. 재연결은 가짜 ComfyUI로만 확인. **화면 아래 줄을 더 넣을 때는 `llmLive.ts` 상자에 행으로 넣을 것(따로 띄우면 겹침), `calls`에는 LLM 호출만(`gpuGate`가 봄). 모든 화면에 뿌려지는 ComfyUI 이벤트를 새로 쓰면 `server-lib/cloud/local.mjs` `relay`가 넘겨도 되는지 볼 것(작업이 끝나면 끊겨 마지막 상태가 남음).** **시험 방법: GPU를 안 쓰려면 `VITE_COMFY_PORT`를 가짜 서버 포트로 두고 다른 포트로 vite를 띄움. 실제 신호는 `/queue`가 비었을 때 `EmptyImage` → 1초짜리 `ImpactSleep` 여러 개 → `PreviewImage`를 헤더 `X-TJ-Node: 1`로 보내면 모델 없이 나옴(Basalt가 약 2분 동안 내려갔다 올라옴). 짧은 상태는 화면 안의 `MutationObserver`로 기록. 웹과 Canvers는 동시에 시험하지 말고 차례로(원노드 세션이 순서를 정함).** GitHub 릴리즈 완료(커밋 fd96fa5, 설치 파일·포터블 zip·latest.json).
- 2026-12-30 v0.66.0 (행 208, 노드 v1.102.3 이상 + ComfyUI 재시작 필요): Basalt 규칙(로컬 LLM 서버 Basalt가 앱이 VRAM을 쓸 때만 내려감, 서버가 처리). **새 `/prompt`·LLM 요청은 `src/shared/tjMark.ts`의 `tjPath`+`tjHeaders`로 보내고, Stop이 있는 생성은 보내기 직전에 `translationsFirst`를 기다릴 것. LLM 설정 화면에는 `thinkingRow()` 바로 아래 `basaltRow()`. 앱 서버(`server-lib/cloud`)가 LLM을 부를 때는 `llm.mjs`의 `custom()`을 지날 것(그 안의 `viaPack`이 이 PC의 LLM을 팩으로 보냄). 새 헤드리스 CLI의 `/prompt`에도 헤더 `X-TJ-Node: 1`을 붙일 것.** 웹에서 Basalt(8080)를 직접 부르거나 키를 저장·표시하지 말 것, `C:\AI\basalt`는 수정 금지. 실제 GPU 시험 통과(Krea2 로컬: 내림·1분 뒤 올림, Auto Enhance 순서; RunningHub 모드 강화·번역; 스위치 끄기). 노드 v1.102.2는 스위치가 꺼져 있어도 Basalt 키 파일을 쓰고, v1.102.3은 로컬 LLM이 쓰는 중에 `/free`를 보내면 ComfyUI가 꺼지던 문제를 고침(둘 다 웹 변경 없음). **실제 시험 방법: `VITE_COMFY_PORT` 없이 다른 포트로 vite를 띄우고, 시험 브라우저에서 필요한 요청(`/prompt`, `llm/enhance`, `translate_llm`, `save_meta`)만 통과시키고 나머지 POST는 막으면 사용자의 서버 설정이 안 바뀜. Basalt 상태는 `GET 8080/health`의 `loaded`로 읽기만. RunningHub 모드 시험은 `AOS_CLOUD_DIR` 임시 폴더에 키 없이.** 미검증: 그림 분석·Music·H3/LTX, 헤드리스 CLI 실제 실행, 설치 앱과 자동 업데이트. 목록은 행 208. GitHub 릴리즈 완료(커밋 60f3e0c, 설치 파일·포터블 zip·latest.json).
- 2026-12-30 v0.66.0 (행 207, 노드 v1.101.4): LLM 모델 목록·저장 수정. **로컬 모델 목록은 `src/shared/llmModels.ts`로만 읽을 것**(`llmModels`, Native는 `nativeModels`, 열린 화면은 `watchLLMModels`, 칸 채우기는 `fillModelSelect` 또는 `modelChoices`+`chosen`, 실행 전 `modelMissing`). **첫 모델을 자동으로 고르거나 저장하지 말 것. LLM 설정에 기본값을 넣을 때는 `seedLLM`(그냥 대입하면 서버로 저장됨), 자동 저장은 `llmSynced()` 뒤에만.** 확인·미검증 목록은 행 207.
- 2026-12-23 (문서만, 릴리즈 없음): README를 v0.65.0 코드와 대조해 갱신(도구 14개 표, 공통 기능, Thinking, AnyFlow2·Motion Smooth·Kandinsky, RunningHub 설명, 출처 절을 기능 쪽으로 이동), `NOTICE.md` 출처 추가(AnyFlow2 등), 설치 문서·헤드리스 안내의 현재 값 수정. **새 도구·기능을 넣으면 README의 "포함된 도구" 표와 "모든 도구 공통"도 같이 고칠 것.** 코드와 문서 대조만 함(화면을 새로 열어 보지 않음).
- 2026-12-23 v0.65.0 (행 206): 안 쓰는 `<video>`/`<audio>`가 파일 연결을 놓도록 함(`src/shared/mediaRelease.ts`). **화면 밖에서 `document.createElement("video")`나 `new Audio()`로 파일을 읽으면 끝에 `releaseMedia()`를 부를 것(src만 지우면 안 됨). 공용 `el()`로 만든 것은 자동이지만, 만든 뒤 1.5초 안에 화면에 붙여야 함.** Music 자동 제목 실패가 곡을 Failed로 만들던 것 수정. LTX·Music·H3 Postprocess Preview 실제 생성, H3 샘플링 중 Stop, 실제 `/free` 확인. 미검증 목록은 행 206.
- 2026-12-23 v0.65.0 (행 205): 모든 도구 공용 Free memory 버튼(`src/shared/freeMemory.ts`, PC는 메뉴 줄 Settings 왼쪽, 폰은 상단 바, LTX 전체화면에서는 자체 버튼). **새 도구에 자체 메모리 해제 버튼을 만들지 말 것. `/free`는 JSON 본문이 없으면 아무것도 안 비움.** 이미지 도구의 보내기 전 실패는 `runError = stop.failed(...)`로 기록. 확인·미검증 목록은 행 205.
- 2026-12-23 v0.65.0 (행 204): Stop·사라진 작업·시드 버그 11건을 노드와 같게 수정. **새 생성 화면은 `src/shared/comfyRun.ts`를 쓸 것(`createRunner` + `createStop`, 자체 대기는 `waitPrompt`). 본문 없는 `/interrupt`는 금지(다른 앱의 작업이 죽음), 갤러리 작업은 `side: true`, 시드 상자는 `syncSeed`로 SEED·MODE를 같이 갱신.** GPU 없는 시험법: `/prompt`의 그래프를 1초짜리 `ImpactSleep` 여러 개로 바꿔 보냄(긴 것 하나는 중단이 끝날 때까지 안 먹음). 확인한 것·미검증 목록은 행 204.
- 2026-12-23 v0.65.0 (행 203): H3·ITDA 설정 창이 상단 메뉴 Close를 덮던 문제(**설정 창은 `position: absolute` + 화면 상자 `relative`, `fixed` 금지**), H3 대기 알림을 ComfyUI 큐의 내 작업 id로 판단(`isOwnPrompt` — 새 실행 경로는 `queuePrompt`만 쓰면 따라옴), Face Refine 랜덤 시드 = 화면 숫자. 확인: 14개 도구 1024·1600 폭, 보내기를 가로챈 Postprocess·Face Refine. 미검증: 실제 렌더, Character Sheet·조각·이어하기·LTX Upscale 알림, 설치 앱. 폰에서 H3 설정 제목 줄 글자가 겹치는 것은 전부터 있던 문제(미수정).
- 2026-12-23 v0.64.2 (행 202, 웹 전용·사용자 요청): H3·LTX 2.5에서 ComfyUI가 응답하지 않으면 "노드 팩 없음" 대신 "ComfyUI에 연결할 수 없습니다. Manager에서 확인하세요"(`shared/comfyOffline.ts`, `getNodeAvailability()`의 `offline`), 5초마다 확인해 저절로 사라짐. 페이지를 연 뒤에 끊긴 경우는 띠가 안 뜸. 확인: 브라우저에서 응답을 가로챈 두 화면. 미검증: 설정 화면 문구, 설치 앱, 폰. **주의: 열린 페이지가 있는 채로 개발 서버를 끄면 ComfyUI가 새 접속을 못 받게 됨(WinError 64, 프로세스는 살아 있음, 2번 발생) — 끄기 전에 탭을 닫거나, `VITE_COMFY_PORT`를 빈 포트로 두고 시험할 것. 되살리기는 Manager `--restart comfy`.**
- 2026-12-23 v0.64.1 (행 201, 웹 전용·사용자 요청): 폰(767px 이하) 갤러리 배치 — `shared/galleryPhone.ts`(CSS + `wirePhoneHeader`, `mountGalleryLayout`이 자동 연결). 폴더 트리는 위쪽 드롭다운, 썸네일 2열(폰 크기는 `tj_gallery_thumb_phone`), Privacy·Show/Hide는 항상 보이고 나머지는 ☰ Menu. **새 갤러리는 `createGallerySidebar` + `mountGalleryLayout`만 쓰면 따라옴.** 확인: 브라우저 375px에서 이미지 갤러리 10개·All 탭·H3 영상/이미지·LTX·이미지 선택 창, PC는 Krea2. 미검증: 실제 폰, 영상 선택 창, 설치 앱. PC 좁은 창(약 1024px)에서 Grain 버튼이 Select에 가리는 것은 전부터 있던 문제(미수정).
- 2026-12-23 v0.64.0 (행 200, 노드 v1.101.0 이상 + ComfyUI 재시작 필요; 행 197~199 수정 포함): 모든 LLM 호출에 Thinking 스위치 하나(`shared/thinkingSetting.ts`, 서버 키 `llama_thinking`, 기본 꺼짐). **새 LLM 설정 화면에는 `thinkingRow(() => 모델들)`을 달고(v0.68.0부터 단계가 있음), 페이지에서 만드는 LLM 그래프는 `thinkingOn()`을 쓸 것.** `server-lib/cloud/llm.mjs`의 새 OpenRouter 호출은 `openrouterPost`로. 확인: 타입 검사·빌드, 설정 화면 전체, 가짜 서버로 재시도 순서. 웹에서 시험 안 함: 실제 LLM 호출(원노드에서 같은 서버 경로로 확인), 생성(사용자 보류), 폰, 설치 앱. `thinkingRow`의 `onTranslateConfig` 등록 해제는 노드와 같게 그대로 둠(스튜디오 결정).
- 2026-12-22 (릴리즈 없음): 외부 접속 기본 주소를 `tjtj.cloud` → `tjnode.cloud`로 변경(`comfyBase.ts`, `vite.config.ts`). v0.62.0 설치 파일에는 이미 새 주소가 들어 있음(태그 소스에는 없음). README·헤드리스 문서 3개·`hermes-job-json` 스킬의 예시도 새 주소로 바꿈(CHANGELOG·PORT_LEDGER의 옛 기록은 그대로). 미검증: 외부 주소로 실제 접속.
- 2026-12-22 (릴리즈 없음, 행 199): RunningHub 모드에서 로컬로 넘어간 네이티브 LLM 이미지 분석의 이미지 복사(`cloud/local.mjs` `prepare()`가 `TJ_MultiImageLoader`의 `image_paths_json` 목록을 순서대로 복사). 파일 이름을 목록·JSON으로 받는 노드를 새로 쓰면 여기에도 추가할 것. 확인: 가짜 서버. 시험 안 함: 실제 LLM·생성.
- 2026-12-22 (릴리즈 없음, 행 198): 로컬로 넘어간 Face Refine의 클립 복사(`cloud/local.mjs` `FILE_INPUTS`). **그래프에 새 파일 로더를 쓰면 `local.mjs`와 `runninghub.mjs`의 `FILE_INPUTS`에 둘 다 확인할 것.** 확인: 가짜 서버. 시험 안 함: 실제 생성.
- 2026-12-22 (헤드리스만, 릴리즈 없음, 행 197): `h3-headless` Face Refine을 웹과 같게(Plus 붙이기, 끝 프레임 채우기, 강도 0.30). ComfyUI 쪽에 Plus 팩 필요. 확인: 문법 검사만. 시험 안 함: 실제 생성, `--dry-run`, 맥 실행.
- 2026-12-22 v0.63.0 (행 196, 노드 v1.100.0): H3 Face Refine 붙이기 = ComfyUI-H3-FaceRefine-Plus(없으면 오류, RunningHub는 옛 stitch로 자동 교체), Qwen 2.1 ANGLE(패널은 `qwen2511/anglePanel.ts` 공용), 결과 메타는 그래프를 만든 직후의 복사본 `runState`로 저장(새 이미지 도구도 같게), CodecOPSD 아이콘은 H3 영상 화면만, 스위치 옵션은 아이콘 줄 위. v0.62.0에 적은 노드 공통 버그 2건은 해소. 확인: 타입 검사·빌드만. 시험 안 함(사용자 지시: 코드와 타입 검사·빌드까지만): 모든 화면, 실제 생성(Face Refine 끝 프레임, Qwen 2.1/2511 ANGLE, TaoMate), RunningHub, 설치 배치 실행, 폰, 설치 앱.
- 2026-12-22 v0.62.0 (행 195, 노드 v1.99.0): SEED 위 아이콘 줄(`shared/switchStrip.ts` — 새 이미지 도구는 `switchStrip(grain, camera, turbo)`로 달 것, 못 쓰는 것은 숨기지 말고 흐리게), H3 CodecOPSD(비상업 — 설치 배치에 넣지 말 것)·TaoMate-RefVSR(둘 다 로컬 전용, `RH_LOCAL` 3곳), Split Sigma는 깨끗이 끝나면 모델만 내리고 노드 캐시 유지. 확인: 타입 검사, 11개 화면의 아이콘 줄 표시, Krea2 Grain·Camera 켜기/끄기와 폰 폭 375px, H3 Turbo 아이콘, 설정 UpScale Model 탭. 로컬 실생성(H3 Reference 5.2초, 패션 룩북, 결과 프레임 확인): CodecOPSD ON 212초, 같은 시드로 Final MP만 바꾸면 LOW 샘플러가 캐시로 건너뛰어 86초, TaoMate 2배 544×928→1088×1856 330초(소리·124프레임 유지). Postprocess TaoMate는 그래프와 한계 초과 거절만 확인(요청 차단). 노드와 공통 버그 2건 보고함(고치지 않음): Postprocess TaoMate가 참조 이미지를 안 씀(기록의 키는 `mode`인데 `generationMode`를 봄), 직접 올린 소스는 새로고침 뒤 크기를 몰라 거절이 빠짐. 미검증: Postprocess TaoMate 실행, AnyFlow2+Tiled와 CodecOPSD, 3장 이상 참조, 10초 클립, H3 폰 화면, RunningHub 잠금 화면, 설치 배치 실행, 설치 앱.
- 2026-12-21 v0.61.0 (행 194, 노드 v1.98.7): 모든 갤러리·선택 창·가져오기 창에 Load All, 영상 선택 창 Masonry(키 `tj_gallery_layout_video_picker`), 영상 카드는 `shared/videoStill.ts`의 `mountVideoTile`(새 영상 카드도 카드마다 `<video>`를 만들지 말 것). Load All 뒤 `<video>` 개수 확인. 2026-12-21 v0.60.2~v0.61.0 푸시·태그·릴리즈 완료(설치 파일은 0.61.0). 설치 앱 업데이트는 미검증.
- 2026-12-21 v0.60.3 (행 193, 노드 v1.98.6): 썸네일 IndexedDB 저장(`thumbCache.ts`, 주소의 `t=`(mtime)가 있어야 저장 — 새 갤러리 주소에도 붙일 것), 다시 열 때 개수 유지. Krea2에서 요청 0건 확인. 푸시·릴리즈 안 함.
- 2026-12-21 v0.60.2 (행 192, 노드 v1.98.5): 갤러리 삭제·이동 뒤 개수·스크롤 유지(`scrollKeeper`, 이미지 갤러리 `reload()` — 새 갤러리의 삭제·변경 경로는 `reset` 말고 `reload`). Krea2에서 시험 파일로 선택 삭제 확인. 영상 갤러리 화면 미검증. 푸시·릴리즈 안 함.
- 2026-12-21 v0.60.1 (행 191, 노드 v1.98.4): Krea2 EDIT/Identity 왼쪽 패널을 노드와 일치(`view.ts` `mountIdentityLeft`·`imageCard`·`slider`). 화면을 원노드와 비교. 미검증: 실제 생성, 업로드·드래그, 폰, 설치 앱. 스튜디오가 화면 확인 후 릴리즈.
- 2026-12-21 v0.60.0 (행 190, 노드 v1.98.2): Krea2 EDIT 탭(`buildEditGraph`, `edit*` 키, 로컬 전용, `comfyui-krea2-efficient-edit`, 설치 배치 REPOS[34]). 확인: 타입 검사, 로컬 실생성(T2I→Send→Edit, 코트 색만 변경, 진행 1~8). 미검증: 2장 입력, RunningHub 모드, 갤러리 뷰어 Send, 설치 배치 실행, 설치 앱, 폰.
- 2026-12-20 v0.59.1 (행 189, 노드 v1.97.5·6): LLM·번역 설정 창 다시 보일 때 새로 그림, 한글 번역 스위치 이미지 도구 공용(`koSetting.ts` IMAGE — 새 이미지 도구는 여기에 추가), Pad 색 칩+240px 팝업(번역 탭에는 없음). 확인: 타입 검사, 컴포넌트 화면 시험. 미검증: 실제 설정 창 클릭, 번역 탭 다시 그리기, 설치 앱.
- 2026-12-20 v0.59.0 (행 188, 노드 v1.97.3): 번역 설정(Llama GGUF)에 Thinking 선택(`llama_thinking`, 기본 Off). 확인: 타입 검사만. 미검증: 화면, 저장, 실제 번역, 설치 앱.
- 2026-12-20 v0.58.0 (행 185, 노드 19bd314): H3 AnyFlow2 터보(`anyflow*` 키, `.pt`만, `custom_nodes/AnyFlow2`), Turbo는 None/Basic/AnyFlow2(larryvrh·SLA 삭제), Split Sigma 3D|2D 확대(`hiresUpscaleDim`), Tiled tile n/N+ETA. 확인: T2V 10초 1→2MP 3+1 3D(509초)·2D(489초) 실생성·갤러리 저장. 앞 3스텝은 `TJ_FreeTextEncoderVRAM`(IS_CHANGED=NaN) 때문에 캐시 안 됨(노드와 동일, 스튜디오에 알림). 미검증: tile n/N 실표시, Reference(ref2va) 생성, 설치 앱. v0.58.1에서 설치 배치에 AnyFlow2 팩 추가(REPOS[33], `BRANCH[33]`; 배치 실행은 미검증, LoRA .pt는 수동). v0.58.2(행 187): AnyFlow2는 로컬 전용 — RunningHub에서 비활성·Generate 중단. 화면 확인만(RunningHub 호출 없음).
- 2026-12-17 v0.57.0 (행 184, 노드 v1.96.13): 이미지 Film Grain 스위치(`shared/filmGrain.ts`, 도구 8개+Ideogram·UPSCALE·H3 Image T2I/R2I, 순서 Film Grain→Camera Prompt→Turbo→SEED, `defaultState`에 `grain`, 생성 직전 `applyGrain`), 갤러리 ✨ Grain(10개 갤러리, `_grain_NNNNN.png`+메타 복사), 카메라 이름 "Camera Prompt", H3 갤러리 선택 해제 테두리 수정. 확인: Krea2·H3 Image 실제 그레인 생성, Krea2 갤러리 Apply 저장, 갤러리 버튼 화면 10곳. 미검증: UPSCALE 실제 실행(그래프만), R2I, 폰, 설치 앱. 새 이미지 도구는 grain 스위치·applyGrain·갤러리 Grain을 같이 달 것.
- 2026-12-17 v0.56.0 (행 182·183, 노드 v1.96.9~12): H3 Postprocess G. Motion Smooth(`TJ_MotionSmooth`, 로컬 전용, Resize는 H), Add Grain = `TJ_FilmGrain`(+Animated `ppGrainAnimated`, 없으면 GLSL 폴백), 큰 영상 프레임 예산 조각 처리(`ppRunSegments` kind "chunk", stitch trim0/overlap0/소리 교체 없음). RH_LOCAL 3곳·runninghub 거절 문구 추가. 확인: Motion Smooth 2초 클립 Preview 1회(크기·49프레임·소리 유지), 10.1초 2304x3456 243프레임 그레인 6조각 → 243프레임+소리. 미검증: 버튼으로 Motion Smooth 실행, Preview 큰 영상 팝업, 새로고침 이어하기, 조각 이음새 품질, 업스케일 조합, 설치 앱.
- 2026-12-16 v0.55.2 (행 181, 노드 v1.96.8): 로컬 GGUF 참조 이미지 분석에 "Analyze images"(One image at a time 기본 / All images at once, `h3LlamaImageMode`, H3·LTX 설정 GGUF 블록 + describeImages, 서버 `images_b64`). Qwen3.5-9B+mmproj로 패션 그림 2장: 한 장씩 45초·한꺼번에 22초 둘 다 정상, 설정 선택 상자 표시·로컬 저장 확인(서버 설정 불변). 미검증: Prompt Write 버튼 경로 실제 실행, 3장 이상, 다른 모델, 설치 앱.
- 2026-12-15 v0.55.1 (행 180, 노드 v1.96.7): LLM 설정이 옛 값(mmproj 등)으로 되돌아가던 문제 — `llmSettingsStore.ts`가 바뀐 키만 서버로 보냄(캐시 전체 전송 중단). 서버 mmproj=A·낡은 캐시 B에서 다른 키 저장 후 A 유지 확인, 값 복원. 미검증: 설치 앱.
- 2026-12-15 v0.55.0 (행 179, 노드 v1.96.6): 네이티브 LLM 상세 옵션 `pad_color`(팔레트 + HEX, `shared/nativeLlmOpts.ts`), H3·LTX `TJ_MultiImageLoader`에 전달. 화면·요청 값·서버 패딩 색 확인. 미검증: 실제 LLM 분석, 설치 앱, 터치 드래그.
- 2026-12-15 v0.54.2 (행 178, 노드 v1.96.4): H3·LTX 네이티브 이미지 분석의 `TJ_MultiImageLoader`를 Center Crop → `Pad`(없으면 `Force Fit`, `batchFit()`). 서버에서 비율 다른 2장 패딩 확인, 웹 그래프 값은 POST를 가로채 확인. 미검증: 실제 LLM 분석, 설치 앱.
- 2026-12-13 v0.54.1 (행 177, 노드 v1.96.3): LTX 클립의 promptId를 `_relay`에 저장, 새로고침 뒤 큐에 없으면 history를 확인해 결과 재사용. 실서버에서 LTX·H3 모두 페이지를 벗어났다 돌아와 history 1건 확인(H3는 코드 변경 없음). 0.54.0의 LTX 재생성 제한은 해소.
- 2026-12-13 v0.54.0 (행 176, 노드 v1.96.x): 영상·이미지·업스케일 공용 Next Gen 대기열(`src/shared/studioQueue.ts`, 화면은 `registerQueueScreen`; 새 생성 화면도 등록할 것, 라우터가 도구 화면을 숨겨서 유지하므로 `activeScreen`/`data-screen` 범위로 찾을 것), 백엔드 잠금 🔒, 창 닫기 ✕→Close, UPSCALE 버튼 왼쪽 아래. Next Gen은 칠한 마스크를 먼저 저장(`data-tj-mask`/`_tjFlush`, 새 마스크 편집기에도 붙일 것).  미검증: R2I 일부, Kandinsky·SeedVR2 업스케일, 폰, 설치 앱, RunningHub.
- 2026-12-13 v0.53.2 (행 175, 노드 v1.95.3): 라이브 프리뷰를 Guider에도 연결 + `cache_tag`(캐시된 남의 프리뷰 노드 재사용 방지). Ideogram T2I·EDIT 실제 확인. 미검증: H3 Image 프리뷰, 설치 앱.
- 2026-12-13 v0.53.1 (행 174): 메뉴 줄 구분선 수정. v0.53.0은 태그만(릴리즈 없음).
- 2026-12-13 v0.53.0 (행 173): 데스크톱 2줄 메뉴(`shared/studioMenu.ts`) — 화면 안의 Asset/⚙/🖼 버튼은 PC에서 숨기고 상단 줄이 그 버튼을 대신 누름. 새 도구를 만들면 영상은 버튼에 `aos-top-owned` + `data-aos=settings|gallery`(설정 창은 Save All 버튼 또는 `data-aos-settings`), 이미지 도구는 버튼 title `Settings`/`Gallery` 유지, 자체 Asset 보기는 `registerAssetScreen`. 터보 ON = CFG 1. 미검증: 설정·OUTPUT 저장, Use in RefMod, 전체화면, CFG 1 실제 생성, 설치 앱, 맥.
- 2026-12-13 v0.52.0 (행 172, 노드 v1.95.0): 터보 스텝 설정(`turboSteps`, `stepsBeforeTurbo`; Ideogram은 `turbo_steps`/`turbo_steps_t2i`). 새 이미지 도구의 defaultState에도 두 키를 넣고 `turboCtx.rerender`를 연결할 것. 미검증: 실제 렌더, 설정 저장, Krea2·Ideogram·Anima 외 화면.
- 2026-12-13 v0.51.0 (행 171, 노드 v1.93.0): Kandinsky = ComfyUI-KandinskySR(x2/x4, `kdVae`), UPSCALE도 RunningHub 스위치. Kandinsky는 로컬 전용이 아님(행 169 되돌림). 미검증: 실제 업스케일, VOSR/SeedVR2 RunningHub, 서버 전용 모드, 설치 배치 실행.
- 2026-12-13 v0.50.0 (행 170, 노드 v1.94.0): Ideogram 4.6(`src/tools/ideogram46/`, `#ideogram46`, `/ideogram46_one`). core·graphBuilder·layout·left·promptEdit·koView·imageUpload는 노드 JS 복사본(`@ts-nocheck`) — 노드가 바뀌면 다시 복사. 모델은 비상업 라이선스. 미검증: 실제 생성, RunningHub.
- 2026-12-13 v0.49.1 (행 169): RunningHub 백엔드에서 Kandinsky 노드는 로컬 실행(정규식 3곳: `local.mjs`·`runninghub.mjs`·`installDetect.ts`). VOSR2는 RunningHub에서 되므로 로컬 목록에 넣지 말 것. 미검증: 실제 업스케일.
- 2026-12-12 v0.49.0 (행 168, 노드 v1.92.0): 통합 UPSCALE 탭(`src/tools/upscale/`, `#upscale`, 출력 `one_upscale`, `/upscale_one`). 이미지 6종의 UPSCALE 모드 제거, SDXL은 ESRGAN/Refiner만. 갤러리는 krea2 `createGalleryOverlay(..., opts)` 재사용. 실서버 화면 확인(실행 없이). 미검증: 실제 업스케일, 설치 배치, 설치 앱, RunningHub. 노드 `gallery_tools`에 upscale 미등록(폴더/Tools 400) — 스튜디오에 보고함.
- 2026-12-11 v0.48.0 (행 167, 노드 v1.91.0): 프롬프트 히스토리에 모델 탭 + All(`shared/promptHistory.ts` `SOURCES`). 새 이미지 도구를 만들면 SOURCES에 추가. 미검증: 폰, 설치 앱.
- 2026-12-11 v0.47.0 (행 166, 노드 v1.90.0): H3 Image Prompt Edit — "✨ Prompt Enhance Write" 한 버튼 + "이미지 보고 쓰기" 체크, 비전 모델 같이/따로(`vision_same_as_prompt`, 따로면 이미지→글→프롬프트 2단계). LLM 요청을 가로챈 화면 확인만. 미검증: 실제 LLM, 폰, 설치 앱.
- 2026-12-11 v0.46.1 (행 165, 노드 v1.89.8): 이미지 도구는 한 번에 한 모델만 생성(`src/shared/genLock.ts`). 새 이미지 도구의 Generate에는 `runGen` + `mountGenLock`. POST를 막은 화면 확인만. 미검증: 실제 렌더, Folder Sequence 실행, 설치 앱.
- 2026-12-11 v0.46.0 (행 164, 노드 v1.89.7): H3 Write 요청에 `H3_REALISM_RULES`(노드와 같은 문구, `systemPromptH3.ts`) 추가. 미검증: 실제 LLM Write.
- 2026-12-11 v0.45.0 (행 163, 노드 v1.89.5): 통합 갤러리(All + 8개 모델 탭)와 Send to(39개 대상) — `src/shared/unifiedGallery.ts`. 새 이미지 도구는 `registerImageScreen` + `openGallery` + `previewSendRow`/`viewerSendRow`를 연결할 것. 실서버 화면 확인(생성 없이). 미검증: 실제 렌더 직후 Send, gallery.html, 설치 앱.
- 2026-12-10 v0.44.9 (행 162, 웹 전용·사용자 요청): RunningHub API 키/Workflow ID가 없으면 경고창(바로 입력)과 "⚠ … 미입력" 표시(`rhScreen.ts` `checkKey`/`openKeyBox`). 빈 키 저장소로 화면 확인. 미검증: 실제 키 입력 후, 설치 앱.
- 2026-12-10 v0.44.8 (행 161): Qwen 2.1 Stop이 "generation failed"로 보이던 것을 조용한 취소로(노드 v1.86.0). 미검증: 실제 Stop.
- 2026-12-09 v0.44.7 (행 160): 제목에 버전 표시(`vite.config.ts` `__APP_VERSION__`, `src/main.ts`, Tauri `lib.rs` set_title), LTX 2.5의 🔎·RunningHub 기억 제거(노드에 없음). 미검증: 실제 데스크톱 창 제목.
- 2026-12-09 v0.44.6 (행 159): SeedVR2 칸도 노드식 {local, rh} 기억(`trackMode`). 6개 이미지 도구·Krea2·SeedVR2 화면 확인. 새로고침 직후 복원은 노드에 없는 추가(웹은 로드 때 서버 설정이 상태를 덮어써서).
- 2026-12-09 v0.44.5 (행 158): 실행 거절 때 이름 묻는 `askName` 제거(노드 v1.80.5), 노드와 같은 문구로 멈춤.
- 2026-12-09 v0.44.4 (행 157, 원노드 대조 진행 중): 모델 로컬/RunningHub 기억을 노드 `rh_models.js`와 같은 방식(`tj_rh_model_mem`, 칸 순번 키, 백엔드 바뀔 때 교체)으로. **웹만의 설계 금지 — 기능은 노드 코드를 먼저 읽고 그대로 이식.** 미완: runninghub_image.js·minimax/runninghub.js·백엔드 줄·runninghub_backend.py 줄 단위 대조, 다른 도구/LoRA 행 확인.
- 2026-12-09 v0.44.3 (행 156): 상단바가 포인트·계정을 스스로 조회(홈·갤러리 등 스위치 없는 화면에서도 표시). 미검증: 실제 키로 서버 전용 모드, 설치 앱.
- 2026-12-09 v0.44.2 (행 155): "☁ 파일" 모델 이름 직접 입력 창 제거(사용자 결정: 이름을 손으로 쓰게 하는 기능은 어디에도 두지 말 것). 이름은 🔎로만, 존재 확인은 자동. 미검증: 설치 앱.
- 2026-12-09 v0.44.1 (행 154): SeedVR2 이름은 라이브러리 검색이 아니라 RunningHub 무료 검사로 받는 것만(`fillSeedvr2`, `cloud/models.mjs` seedvr2Names). 실제 RunningHub 3건(SeedVR2·VOSR·전용 LoRA) 성공. 미검증: 서버 전용 모드의 실제 검사, 나머지 도구 화면, 설치 앱.
- 2026-12-09 v0.44.0 (행 153): LTX 2.5 고르기, 화면별 RunningHub(ComfyUI 켜짐)에서도 고르기·값 복원(`tj-rh-changed`), Qwen 2.1 기억, 설정이 RunningHub 이름을 none으로 지우던 문제. 미검증: 설치 앱(사용자 확인), 화면별 스위치 버튼 자체(노드 config 경로 무응답), 실제 생성.
- 2026-12-09 v0.43.1 (행 152): 고른 RunningHub 이름이 칸 재생성 때 none으로 바뀌던 문제(`searchableSelect`가 목록에 없는 저장값을 유지), 검색 경쟁. 미검증: 설치 앱.
- 2026-12-09 v0.43.0 (행 151): 모델 고르기를 8개 이미지 도구+LoRA로 확대, 칸별 {local, rh} 기억(`applyRhMemory`), "RunningHub에 없는 모델" 사전 차단, 알림창→`toast`. 미완: LTX 2.5, ComfyUI+화면별 RunningHub 경로의 고르기(노드 `runninghub/search` 연결), Qwen 2.1 서버 설정 기억, 설치 앱.
- 2026-12-09 v0.42.0 (행 150): RunningHub 모델 고르기(`src/shared/rhModelSearch.ts`, 서버 `cloud/search.mjs`) + 설정 칸별 {local, rh} 기억. 새 모델 선택 칸에는 `addRhSearch`(+id). 미검증: 실제 RunningHub 검색·존재 확인, H3 외 도구 UNet 칸, 화면별 스위치 경로, LoRA 기억.
- 2026-12-09 v0.41.1 (행 149): ComfyUI가 한 번도 안 켜진 PC는 서버가 RunningHub로 고정(`comfy_seen`), 로컬 전환 거절, 설정 읽기 실패≠키 없음, RunningHub에서 Face Refine 경고 제거. 미검증: 설치 앱, 키 입력 후 재시작, 모델 미선택 안내 문구, Canvers에 같은 패턴(조언만).
- 2026-12-09 (행 145, v0.41.0): RunningHub에서 로컬 ComfyUI가 죽으면 연두색 점 항목 비활성(점 유지, 5초마다 확인, `installDetect.ts`). 새 점 항목에는 `data-local-box`(또는 select option)를 쓸 것. 가짜 로컬 서버로만 확인.
- 2026-12-09 (행 146, v0.41.0): Face Refine RunningHub 실행 + 로컬 없을 때 영상에서 얼굴 클릭. 실제 RunningHub 1회 성공(106초, 18.02포인트, 소리 유지, 고른 얼굴만 변경). 추가 실행은 지시 있을 때만.
- 2026-12-09 (행 147, v0.41.0): Face Refine 구간(`frStart`/`frLength`) + 원본에 이어 붙이기 + 남은 포인트 표시.
- 2026-12-09 (행 148, v0.41.0): RunningHub 포인트 부족·구독 안내창(`src/shared/rhMoney.ts`). 커밋할 때 맥 문서에 `__aosApp` 미설정 알릴 것.
- 2026-12-09 v0.40.0 (행 144): 노드 v1.78.0 이식. 이미지 도구의 에셋은 갤러리 선택 창 왼쪽 위(별도 버튼·팝업 없음), 모드 탭 맨 앞 `Asset`(`src/shared/assetTab.ts`). 미검증: 이미지 전용 탭의 Add/From Gallery, Prompt Edit 선택 창, 설치된 앱, 실기기.
- 2026-12-09 v0.39.1 (행 143): 에셋 업로드 답에 `duplicate: true`면 `update`를 하지 말 것(기존 에셋 이름이 바뀜). 가로챈 응답으로만 확인.
- 2026-12-09 v0.39.0 (행 142): 이미지 도구 8개 갤러리 선택 창 `📦 Asset Library`, 결과 `📦 To Asset`(+H3 Image 최종 결과, `src/shared/assetRegister.ts`). 새 이미지 도구/선택 지점에는 `openImageGalleryPicker(..., { assets: true })`. 미검증: 실제 등록, 렌더 후 등록, Prompt Edit 선택 창, 설치된 앱, 실기기.
- 2026-12-09 v0.38.3 (행 141, 노드 v1.76.4): RunningHub H3 생성에서 못 쓰는 옵션은 비활성화 + 실행 때 제외(`view.ts` `rhStrip`, 저장값 유지), 후처리만 연두색 점 + 로컬. **Acc 8Step LoRA는 일반 로라**(사용자 결정, 특별 처리 다시 넣지 말 것). 실제 RunningHub 미검증.
- 2026-12-08 v0.38.2 (행 140, 노드 v1.76.3): RunningHub 취소(즉시, `tj_rh_pending` 알림, 807), H3만 GPU 24/48(`tj_rh_h3_gpu`), 갤러리 정지, 작업 시작 때 백엔드 고정(`rhOn` 스냅숏 — 새 생성 경로도 같게), 화면과 `server-lib/cloud` 규칙을 같이 유지. 가짜 응답으로만 시험. 미검증: 실제 RunningHub, 갤러리 정지 버튼, poll 6회 실패, 설치된 앱, 폰. 스튜디오에 확인 요청 중: H3 기본 One-Take는 항상 로컬 실행.
- 2026-12-08 v0.38.1 (행 139): **백엔드 스위치는 생성 버튼 위, 화면별 저장**(사용자 결정, `src/shared/rhScreen.ts`; H3는 영상·이미지·후처리 공용). ComfyUI가 켜져 있으면 화면은 로컬 그대로이고 Generate만 노드의 `runninghub/*`로 보냄(키 = 노드 설정). ComfyUI가 없을 때만 상단바의 서버 RunningHub 모드(키 = `~/.ai-one-studio/cloud`). 새 생성 경로는 `queuePrompt`를 지나게 하고, 미리보기·전처리용 호출은 `{ local: true }`. 미검증: Z-Image 외 화면의 실제 RunningHub 실행, 여러 클립, 설치된 앱.
- 2026-12-08 v0.38.0 (행 138, 노드 v1.76.0): RunningHub 모드 + 로컬 ComfyUI 병행(`server-lib/cloud/local.mjs` — 서버가 그래프를 보고 `runninghub.mjs`가 거절하면 로컬에서 실행, 에셋 참조는 노드의 `runninghub/expand`, `/tj_node`·`/refmods` 전달). 로컬 전용 표시는 연두색 점 `#9be15d` + 툴팁 "Local Backend"만(글자·이모지 금지, 사용자 결정). 로컬 전용 노드 정규식은 `local.mjs`와 `installDetect.ts`의 `RH_LOCAL`을 같게 유지. 미검증: Audio Lock·One-Take·RefMod·Tiled·ReCaVSR 실제 로컬 렌더, Generate 버튼, 로컬 작업 Stop, R2I 라이브러리, 설치된 앱.
- 2026-12-08 v0.37.1 (행 137): 클라우드에서 RTX VSR 잠금 해제(영상 모드 Deblur 잠금은 유지). RunningHub 실제 확인: RTX VSR 2배·FlashVSR·RelayVSR x2·Denoise+Resize(페이지 콘솔에서 웹 그래프 전송). 미검증: RTX VSR 크기 지정 방식, 버튼으로 실행, 설치된 앱.
- 2026-12-08 v0.37.0 (행 136, 노드 v1.75.0): RunningHub에서 영상 후처리(`cloud/runninghub.mjs` postNodes/RH_NAMES — 노드 `_post_nodes`와 같게 유지)와 Split Sigma 사용, H3 Image T2I/R2I 16MP(`imgOfficialMp`), Qwen 2.1 I2I/Inpaint 수정. 클라우드에 새 노드를 쓰면 `cloud/h3.mjs` NODES, 새 모델 파일은 `data/rh_models.json`에 추가. 영상 생성 모드의 Deblur·RTX VSR은 클라우드에서 잠금(후처리에서만). 미검증: FlashVSR/RelayVSR/Resize 실행, 갤러리 후처리 실행, Generate 버튼으로 Split Sigma, Qwen 2.1·16MP 렌더, 설치된 앱.
- 2026-12-08 v0.36.0 (행 135): **RunningHub 백엔드** — 클라우드 모드에서는 웹 서버(`server-lib/cloud/`, `serve.mjs`·vite 공용)가 ComfyUI·노드 라우트를 대신 답함. 상태·키는 `~/.ai-one-studio/cloud`(시험은 `AOS_CLOUD_DIR` 임시 폴더, 키 출력 금지, 생성은 포인트 차감). 화면 잠금은 `shared/cloudMode.ts`, 로컬 모드의 미설치 노드 잠금은 `shared/installDetect.ts`(새 선택지에는 `data-need`). 모델 존재 확인 `cloud/models.mjs`(검사 그래프에 정상 출력 노드를 넣지 말 것 — 과금). H3 Image MODEL·VAE는 직접 선택(CLIP만 공유). 미검증: H3 R2I 클라우드, 실제 ComfyUI에서의 설치 잠금, 설치된 앱, 맥, 실기기.
- 2026-12-07 v0.35.0 (행 134, 웹 전용·사용자 요청): 첫 화면 새 디자인(`src/landing/menu.ts`, `logos/`), 갤러리 랜덤 띠(`galleryReel.ts`, 가린 사진 제외), 업데이트 헤드라인(`updates.ts` — **사용자가 느끼는 릴리즈마다 한 줄 추가**), footer 저작권 표기는 **TJ.CHOI (designloves2)** — 동일 인물(`LICENSE`·`README.md`도 같게, v0.35.0 뒤 커밋만 하고 릴리즈 없음), 상단 제목 = 홈. 루트 `Logos/`(원본)는 커밋 안 함. 미검증: 폰에서 띠·업데이트·footer, 설치된 앱.
- 2026-12-07 v0.34.0 (행 133, 노드 v1.72.0): RefMod 등록을 갤러리·플레이리스트·내 파일에서도(에셋에 추가 안 함). 미검증: 실제 인코딩·등록, 미리보기 저장, 영상 소스, 폰 화면.
- 2026-12-07 v0.33.0 릴리즈(행 132, 노드 SPEC_RELAY_HISTORY_REFMOD): (A) 프롬프트 히스토리 — `src/shared/promptHistory.ts`, 🕘 History 버튼(이미지 도구 8개·H3 이미지 헤더, Prompt Edit 팝업 4종, Music 가사/스타일), 설정의 "Prompt history" 줄. LLM 결과는 `markMachine`으로 표시해 기록에서 제외. 새 LLM 입력 지점을 만들면 `recordPrompt`/`markMachine`을 같이 넣을 것. (B) H3 RefMod — `src/tools/minimax_h3/refmod*.ts`, 왼쪽 RefMod 아코디언(Reference 모드), Asset 화면 Mods 탭, 그래프 단계, 선택 팩 ComfyUI-MiniMaxH3Mod(설치 배치 REPOS[32]), `/refmods` 프록시. 실서버 확인: history 추가/목록/전체삭제, RefMod 목록·삭제. 미검증: H3 영상·LTX·Music 화면, 가져오기, 실제 모드 렌더.
- 2026-12-05 v0.32.3 (행 131): H3 Image R2I 카메라 보드 이미지 깜빡임 수정 — `getImageURL`에는 시각 값이 붙지 않는 주소를 줄 것(`outputViewUrl` 쓰지 말 것). 미검증: 화면 확인.
- 2026-12-05 v0.32.2 (행 130): GPU 장치에서 제한 없는 것은 **OpenRouter와 Vertex 프록시뿐**(사용자 지정). 서버 장치(노드 `llm_gpu_gate.py`)도 같은 규칙으로 바꿨다고 스튜디오 세션이 알림(그쪽 미커밋). 미검증: 실제 Vertex 호출.
- 2026-12-05 v0.32.1 (`PORT_LEDGER.md` 행 129, 웹 전용·사용자 요청): GPU 작업은 한 번에 하나(`src/shared/gpuGate.ts` — 로컬 LLM과 생성이 서로 거절, 번역은 대기, OpenRouter는 제외, Connect Custom은 GPU로 간주). 새 LLM 라우트를 쓰면 `LLM_ROUTE`에 추가할 것. H3 Image 메인 Refine 진행 표시. 미검증: 실제 LLM·렌더, 도구별 안내창, 설치된 앱.
- 2026-12-05 v0.32.0 (`PORT_LEDGER.md` 행 128): 노드 v1.69.0 이식 — H3 Image T2I/R2I에 Camera Control·✨ Prompt Enhance·⌨️ Save Prompt, 카메라 "Numbers in sentence"·CW/CCW 표시(TJ_NODE v2.36.0+). 요청을 가로챈 화면 확인만. 미검증: R2I 생성·Write, 에셋 참조, Auto Enhance, 실제 LLM·렌더, 설치된 앱.
- 2026-12-05 v0.31.0 (`PORT_LEDGER.md` 행 127): 노드 v1.68.1까지 이식(H 좌/우 이름 수정, 높이를 바꿔도 고른 앵글 유지) — 이미지 도구 8개 ✨ Prompt Enhance·⌨️ Save Prompt(`src/shared/promptHeader.ts`), 카메라 패널(앵글 호·높이 바·아코디언·문장 칸 고정). 미검증: 실제 LLM, 실제 프리셋 저장, 렌더 방향, 실기기 터치, 설치된 앱.
- 2026-12-05 v0.30.0 (`PORT_LEDGER.md` 행 126): 노드 v1.67.0 이식 — 이미지 도구 8개 Camera Control(`src/shared/cameraControl.ts`·`cameraScene.ts`, 노드 팩 TJ_NODE v2.32.0+ 필요, `comfy_paths.json`에 `/tj/camera`). 요청을 가로챈 화면 확인만 함. 미검증: 실제 렌더·LLM, Image→Prompt Write, 갤러리 기록, 실기기 터치, 설치된 앱.
- 2026-12-04 (헤드리스만, 릴리즈 없음): `h3-image-headless/` 추가 — Hermes용 MiniMax H3 Image Generator CLI(공식 노드 T2I/R2I, 웹 `buildOfficialImageGraph` 이식; 설명은 폴더의 README.md). 기존 `h3-headless`의 `imagegen_*`는 예전 영상 파이프라인 방식. 확인: 서버에 `--dry-run`(노드 존재·필수 입력). 미검증: 실제 생성·업로드·갤러리 메타 저장·맥 실행.
- 2026-12-03 v0.29.1 (`PORT_LEDGER.md` 행 125): 노드 v1.66.1 이식 — 갤러리 Load more를 눌러도 보던 위치 유지(`galleryLayout.ts`의 `keepScroll` + Masonry 재계산 때 스크롤 복원). Krea2·H3 영상·H3 이미지에서 Grid/Masonry 확인. 미검증: LTX 갤러리(Load more가 뜰 만큼 영상이 없음), 불러오기 창, 설치된 앱, 터치 기기.
- 2026-12-03 v0.29.0 (`PORT_LEDGER.md` 행 124): 노드 v1.66.0 이식 — 갤러리 Privacy 스위치(👁 Show 앞 `🔒 Privacy ON/🔓 OFF`, ON = 가린 사진을 썸네일에서 완전히 제외, 기본 OFF, `tj_gallery_privacy`). `sensitiveMedia.ts`의 `addPrivacyFilter`; H3 영상 갤러리는 카드를 직접 넘김; 음악 커버는 제외. 미검증: H3/LTX 영상 갤러리·불러오기 창·ITDA 화면.
- 2026-12-03 v0.28.0 (`PORT_LEDGER.md` 행 123): 노드 v1.65.0 이식 — H3 Image Generator(T2I/R2I 최종 실행)에 ⏭ Next Gen(영상 모드와 같은 큐·📋 목록, 끝나면 1번 항목이 패널을 이어받아 실행, Stop = 큐 전체 비움, 미리보기·Character Sheet는 큐 대상 아님). `dispatchGenerate()`로 모드별 실행기를 고름. 미검증: 실제 렌더(GPU)·큐 화면·Stop 동작.
- 2026-12-03 v0.27.0 (`PORT_LEDGER.md` 행 121·122): (1) 노드 d92ef6a 갤러리 개편 이식 — 왼쪽 폴더 트리(`src/shared/gallerySidebar.ts`, 만들기/이름변경/삭제/Move to…/끌어놓기), 이미지 도구 8개·H3 이미지·H3 영상·LTX·불러오기 선택 창에 적용, 갤러리 전체 창 + `P` 키(`galleryFull.ts`), 🔍 썸네일 슬라이더(`tj_gallery_thumb`), 눈 아이콘 ◍/◯. 노드 팩 v1.56+ 필요. H3 영상 갤러리는 원래 있던 카드 체크박스로 Move(별도 Select 없음). (2) 노드 v1.64.0 Asset 카테고리 관리(`reflibCategories.ts`, 서버는 TJ_NODE a96bfd4 — ComfyUI 재시작 필요). 미검증: 실제 폴더 만들기·이동·삭제, 끌어놓기, P 키, 카테고리 추가·이름변경·삭제·순서, 설치된 앱.
- 2026-12-02 v0.26.2 (`PORT_LEDGER.md` 행 120, 웹 전용·사용자 요청): 영상 갤러리(H3·LTX 2.5) 플레이어에 `⬇ Video Download` 버튼(상단 바, ✕ 앞)과 영상 우클릭 메뉴(`downloadVideo`/`attachMediaContextMenu`, `src/shared/imageDownload.ts`). 가려진(눈가리기) 영상은 보이게 한 뒤에만 받음. 미검증: 플레이어 화면, 실제 영상 받기, 설치된 앱.
- 2026-12-02 v0.26.1 (`PORT_LEDGER.md` 행 119, 웹 전용·사용자 요청): 갤러리 큰 이미지 보기에 다운로드 — `⬇ Image Download` 버튼(H3 이미지 갤러리는 Previous Image와 Next Image 사이, 이미지 도구 8개는 버튼 줄)과 그림 우클릭 메뉴(앱에는 브라우저 우클릭 메뉴가 없음). `src/shared/imageDownload.ts`. 영상 갤러리·불러오기 선택 창·Compare는 미변경. 미검증: 큰 이미지 화면, 설치된 앱에서 저장 위치.
- 2026-12-02 v0.26.0 (`PORT_LEDGER.md` 행 116·117, 노드 미커밋 작업 이식): (1) Qwen 2.1 EDIT 📁 Folder Sequence(`src/shared/folderSequence.ts`, 폴더 그림을 한 장씩 Image 1로, 원본 크기·Limit, 원본 이름으로 저장, `/tj_shared/folder_seq/discard`) + 프리뷰 배경색 상자(`src/shared/previewBg.ts`, 🔓 왼쪽). (2) 갤러리 선택 창·에셋 가져오기가 각 도구 설정 출력 폴더를 읽음(`resolveToolSubfolders`), 기본 폴더 `one_*`로 통일(Qwen 2.1 `one_qwen21`, Anima, Moss). (3) 갤러리 선택 창에 Anima 탭(노드 v1.62.0, 행 118). 미검증: Folder Sequence 화면·실제 실행(GPU)·Stop, 설정 폴더 변경 시 갤러리, 선택 창 화면.
- 2026-12-01 v0.25.1 (`PORT_LEDGER.md` 행 115, 웹 전용·사용자 요청): 모델·LoRA 목록 자동 갱신 — 화면이 목록을 한 번만 읽던 문제. LoRA 선택 상자는 마우스를 올리거나 포커스하면 다시 읽음(`src/shared/loraList.ts`), 각 도구 설정은 창 포커스·화면 보임·선택 상자 접근 때 `/models`를 비교해 바뀌었을 때만 갱신(`src/shared/modelRefresh.ts`). 새 모델 선택 상자는 `searchableSelect`(자동 연결) 또는 LoRA면 `loraSelect`를 쓸 것. 노드와 다름 — 노드·캔버스 세션에 방식 제안함. 미검증: 도구별 화면, 데스크톱 앱, Music·왼쪽 메뉴 업스케일 칸(미변경).
- 2026-12-01 v0.25.0 (`PORT_LEDGER.md` 행 114): 노드 v1.61.0 이식 — H3 Image Generator(T2I/R2I) 전용 Prompt Edit(`src/tools/minimax_h3/imagePromptEdit.ts`, T2I/R2I 전환, 모델 형식 고정), R2I 참조를 에셋 라이브러리에서 고르기(`imgRefSource`/`imgAssetRef`, `@토큰` → Generate 때 `<Picture N>` + input 폴더 복사), R2I Write가 참조 그림을 보고 씀(`/tj_studio_one/llm/h3_image_write`, OpenRouter/Connect Custom만). Character Sheet는 그대로. 미검증: 실제 LLM 호출, 에셋 선택 후 @ 목록, 라이브러리 참조로 렌더, Reuse.
- 2026-12-01 (문서만, `PORT_LEDGER.md` 행 113): 노드도 같은 미리보기 손잡이 수정을 v1.60.1(3f0efda)로 릴리즈. Prompt Edit LLM 동기화 문제는 노드에 원래 없음(노드는 매번 저장값을 읽음).
- 2026-12-01 v0.24.2 (`PORT_LEDGER.md` 행 112): (1) H3·LTX 2.5 미리보기 크기 조절 손잡이가 진행 상태바 위를 지나가면 놓아도 계속 잡혀 있던 문제 — 포인터 캡처가 풀리거나 버튼이 이미 놓였으면 드래그 종료. (2) 데스크톱 앱 창이 1120px보다 좁으면 화면을 축소(`fit_zoom`, `src-tauri/src/lib.rs`)해서 모바일 화면으로 바뀌지 않음(브라우저는 그대로). 미검증: 실제 렌더 중 드래그, 설치된 앱에서 축소 화면.
- 2026-12-01 v0.24.1 (`PORT_LEDGER.md` 행 111): Prompt Edit(H3 이미지 + 이미지 도구 8개)의 backend settings가 설정 화면에서 바꾼 LLM 값을 따라가지 않던 문제 — 팝업이 도구 화면을 열 때 한 번 읽은 사본을 계속 썼음. 팝업을 열 때마다 `reloadLLMSettings`로 다시 읽음. 미검증: 화면 확인.
- 2026-11-25 v0.24.0 (`PORT_LEDGER.md` 행 108~110): (1) 노드 Moss **I2I Depth 탭 + EDIT 모드** 이식(모드 순서 T2I·R2I·I2I·EDIT·INPAINT, `buildDepthGraph`/`buildEditGraph`, Send to는 `applySentImage`로 I2I/Inpaint 작업 크기 갱신 + Inpaint 마스크 삭제). (2) **터보 LoRA** 8개 이미지 도구(`src/shared/turboLora.ts`; 설정 Model 탭 선택·강도, Seed 위 Turbo Mode 토글, 그래프 빌드 때만 LoRA 맨 앞 삽입). (3) 이미지 불러오기·라이브러리 가져오기에 H3 Image / H3 Frames 탭(`toolGalleryUrl`). 노드가 알려 준 비교 화면 밀림 버그는 웹에 없음. 미검증: Depth/EDIT·터보 켠 실제 렌더, Send to 클릭, EDIT 패널 화면, 나머지 7개 도구 토글 화면, H3 picker 탭 화면. 웹 picker에는 Anima 탭이 원래 없음(노드엔 있음).
- 2026-11-25 v0.23.1 (`PORT_LEDGER.md` 행 107): 이미지 도구 LLM 백엔드의 **기본값**(저장값이 없을 때)을 Local GGUF -> Connect Custom으로 변경(텍스트·비전). 저장된 값·서버 설정은 그대로. 자동 전환 코드는 사용자 요청으로 넣지 않음(OpenRouter 없는 사람도 있음). H3/LTX 2.5/Music(`backend: "local"` 고정)·번역·qwen21은 미변경, 요청 시 변경. 노드 TJ_NODE의 "모델 없음" 안내문 요청(오류 문구 표시, 첫 설정 안내)은 웹에 아직 미적용. 미검증: 화면.
- 2026-11-22 v0.23.0: (1) 노드 v1.56.0(6341603) **갤러리 도구** 이식 — 모든 갤러리 헤더 `🧹 Tools` 팝업(Cleanup / Merge folder / Trash), `src/shared/galleryTools.ts`, 서버 경로 `/tj_shared/gallery_tools/*`는 노드 팩 제공(**노드 팩 v1.56.0 이상 + ComfyUI 재시작 필요**). (2) LTX 2.5 설정·H3 LTX Upscale 빠른 LLM 창의 OpenRouter 목록이 저장된 모델 하나만 보이던 문제(실패 목록 기억) — `fetchOrModels` 사용. 맥 전달 문서 `docs/MAC_HANDOFF_GALLERY_TOOLS.md`(맥은 재빌드 불필요, `confirm()` 확인만). `PORT_LEDGER.md` 행 105·106. 미검증: 화면에서 팝업, 실제 정리·병합·복원, 맥 앱에서 confirm(), LTX 설정 목록 화면. 노드 쪽 참고: 노드의 LTX·H3 설정·`llm_panel.js`에 같은 목록 캐시 문제가 있음(노드 세션에 알림).
- 2026-11-21 (문서만): 맥 세션이 `mac-v1.0.0`(커밋 494e824, 임시 배포: ad-hoc 서명·공증 없음, 자동 업데이트 없음, latest 아님)을 올림. README에 데스크톱 앱(Windows·macOS) 절·서버 단독 실행·프로젝트 구조 추가. 맥 쪽 상태는 `macos/STATUS.md`(맥 세션이 씀)에서 확인.
- 2026-11-21 (문서만, 릴리즈 없음): `docs/MACOS_APP_SPEC.md` — macOS 앱(Xcode, Swift + WKWebView) 작업 명세서를 맥 세션 전달용으로 작성. 맥은 **원격 접속 중심**(백엔드는 Windows 서버의 `serve.mjs`, 로컬 모드는 2단계), 서비스 토큰·ComfyUI 직접 주소는 1단계 제외. 맥 세션은 `macos/` 폴더에서만 작업하고 서버·웹앱 변경은 웹 세션에 요청. 사용자가 정할 것: Apple Developer 계정, 서버 주소 형태, 접속 보호(서버에 인증 없음), 배포 대상. 아직 맥 쪽 구현은 시작 안 됨.
- 2026-11-18 v0.22.4: 이미지 도구 LLM 설정의 OpenRouter 텍스트 모델이 저장해도 예전 값(deepseek)으로 되돌아가던 문제 — 패널은 옛 키 `or_model`에만 저장했고 노드·Prompt Edit·불러오기는 `or_model_text`를 먼저 읽어서 서버에 남은 옛 `or_model_text`가 이겼음. 모델을 고르면 두 키를 같이 저장(`shared/llmBackendPanel.ts`). 서버의 옛 값은 건드리지 않음 → 사용자가 한 번 다시 고르면 됨. `PORT_LEDGER.md` 행 104. 미검증: 화면에서 고른 모델이 새로고침 후 유지되는지. LLM 설정 키 이름: 텍스트 `or_model_text`(+옛 `or_model`), 비전 `or_model_vision`.
- 2026-11-18 v0.22.3: (1) 노드 v1.55.0(c4d7d31) 이식 — H3 이미지 T2I/R2I 그래프가 LoRA를 4개까지 적용(`buildImageLoraChain`의 `max`, 공식 그래프만 4, Character Sheet는 3 유지). (2) LLM 실시간 줄을 왼쪽 아래(Generate 버튼 위에 겹침)에서 하단 중앙으로 이동(`shared/llmLive.ts`). `PORT_LEDGER.md` 행 103. 미검증: 실제 LLM 호출 중 줄 표시, LoRA 4개 렌더, 설치된 앱 창에서의 위치. 좁은 창(800폭)에서는 가운데 줄이 Stop 버튼과, 넓은 창에서는 프롬프트 입력창 아래쪽과 겹칠 수 있음.
- 2026-11-18 v0.22.2: H3 Image Generator에서 LoRA를 추가하면 목록이 안 나오던 문제 — 이미지 패널이 LoRA 목록을 스스로 불러오지 않았음(영상 모드 패널만 불러옴). 노드의 `mountImgLoraPanel`로 교체(⟳, 카드, 트리거 단어, 최대 4개)하고 열 때 목록을 불러옴. 화면에서 목록 797개 확인. `PORT_LEDGER.md` 행 102. 미검증: LoRA를 골라 실제 렌더. 노드 쪽 참고: UI는 4개까지 받지만 그래프(`buildImageLoraChain`)는 앞 3개만 적용 — 웹은 노드와 같게 둠.
- 2026-11-18 v0.22.1: (1) 데스크톱 앱에 로컬/원격 선택 화면으로 돌아가는 방법 — 모든 페이지 오른쪽 아래 ⇄ 버튼, 메뉴 단축키 Ctrl+Shift+K, 메뉴는 `navigate`로 이동(`src-tauri/src/lib.rs`). Canvers 세션에 조언으로 전달함. (2) 노드 5dcc490 이식 — H3 이미지 갤러리 선택 모드의 "Images / Video frames" 탭(`listImages` scope), 프리뷰 프레임 도착 시 큐 배너 숨김; 갤러리 삭제는 서버가 세트 삭제하므로 웹 변경 없음. `PORT_LEDGER.md` 행 101. 미검증: 앱 창에서 ⇄ 버튼·단축키, 갤러리 탭 화면, 실제 frames 폴더, 0.22.0에서 0.22.1로 자동 업데이트.
- 2026-11-18 v0.22.0 (웹 전용): (1) **데스크톱 앱(Tauri/Rust)** — 설치 파일 + 포터블 zip. 앱이 번들된 `serve.mjs`(포트 8778 고정)를 숨김으로 띄우고 창으로 연다. 자동 업데이트(GitHub `latest.json`, 서명). 설명은 `docs/DESKTOP_APP.md`. (2) 운영용 서버 `serve.mjs`(`npm start`, `start.bat`) + ComfyUI 경로 목록 `comfy_paths.json`(vite.config.ts와 공유 — 새 라우트는 여기에만 추가). (3) 로컬/원격 연결 설정(`server-lib/connection.mjs`, `/aos/connect`). (4) H3 설정 화면을 노드처럼 8개 탭으로. `PORT_LEDGER.md` 행 100. 미검증: 설치 후 앱 창, 연결 메뉴, 자동 업데이트, 원격/https/토큰 경로, 긴 렌더, 탭의 모바일 화면. 업데이트 서명 키는 `C:\Users\desig\.tauri\ai-one-studio.key`+`.pass`(저장소에 넣지 말 것, 백업 필요). 빌드에는 Windows SDK `rc.exe` 경로가 PATH에 있어야 함(사용자 PATH에 등록됨). 앱 창의 localStorage는 브라우저(8774)와 별개 저장소.
- 2026-11-17 v0.21.2: (1) OpenRouter 모델 목록이 한 개만 보이던 문제 — 실패/빈 목록을 페이지 내내 캐시하던 것을 고침(`fetchOrModels`, `llmBackendPanel.ts`). (2) H3 Image Generator 실행 중 "waiting in the ComfyUI queue" 문구가 안 사라지고 미리보기가 없던 문제 — `samplingActive` 설정 + 공용 라이브 미리보기(`shared/livePreview.ts`) 연결. `PORT_LEDGER.md` 행 99. 미검증: 실제 이미지 생성과 라이브 프레임(KJNodes 필요), OpenRouter 목록 화면.
- 2026-11-15 v0.21.1 (문서만): 노드가 이 변경을 v1.54.0(커밋 f72a6c4, 태그 v1.54.0)으로 릴리즈 — 웹 v0.21.0이 그 이식. README에 Split Sigma / Postprocess Latent Upscale 설명 추가, `PORT_LEDGER.md` 행 98.
- 2026-11-15 v0.21.0 (노드 v1.54.0 대응): 노드 v1.53.1 이후(3665c80, 5f63d93) 이식 — H3 영상 Sampler/Scheduler 전체 목록, Split Sigma = Turbo step의 LOW + HIGH(`hiresHighSteps`, 4/6/8 스텝 로라, Tiled 포함), Postprocess Use H3의 Turbo step/HIGH 입력(`ppH3Steps`, `ppH3HighSteps`), 클립 메타 우선 `ppH3Plan`(LLM은 최후, 첫·끝 프레임 2장). `PORT_LEDGER.md` 행 96·97. 타입 검사·빌드만 함. 미검증: 실제 렌더, 화면, REF2VA/T2VA 재실행, LLM 경로.
- 2026-11-13 v0.20.2: H3 Image Generator Sampling 패널의 Sampler/Scheduler가 ComfyUI 전체 목록을 보여줌(`shared/samplerLists.ts`). `PORT_LEDGER.md` 행 95. 화면 확인은 미검증.
- 2026-11-13 v0.20.1: T2I에서 "EmptyImage is not available"로 막히던 버그 수정 — 기본 노드(EmptyImage, ModelSamplingAuraFlow)는 가용성 목록에 없어서 `has()` 검사를 지움. 코어 노드는 `has()`로 막지 말 것(목록에 있는 것은 `MMH3_CORE_NODES`와 H3 Image 노드뿐). `PORT_LEDGER.md` 행 94. 실제 T2I 렌더는 미검증.
- 2026-11-13 v0.20.0 (노드 v1.53.0, 커밋 c8cf45e 대응): Image Generator T2I/R2I 추가 기능 — 결과 이미지 휠 확대·드래그·더블클릭 맞춤 + ⛶ 전체화면, Sampling 패널(Sampler/Scheduler/Steps/CFG/Use Shift+Shift, `MiniMaxH3SigmaShift`), T2I `H3 prompt weight`(EmptyImage 검정을 images.image_0), R2I `Warn if no reference image`, `➡ Send to R2I`. Character Sheet 미수정. `PORT_LEDGER.md` 행 93. 타입 검사·빌드만 함. 미검증: 화면에서의 휠/드래그 동작, Shift·prompt weight 그래프의 실제 렌더, Send to R2I.
- 2026-11-13 v0.19.1 (노드 v1.52.1, 커밋 8cc7618·태그 v1.52.1 대응): v0.19.0 이후 전부 릴리즈 — 같은 영상 검증(ReCaVSR 노드와 완전 동일, RelayVSR 기준선 안, R2I + Auto Enhance/Refine 실제 LLM 확인; `PORT_LEDGER.md` 행 90), Auto Enhance가 R2I에서 T2I 모델 포맷을 쓰던 문제 수정, RelayVSR Seed 기본 42 고정 + 옵션 칸, n_ctx 기본값 16000, Image Generator 프롬프트 줄(Auto Enhance가 Refine 왼쪽, 버튼 글자 `Running…`; 행 91). README 갱신(행 92). 미검증: Seed 칸 화면 표시와 시드 지정 RelayVSR 실행, ReCaVSR/RelayVSR 2단계(two-pass) 조합, 실제 설치 배치 실행.
- 2026-11-13 v0.19.0 (노드 v1.52.0, 커밋 70275ae·태그 v1.52.0 대응): 노드 작업 3가지 이식 릴리즈 — [1] ReCaVSR·RelayVSR 업스케일(행 86), [2] H3 Image Generator 공식 노드 T2I/R2I + Generate 버튼 버그 수정(행 87), [3] ComfyUI 네이티브 Generate Text 옵션(행 88, `src/shared/nativeLlmOpts.ts`). 웹 설치 배치에 웹이 쓰는 팩 5개 추가. `PORT_LEDGER.md` 행 89. 미검증: 실제 ReCaVSR/RelayVSR 렌더, Reference to Image, 실행 중 LLM으로 Auto Enhance/Refine, 설치 배치 실행.
- 2026-11-08 v0.18.5: LTX 2.5 Resize 설정 9개와 `saveUnprocessed`가 새로고침하면 사라지던 문제 수정(`defaultState` 허용 목록에 없었음, 노드 a74267c). 화면이 `state.x =`로 쓰는 키는 반드시 해당 도구 `core.ts`의 `defaultState`에도 넣을 것. `PORT_LEDGER.md` 행 85.
- 2026-11-08 v0.18.4: (웹 전용, 사용자 요청) Split Sigma Final MP가 Start MP보다 작으면 Start MP로 올림(`hiresMp()`), FlashVSR 시드 0 = 랜덤(LTX·H3). 노드는 그대로라 노드와 차이가 생김 — 노드 세션에 알림. `PORT_LEDGER.md` 행 84. 실제 렌더는 미검증.
- 2026-11-08 v0.18.3: LAN 주소(http)로 열면 앱이 시작 못 하던 문제 수정 — `crypto.randomUUID()`는 보안 컨텍스트에서만 있음. 새 코드는 `src/shared/uuid.ts`의 `uuid()`를 쓸 것. `PORT_LEDGER.md` 행 83. 실제 다른 PC에서의 접속은 미검증.
- 2026-11-08 v0.18.2: 전체 점검 — 버그 3건 수정(도구 화면을 다시 열 때마다 큐 감시 타이머가 쌓임: `src/shared/viewScope.ts`, 인용문 속 `@태그` 번역 실패: `bilingual.ts`, LLM 줄이 안 사라질 수 있음: `llmLive.ts`). `PORT_LEDGER.md` 행 82. 새 화면 코드에서 `setInterval`/`document.addEventListener`를 직접 쓰지 말고 `viewInterval`/`viewListener`를 쓸 것(라우터가 화면을 다시 그리므로).
- 2026-11-03 v0.18.1: 이미지 도구 8종의 원본 이미지 칸 — 404 확인 중에 이미지를 바꾸면 새 이미지가 지워지던 버그 수정(노드 8898422, `PORT_LEDGER.md` 행 81). 경쟁 상황 자체는 미검증.
- 2026-11-03 v0.18.0: LLM 실시간 줄(화면 왼쪽 아래) 추가 — `src/shared/llmLive.ts`, `tj_llm_progress` + 웹이 직접 큐에 넣는 TextGenerate 그래프. `PORT_LEDGER.md` 행 80(행 79 정정). 로컬 GGUF 실제 호출로 줄(입력 읽는 중 -> 쓰는 중 토큰 수 -> 완료) 확인함. OpenRouter/Custom·네이티브 TextGenerate 그래프 실제 실행은 미검증.
- 2026-11-03: 노드 e0f4075(LLM 라우트 `tj_llm_progress`/`call_id`/`usage`) 확인 — 서버만 바뀜, 웹 변경 없음(`PORT_LEDGER.md` 행 79). 웹에 `~토큰` 표시를 넣으려면 노드에 없는 UI라 표시 위치 결정이 먼저 필요.
- 2026-11-03 v0.17.1: 설치 배치 `install_comfyui_dependencies.bat`에 Tiled 팩 추가(REPOS[26], ALT[26]), 설치 안내 문서 갱신. `PORT_LEDGER.md` 행 78(행 77의 "웹에 설치 목록 없음" 정정). 배치 실행은 미검증. 웹 배치는 노드의 목록(29번까지)보다 짧음 — 이번 지시 범위 밖.
- 2026-11-03 v0.17.0: H3 업스케일러 B를 Kimchy -> 자체 포크 "H3 Latent Upscale Tiled (TJ)"로 교체(노드 id `TJLatentUpscaleTiledMP`, 값 `tiled`, 키 `hiresTiled*`/`ppH3TiledFinalMp`, 옛 저장값·프리셋·클립 메타 자동 변환). `PORT_LEDGER.md` 행 77. 실제 렌더와 새 팩은 미검증.
- 2026-11-03 v0.16.2: Split Sigma 설명 블록을 체크박스 옆 `?` 툴팁으로 교체(노드 반영). `PORT_LEDGER.md` 행 76.
- 2026-11-03 v0.16.1: 노드 885bf51 이식(Split Sigma 칸 = LOW Sigma step, 그 아래 읽기 전용 HIGH Sigma 줄, 크기 줄은 크기만). `PORT_LEDGER.md` 행 75. 실제 렌더는 미검증.
- 2026-11-03 v0.16.0: 노드 e5fbdd0 이식(H3 "7+1" -> Split Sigma 이름 변경, Latent Upscaler 분할 스텝 입력 `hiresSplitStep` 1~7, 업스케일 배너). `PORT_LEDGER.md` 행 74. 실제 렌더(분할 스텝 < 7)와 실행 중 배너는 미검증.
- **직접 검증 못 한 것**(GPU 작업이 필요해서): 실제 분할 렌더/조각 재연결, 실제 Long Shot·One-Take Write, 실제 Refine 결과 창,
  "한글 번역 사용"을 끈 채 실제 Generate, 프롬프트 세트의 한국어 저장/불러오기 왕복(서버 재시작 필요), Charsheet 헤더 버튼 화면 확인.
- 미완료/다음 할 일: 노드의 다음 `SPEC_RELAY_*`가 오면 이식. 구체적인 대기 작업 목록 파일은 없음(확인 필요).
- 2026-10-29: 사용자 지시로 이 세션이 **Canvers 저장소**(`C:\AI\AI-One-Studio-Canvers`)에 Director Mode(모드 3개: Director / Canvas / Simple)를 만드는 중. 이 웹 저장소 코드는 바뀌지 않음. 설계·진행·미검증 목록은 Canvers의 `CLAUDE.md` 8절과 `docs/DIRECTOR_MODE_IMPLEMENTATION_PLAN.md`에 있음(기능이 끝날 때마다 커밋 + 인수인계 갱신, 최신 커밋 c5e96be). 인계받는 모델은 그쪽 `CLAUDE.md`부터 읽을 것.

## 9. 작업을 끝낼 때 갱신할 것
1. `CHANGELOG.md`(새 버전 항목)  2. `PORT_LEDGER.md`(새 행: 무엇을, 어떻게 확인했고 무엇은 못 했는지)  3. `package.json` 버전
4. **커밋/푸시/릴리즈/버전업을 할 때마다 `docs/MAC_SYNC_FROM_WEB.md`의 변경 기록에 한 줄 추가(커밋 해시·태그·맥 영향: 없음/확인/조치 필요)하고 같은 커밋에 포함**(맥은 다른 PC라 git 문서로만 전달됨; 맥 세션의 `macos/STATUS.md`는 읽기만). 또한 **이 `CLAUDE.md`를 반드시 갱신해 같은 커밋에 포함**(특히 8절: 최신 버전, 최근 작업, 미검증 항목, 다음 할 일; 낡은 구조·명령·규칙도 함께)  5. `npx tsc --noEmit -p .` 통과 확인 후 커밋·태그·push.
- 보고는 쉬운 말로: 끝남/안 끝남, 되는 것/안 되는 것, **확인한 것과 확인 못 한 것을 구분**.

## 10. Claude Code 전용 기능에 기대는 부분 (다른 모델은 무시해도 됨)
- `.claude/skills/`(`hermes-job-json`, `ltx25prompt`, `minimax-h3-prompt`, `studio-image-prompt`): 프롬프트·job.json 작성용 스킬. 같은 규칙은 해당 폴더의 `SKILL.md`를 일반 문서처럼 읽으면 됩니다.
- `.claude/launch.json`: 미리보기 도구용 개발 서버 설정(`npm run dev`, 포트 8774)일 뿐, 수동으로 같은 명령을 실행하면 됩니다.
- 메모리 파일/세션 간 메시지(`TJ_STUDIO_ONE-10월` 등 다른 Claude 세션과의 지시 전달)는 Claude 환경 기능입니다. 지시는 위 `SPEC_RELAY_*` 문서와 `PORT_LEDGER.md`로 대체 가능.
