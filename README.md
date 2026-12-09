# 우사기 일일계획표

지금 해야 할 일과 남은 시간을 늘 화면 위에 띄워 두는 Windows 계획표 프로그램의 코드 파일이에요.

이 저장소는 프로그램이 새 버전을 확인하고 받아 가는 곳이에요.
프로그램은 켤 때 `version.json`을 읽고, 버전이 더 높으면 아래 파일만 받아서 바꿔요.

- `index.html`, `main.js`, `preload.js`, `package.json`

## 새 버전 올리는 법

1. 위 파일들을 새 것으로 바꿔요.
2. `package.json`과 `version.json`의 `version`을 똑같이 올려요. 예: `0.3.0` → `0.3.1`
3. `version.json`의 `notes`에 바뀐 점을 적어요.
