# 성경 퀴즈, 나의 BQ는?

- 공개 주소: https://www.biblehub.co.kr
- 관리자 통계: https://www.biblehub.co.kr/#admin

## 폴더 구성
- `site/` — 퀴즈 화면(index.html)과 이미지. 누구나 내려받을 수 있는 공개 파일입니다.
- `src/worker.js` — Cloudflare 서버. 문제은행을 안에 두고 시험마다 필요한 문제만 내줍니다(/api/meta, /api/set, /api/next, /api/items).
- `data/questions.json` — 문제은행(비공개, 서버에 함께 묶여 배포).
- `apps-script/Code.gs` — 결과 저장용 구글 Apps Script(구글 시트 "BQ 결과"에 붙어 있는 코드의 사본).
- `wrangler.jsonc` — Cloudflare 배포 설정.

## 반영 방식
이 저장소의 `main` 브랜치에 변경이 올라가면 Cloudflare(Workers, rodemhi-bq)가 자동으로 배포합니다. 빌드: `python3 tools/apply_verses.py`, 배포: `npx wrangler deploy`.

## 문제 은행
- `data/questions.json` — 모든 문제. 한 줄에 한 문항: `[난이도, 영역, 문제, [정답, 오답, 오답, 오답], 출처, 성경]`
- `review/` — 묶음별 검수표(CSV, 엑셀로 열림). 공개되지 않습니다.
- 목표: 성경 분량 비례 배분으로 약 5,000문항 (레벨별 약 1,000문항)
