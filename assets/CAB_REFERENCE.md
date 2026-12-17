# 운전실 형상·기능 기준

코레일 341032 운전실을 참고한 사진 비례 재구성이다. 밀리미터 단위 실측 모델이나 제조사 인증 모델이 아니다.

기존 검정/청회색 데스크, 밝은 내장, 왼쪽 선택기·7열 2행 표시창, 중앙 ADU·복식 압력계, 안쪽으로 기울어진 오른쪽 TCMS, 오른쪽 원핸들과 방향제어기·키, DCS/RDOS 앞줄 배치를 유지했다. 확인된 기본 명칭과 표시등은 기존 조사 기록을 따른다. 확인되지 않은 선택기 명판을 새로 지어 붙이지 않았다.

cab-supply-7에서는 보조 조작부 29개의 직접 입력을 연결하고 와이퍼 스위치를 일반 제작사양의 중앙 배치 조건에 맞춰 옮겼다. 보조판과 방송기의 개별 키 배정 및 화면 메뉴는 재구성이다. 정확도 상태는 assets/cab-layout.json의 fidelity/source/placementEvidence로 구분한다.

원본 하늘·노을과 운전 시뮬레이션(기존 후진 수정 포함), 승하차·노선·기존 키보드/G 패널 기능을 유지했다. 실차 운전실 전체 위치/기능 검증은 완료하지 못했다. 자세한 출처 및 남은 항목은 [CAB_RESEARCH.md](CAB_RESEARCH.md), 실제 조작법은 [CAB_CONTROLS.md](CAB_CONTROLS.md)를 따른다.

Blender 재생성: blender --background --python tools/blender/train.py -- --nopreview

모델: tools/blender/cab341000.py · 기능 레지스트리: assets/cab-layout.json · 표시: src/cabDisplays.js · 연결: src/train.js 및 src/main.js
