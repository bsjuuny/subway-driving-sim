# 이촌–동작 로컬 수정본

2026-12-17 · cab-supply-7 · 커밋·푸시·외부 배포 없음

운전실의 조명·와이퍼·기적·방송·정보 화면을 3D 조작부에서 직접 사용하도록 연결했다. 와이퍼는 중앙 데스크로 옮겼다. 방송기의 상태/음량 표시, 화면 메뉴의 좌표 입력, 기적 복수 입력과 놓기/취소 처리를 보완했다. 임의 중앙 SIM 기동판은 추가하지 않았다.

기존 노선·운전 기능·키보드·G 패널과 원본 하늘·노을은 유지했다. 냉간 기동용 전원·주차제동은 기존 G 패널에 남아 있다.

**실차 전체 위치와 기능의 정밀 재현은 완료하지 못했다.** 작동하는 37개 선택 대상을 모두 실차 확인된 버튼이라고 해석하면 안 된다. 보조판/방송기 키 배정과 화면 메뉴는 재구성이고 상단 선택기 2개는 미확인이다. [항목별 근거](CAB_RESEARCH.md).

## 검증

- 원본 DOM ID 95개·패널 명령 25개, 노선/하늘/운전 로직 보존 검사.
- 44개 모델 선택 대상과 레지스트리 일치, 직접 레버·후진·문·조명·와이퍼·방송 입력.
- RDOS 동시 입력, 입력 취소, 정차/키 조건. 와이퍼 왕복·끝단 복귀.
- 방송 6개 오디오 파일 재생, 음량·정지·반복·음소거·배터리 차단. 화면 메뉴 9개 좌표.
- 15종 효과음 PCM, 기적 지속/종료/음소거/포커스 이탈/오디오 재개. 실제 스피커 청음이나 실차 음색 일치 검증은 아님.
- Chrome/Windows 및 모바일 화면·터치 에뮬레이션. 실물 모바일/Safari 미검증.

기록: verification/contracts.json, cab-controls.json, direct-controls.json, screen-input.json, rdos-wiper.json, audio-current.json, cab.json, play-build.json. 과거 preserved-panel.json/historical-full-controls.json은 이전 빌드 이력이다.

## 실행

- http://127.0.0.1:8766/?design=cab-supply-7
- cab-review.html: 최신 화면
- subway-design-source.zip: 수정 소스·에셋·라이선스
- subway-design-web.zip: 정적 웹 빌드. 압축 해제 후 HTTP 서버로 실행
- 소스: npm ci → npm run build:web

기존 차량·인물·주변 건물·역·나무 모델 개선은 그대로 보존했다. 라이선스/출처는 SCENERY_SOURCES.md와 assets에 있다.

상단 왼쪽 AC/DC 선택기를 돌리면 전원 선택이 바뀌고 게임 주차단기가 열립니다. 이촌–동작은 DC 구간이며 선택기와 전차선 방식이 일치할 때 기존 차단기 투입 조건을 적용합니다. 위치는 기존 341032 사진 판독 기록, 작동은 [교직절환 연구](https://railway.or.kr/Papers_Conference/201611/pdf/KSR2016A014.pdf)와 [서울시 전력구간 자료](https://mediahub.seoul.go.kr/archives/140936)를 참조했습니다. 이 차번의 상세 회로는 확인하지 못했습니다.
