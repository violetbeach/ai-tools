# ai-tools

AI 도구 모음. Claude Code 스킬을 비롯한 AI 자동화 스크립트들.

## 구조

```
ai-tools/
├── claude/          # Claude Code 스킬
│   └── tistory-post/
└── README.md
```

## Claude 스킬 목록

| 스킬 | 설명 |
|---|---|
| [tistory-post](./claude/tistory-post/) | Tistory 블로그에 마크다운 자동 포스팅 |

## Claude Code 스킬로 등록

```bash
git clone https://github.com/<username>/ai-tools ~/.claude/ai-tools
cd ~/.claude/ai-tools/claude/tistory-post && npm install

# 심볼릭 링크로 스킬 등록
ln -s ~/.claude/ai-tools/claude/tistory-post ~/.claude/skills/tistory-post
```
