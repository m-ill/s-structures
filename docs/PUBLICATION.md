# 공개 패키지와 검증자료

소스 공개는 기존 `LICENSE.txt`의 독점적 라이선스를 변경하지 않는다. 이 저장소를 오픈소스 라이선스 프로젝트로 표시하지 않는다.

## Phase 21 개발판 다운로드와 검증

[개발판 배포 실행](https://github.com/m-ill/s-structures/actions/workflows/pages.yml)에서 사용할 커밋의 성공한 실행을 연다. 다운로드에는 GitHub 로그인이 필요할 수 있다. 두 묶음의 보관 기간은 30일이다.

| 파일 묶음 | 구성 | 다운로드 상한 |
| --- | --- | ---: |
| `phase21-development-preview` | 로컬 실행본, Windows·Ubuntu 검증 자료, `SHA256SUMS.txt`, `publication.json` | 8 MiB |
| `phase21-preview-source` | 소스 ZIP 한 개. 소스 검토가 필요한 경우에만 받는다. | 24 MiB |

표의 상한은 GitHub Actions에서 실제로 받는 묶음별 ZIP 크기에 적용한다. 실행본·검증 자료·소스의 내부 ZIP 세 개와 개별 체크섬은 유지한다. 두 바깥 ZIP에는 각각 DEFLATE 레벨 6을 적용한다. 다운로드 뒤 바깥 압축을 풀면 내부 ZIP들의 크기 합은 표의 상한보다 클 수 있다.

배포 전에 같은 파일 목록을 압축해 두 묶음의 크기를 각각 계산한다. 재압축으로 커지는 경우도 계산에 포함한다. 업로드 뒤에는 파일을 다시 받지 않고 [GitHub Actions의 아티팩트 정보](https://docs.github.com/en/rest/actions/artifacts#get-an-artifact)에서 업로드 ID, 이름, 실행 ID, 커밋, 만료 여부, SHA-256과 실제 바이트 수를 확인한다. 두 검사 모두 상한에서 8 KiB를 남겨야 한다. 확인에 실패하면 Pages 배포가 중단된다.

앱을 실행하려면 첫 번째 묶음의 `s-structures-runtime.zip`만 새 폴더에 풀고 그 폴더에서 `node server/main.mjs 5173`으로 실행한다. Git이나 npm 패키지 설치, 과거 보고서 다운로드가 필요 없다. 브라우저에서 [로컬 서버](http://127.0.0.1:5173/index.html)를 연다.

내려받은 파일까지 직접 검증하려면 배포 커밋과 같은 깨끗한 Git 체크아웃이 필요하다. [README의 로컬 서버 절차](../README.md)로 부분 복제했다면 다음 명령으로 검사 도구와 시험 명세만 추가한다. 과거 근거 파일은 내려받지 않고 Git 트리에 있는 식별자와 대조한다.

```sh
git sparse-checkout add tools/p21 verification/specs/phase21
```

아래 `PREVIEW_DIRECTORY`는 묶음의 바깥 압축만 푼 폴더다. 첫 번째 명령은 실행본과 검증 파일을 대조한다. 별도 소스 ZIP까지 같은 폴더에 두면 두 번째 명령으로 세 ZIP 전체를 검사할 수 있다. GitHub 배포는 두 검사를 모두 실행한다.

```sh
python tools/p21/verify-publication.py --preview-only PREVIEW_DIRECTORY
python tools/p21/verify-publication.py PREVIEW_DIRECTORY
```

개발판 `publication.json`은 같은 폴더에서 같은 이유로 제외한 파일을 묶는다. 각 행에는 폴더 접두어, `exclusionReasons`의 0부터 시작하는 번호와 파일명 목록이 들어간다. 접두어와 파일명을 이어 붙이면 원래 경로가 된다.

- 그룹 목록의 UTF-8 JSON이 64 KiB 이하면 `exclusionGroups`에 기록한다. 더 크면 그 목록만 zlib으로 압축하고 Base64로 인코딩해 `exclusionGroupsZlibBase64`에 기록한다. 같은 배포물에 목록 형식을 섞지 않는다.
- 검증기는 인코딩 길이 1 MiB, 압축 해제 크기 4 MiB를 상한으로 적용한다. 경로와 사유를 복원하고 경로순으로 정렬해 `exclusionSha256`과 대조한다. 이전 배포의 `excluded` 목록과 비압축 목록도 읽는다. 새 형식은 해당 커밋의 `tools/p21/verify-publication.py`로 확인한다.

[Phase 21 검증 기록](releases/PHASE21_VALIDATION.md)에는 측정한 코드와 배포물의 관계가 있다. [개발판 정책](releases/DEVELOPMENT_PREVIEW.md)에서 검증 범위와 한계를 확인한다.

### 다운로드 범위

- Git LFS에 보관한 대표 건물 계산서 원본 10개는 `.lfsconfig`와 `.gitattributes`에서 기본 내려받기와 내보내기 대상에서 제외한다. 원본은 저장소에 보존한다. 개발자가 직접 설정한 로컬 Git 옵션이 저장소 설정에 우선할 수 있다.
- GitHub 검증과 배포에서는 Git LFS를 끄고 부분 복제를 사용한다. 기존 `output/`, 대형 계산서 폴더, 과거 `verification/evidence/phase25/`는 받지 않는다. Phase 25의 코드와 시험 및 공개 OpenSees 검토 자료는 계속 포함한다. Phase 21 소스 ZIP에서 제외한 경로는 `publication.json`에 기록한다.
- 선택 소스 ZIP에는 오프라인 검산에 쓰는 공개 표 `reports/rc34/index.html`과 `reports/rc35/index.html`만 `reports/`에서 포함한다. 두 표 모두 Git 원본과 대조한다. 실행본과 검증 자료 ZIP에는 이 표를 넣지 않는다.
- 배포 검증은 같은 커밋에서 성공한 Windows·Ubuntu Phase 21 로그 ZIP 두 개만 받는다. 둘 중 하나라도 압축 크기가 1 MiB를 넘으면 다운로드를 시작하지 않는다. 각 ZIP의 압축 해제 한도는 8 MiB다. 서버에 게시된 SHA-256, 파일 목록, 실행 결과와 개별 로그를 대조한다.

## 기존 버전 기준선

기존 로컬 HEAD `a44eb98601e4fbcd2913bbb34a809d126452f793` 이후 작업을 `a18fcee`에 보존한 뒤 WebMCP를 구현했다. 개발 브랜치는 `work/webmcp-publication-20260905`다. 원래 작업 폴더와 전체 Git 이력은 Vault의 별도 비공개 백업에 보존했다. 공개 패키지는 Git 이력을 포함하지 않는다.

## 재현

Node.js 24, Python 3의 표준 라이브러리를 사용한다. 루트 npm 의존성 설치는 필요 없다.

```sh
node tools/run-public-validation.mjs ../validation-new-run
python tools/package-publication.py ../publication-new-run ../validation-new-run --phase21-preview
```

검증은 별도 checkout에서 실행한다. 첫 명령은 공개 시험 58개를 실행한다. 이 중 43개는 탄성해석, AI 질의, UI 및 단비 계산서를 다룬다. `node tools/run-public-validation.mjs --list`로 실제 시험 목록을 확인할 수 있다. 전체 역사적 회귀는 추가로 `npm test`를 실행해 별도 로그와 종료코드를 보관한다. 공인 벤치마크 합격 여부는 별도로 판정한다. 과거 고정 경로 증거를 생성하는 명령은 원본 저장소에서 실행하지 않는다.

위 명령의 `--phase21-preview` 옵션은 과거 Phase 25 검증 보관 자료를 제외한다. 부분 복제본에서 이 자료가 빠져 있고 옵션을 생략하면 추가 다운로드 없이 중단한다. 이 절차는 기본 58개 시험의 로컬 패키지를 재현한다. 현재 개발판의 전체 근거는 위의 GitHub 배포 실행에서 확인한다.

두 번째 명령은 추적 파일 변경이 없는 커밋만 허용하고 기존 출력 폴더를 덮어쓰지 않는다. 세 ZIP은 각각 소스, Node 실행용 웹앱, 해당 커밋의 검증 증거다. 각 ZIP 내부 `PACKAGE-MANIFEST.json`과 외부 `SHA256SUMS.txt`로 바이트를 확인한다. 원본 STRIX 문서, 사용자 데이터, 비밀키, 기존 `output/`, 위 두 표 외의 `reports/` 파일과 전체 Git 이력을 제외한다. `publication.json`에 제외 경로를 기록한다.

## GitHub 배치

- 저장소: 소스 ZIP의 파일을 검토 후 커밋. `src/`, `server/`, `tests/`, `verification/`, `tools/`, `docs/` 유지.
- GitHub Actions: 공개 자체 검증을 Windows/Ubuntu에서 실행하고 결과를 artifact로 저장. 호스팅된 CI 실행 여부는 로컬 결과와 구분.
- Release: 같은 커밋/tag의 runtime ZIP, evidence ZIP, SHA256SUMS 및 publication manifest 첨부. 검증 출처 commit과 게시 tag가 다르면 두 식별자를 명시한다.
- 원자료: 재배포 권한이 확인되지 않은 제3자 문서·상용 프로그램 결과는 올리지 않고 출처 URL·해시·입력 부족 상태를 남긴다.

STRIX 공식 동등성/제3자 적격 판정은 주장하지 않는다. P18의 내부 엔진 시험과 원자료가 부족한 케이스는 분리한다. 과거 SB1 고정 코드 증거는 현재 커밋의 증거로 재사용하지 않는다. 소스 패키지에는 역사적 검증 문서가 포함될 수 있으며, 현재 합격 여부는 새 evidence ZIP의 `validation.json`으로 판정한다.
