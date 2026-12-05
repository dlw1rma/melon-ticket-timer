# ============================================================
# 티켓 매크로 - 네이티브 메시징 업데이트 호스트
# ============================================================
# 확장 프로그램의 업데이트(버튼 · 자동)가 이 스크립트를 실행합니다.
# (설치.bat → setup.ps1 이 Chrome 에 등록합니다)
#
# 통신 규칙 (Chrome Native Messaging):
#   stdin  : 4바이트 길이 + UTF-8 JSON  →  {"action":"update","auto":true|false,"server":"https://...","token":"..."}
#                                           {"action":"check"}
#   stdout : 4바이트 길이 + UTF-8 JSON  ←  결과
#
# server · token 은 확장이 로그인한 회원 서버 주소와 세션 토큰입니다.
# 토큰은 서버에서 파일을 받는 데만 쓰고 기록·파일에 남기지 않습니다.
# server · token 이 없으면 예전처럼 GitHub ZIP 으로 받습니다 (저장소가 공개인 동안 · 로그아웃 상태).
#
# ⚠️ stdout 에는 응답 외에 아무것도 쓰면 안 됩니다 (Write-Host 포함).
#    한 글자라도 섞이면 Chrome이 응답을 해석하지 못합니다.
#    진행 상황은 %TEMP%\melon-ticket-updater.log 에 남깁니다.
# ============================================================

$ErrorActionPreference = 'Stop'
$ProgressPreference    = 'SilentlyContinue'

. (Join-Path $PSScriptRoot 'updater-core.ps1')
$script:UpdEcho = $false

function Send-Response($obj) {
    $json   = $obj | ConvertTo-Json -Compress -Depth 4
    $bytes  = [System.Text.Encoding]::UTF8.GetBytes($json)
    $stdout = [System.Console]::OpenStandardOutput()
    $writer = New-Object System.IO.BinaryWriter($stdout)
    $writer.Write([int32]$bytes.Length)
    $writer.Write($bytes)
    $writer.Flush()
}

function Read-Request {
    $stdin  = [System.Console]::OpenStandardInput()
    $reader = New-Object System.IO.BinaryReader($stdin)

    $head = $reader.ReadBytes(4)
    # 보내는 쪽이 UTF-8 BOM(EF BB BF)을 먼저 붙이는 경우가 있습니다.
    # (.NET Process.StandardInput 은 콘솔 인코딩이 UTF-8이면 BOM부터 씁니다)
    # Chrome은 붙이지 않지만, 붙어 와도 길이를 잘못 읽지 않도록 건너뜁니다.
    if ($head.Length -eq 4 -and $head[0] -eq 0xEF -and $head[1] -eq 0xBB -and $head[2] -eq 0xBF) {
        $head = [byte[]](@($head[3]) + $reader.ReadBytes(3))
    }
    if ($head.Length -lt 4) { throw '요청을 읽지 못했습니다 (입력이 비어 있음)' }

    $length = [BitConverter]::ToInt32($head, 0)
    if ($length -le 0 -or $length -gt 1MB) { throw ('요청 길이가 이상합니다: ' + $length) }

    $bytes = $reader.ReadBytes($length)
    try {
        return ([System.Text.Encoding]::UTF8.GetString($bytes) | ConvertFrom-Json)
    } catch {
        # 오류 메시지에 요청 내용(토큰)이 섞여 기록되지 않도록 내용 없이 알립니다
        throw '요청을 해석하지 못했습니다 (JSON 형식 아님)'
    }
}

try {
    $msg = Read-Request
    $projectRoot = Split-Path -Parent $PSScriptRoot

    # 설치.bat(setup.ps1)으로 설치한 폴더에만 있는 표시 파일.
    # 자동 업데이트는 이 폴더에서만 함 — 개발용 폴더의 수정 중인 파일을 ZIP으로 몰래 덮어쓰지 않게.
    $managed = Test-Path (Join-Path $projectRoot '.setup-install')

    switch ($msg.action) {
        'update' {
            if ($msg.auto -and -not $managed) {
                Send-Response @{
                    success = $false
                    skipped = 'unmanaged'
                    error   = '설치.bat 으로 설치한 폴더가 아니라 자동 업데이트는 건너뛰어요'
                }
                break
            }
            $server = ''
            $token  = ''
            if ($msg.server -is [string]) { $server = $msg.server }
            if ($msg.token -is [string])  { $token  = $msg.token }
            # server · token 이 없으면 예전처럼 GitHub ZIP (Invoke-MelonUpdate 가 고름)
            $upd = @{ Root = $projectRoot }
            if ($server -or $token) { $upd.Server = $server; $upd.Token = $token }
            # 업데이트 중 생기는 경고/정보 출력이 stdout으로 새지 않도록 모두 버립니다.
            # (결과 객체는 성공 스트림으로 받아 $r 에 담깁니다)
            $r = Invoke-MelonUpdate @upd 3>$null 4>$null 5>$null 6>$null
            $upd = $null
            $token = $null
            Send-Response @{
                success = [bool]$r.Ok
                method  = $r.Method
                version = $r.Version
                commit  = $r.Commit
                output  = $r.Output
                error   = $r.Error
            }
        }
        'check' {
            # 설치 확인용: 호스트가 정상 등록·실행되는지 / 어디를 업데이트할지 알려줍니다
            $commit = $null
            $ver    = $null
            $vf = Join-Path $projectRoot 'version.json'
            if (Test-Path $vf) {
                try {
                    $vj = Get-Content $vf -Raw -Encoding UTF8 | ConvertFrom-Json
                    $commit = $vj.commit
                    $ver    = $vj.version
                } catch {}
            }
            Send-Response @{
                success     = $true
                hostVersion = '3.0'
                projectRoot = $projectRoot
                managed     = [bool]$managed
                git         = [bool]((Test-GitAvailable) -and (Test-Path (Join-Path $projectRoot '.git')))
                commit      = $commit
                version     = $ver
            }
        }
        default {
            Send-Response @{ success = $false; error = ('알 수 없는 요청: ' + $msg.action) }
        }
    }
} catch {
    try { Write-UpdLog ('호스트 오류: ' + $_.Exception.Message) } catch {}
    Send-Response @{ success = $false; error = $_.Exception.Message }
}
