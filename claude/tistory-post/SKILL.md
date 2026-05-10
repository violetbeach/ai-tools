---
name: tistory-post
description: "Tistory 블로그에 마크다운 파일을 포스팅한다. Playwright로 브라우저를 자동화하여 마크다운 모드 입력 → HTML 변환 → markdown-body 래핑 → 발행까지 처리한다."
---

# Tistory 포스팅

주어진 마크다운 파일을 Tistory 블로그에 포스팅한다.

## 실행 방법

```bash
# 비공개 초안
node tistory-post.mjs <파일경로> --blog <블로그명>

# 공개 발행
node tistory-post.mjs <파일경로> --blog <블로그명> --public

# 제목 직접 지정 (기본값: 파일명)
node tistory-post.mjs <파일경로> --blog <블로그명> --title "제목" --public

# 환경변수로 블로그명 고정 (매번 입력 생략)
export TISTORY_BLOG=myblog
node tistory-post.mjs <파일경로> --public
```

## 동작 흐름

1. 파일명을 제목으로 사용 (--title로 오버라이드 가능)
2. Tistory 새 글 쓰기 페이지 열기
3. 세션 파일(`~/.tistory_session.json`) 확인 → 없으면 브라우저 로그인 대기
4. 제목 입력 (`#post-title-inp`)
5. 마크다운 모드로 전환 → raw 마크다운 입력
6. HTML 모드로 전환 → 변환된 HTML을 `<div class="markdown-body">...</div>`로 감싸기
7. 발행 버튼 클릭

## 사용 시 주의

- 최초 실행 시 브라우저에서 Kakao 로그인 필요
- 로그인 후 세션은 `~/.tistory_session.json`에 저장되어 재사용
- 발행 버튼 셀렉터가 동작하지 않으면 브라우저에서 직접 발행

## 스크립트 위치

`~/.claude/skills/tistory-post/tistory-post.mjs`

## 태스크

1. 파일 경로 확인
2. 아래 명령어 실행
3. 브라우저에서 결과 확인 후 Enter로 종료
