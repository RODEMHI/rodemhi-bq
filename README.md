# 말씀 퀴즈, 나의 BQ는?

- 공개 주소: https://bq.rodemhi.co.kr
- 관리자 통계: https://bq.rodemhi.co.kr/#admin

## 폴더 구성
- `site/index.html` — 퀴즈 화면과 문제 은행. 이 폴더만 Netlify에 공개됩니다.
- `apps-script/Code.gs` — 결과 저장용 구글 Apps Script(구글 시트 "BQ 결과"에 붙어 있는 코드의 사본).
- `netlify.toml` — Netlify 배포 설정.

## 반영 방식
이 저장소의 `main` 브랜치에 변경이 올라가면 Netlify(로뎀하이 계정, rodemhi-bq 프로젝트)가 자동으로 배포합니다.

## 문제 은행
- `site/questions.json` — 모든 문제. 한 줄에 한 문항: `[난이도, 영역, 문제, [정답, 오답, 오답, 오답], 출처, 성경]`
- `review/` — 묶음별 검수표(CSV, 엑셀로 열림). 공개되지 않습니다.
- 목표: 성경 분량 비례 배분으로 약 5,000문항 (레벨별 약 1,000문항)
