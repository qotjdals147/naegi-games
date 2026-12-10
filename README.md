# 계산/내기 미니게임 (naegi-games)

앱팩(AppPack) 스낵 시리즈 — 모임에서 오늘 계산할 사람을 정하는 6가지 미니게임.

- 배포: https://naegi-games.pages.dev (Cloudflare Pages, 앱팩 공용 계정)
- 저장소: `qotjdals147/naegi-games`
- 포탈: https://apppack.pages.dev

## 게임
| 게임 | 인원 | 방식 |
|---|---|---|
| 🪜 사다리타기 | 2~8명 | 사다리 생성 → 전체/개별 출발 애니메이션 → 계산 인원(1~N-1명) 공개 |
| 🎡 원형 룰렛 | 2~10명 | SVG 원형 판 회전·감속 → 바늘 위치 당첨자 발표 → 다시 돌리기 |
| 👆 손가락 뽑기 | 2~6명 | PointerEvents 멀티터치 → 3초 카운트다운 → 손가락 하나 💣 |
| 💣 폭탄 러시안룰렛 | 2~10명 | 인원×2 칸 중 1칸 폭탄 → 차례대로 열기 → 폭탄 누른 사람 당첨 |
| ⚽ 1:1 승부차기 | 2명 | 키커 선택 → 가림막 → 골키퍼 선택(방향 숨김) → 둘 다 함께 `결과 공개` → 3초 카운트다운 → 공·장갑 동시 출발 |
| 👁️ 눈치게임 | 3~10명 | 1~(인원×2) 중 몰래 선택 → **선택 즉시 가림 화면**(숫자 미표시) → 동시 공개 → 겹치면 재대결, 안 겹치면 최소 숫자 당첨 |

## 공통 규칙
- 모든 게임에서 **당첨 = 계산**. 결과 화면에 누가 계산하는지 크게 표시.
- 이름은 최대 8자, 비우면 `1번`·`2번`으로 자동 지정. 이름은 **저장하지 않음**(메모리에만).
- 새로고침·홈 복귀 시 진행 중인 판은 항상 초기화. 무동작 타이머 리셋 없음.
- `?kiosk=1`로 열면 `localStorage`를 전혀 쓰지 않음(일반 모드에서는 게임별 인원 수만 저장).
- 홈 카드에 게임별 적정 인원 배지, 긴 설명은 `? 게임 방법` 모달과 접힌 FAQ로.

## 구조
```
index.html        홈 + 6게임 화면 + SEO 메타 + JSON-LD + 애드센스 슬롯 2개
styles.css        스타일(라이트, 모바일 1화면 중심)
app.js            게임 엔진(뷰 전환·6게임 상태 머신)
privacy/ terms/   개인정보처리방침 / 이용약관
ads.txt robots.txt sitemap.xml
tools/smoke.py    Playwright 검증(6게임 흐름·JS 오류·오버플로)
tools/audit_ui.py  화면 겹침 감사(모바일 390×844·데스크톱 1280, 전 단계 글자/아이콘/버튼 겹침 0건)
tools/checks_fair.py 룰렛·폭탄·손가락 균등 랜덤 및 결과 미리보기 방지 점검
```

## 검증
```bash
python3 -m http.server 8787 --directory . &
python3 tools/smoke.py http://127.0.0.1:8787/
python3 tools/audit_ui.py --dir . --shots _shots/audit
python3 tools/checks_fair.py --dir .
```
