# ============================================================
# 티켓 매크로 - 자동 업데이트 도우미 등록 (설치.bat → setup.ps1 이 실행합니다)
# ============================================================
# 확장 프로그램이 새 버전을 받아 PC의 파일을 교체하려면,
# Chrome에 "네이티브 메시징 호스트"를 한 번 등록해야 합니다.
# 이 스크립트가 그 등록을 합니다.
#
# 종료 코드: 0 = 등록·시험 실행 모두 OK / 2 = 등록은 됐지만 시험 실행 실패 / 1 = 등록 실패
#
# 설치.bat 은 크롬에 올리기 "전에" 이 스크립트를 실행합니다. 압축해제 확장의 ID 는 폴더 경로로
# 정해지므로(①) 올리기 전에도 정확히 등록됩니다. (2026-12-05 실제 설치 2개로 계산 일치 확인)
#
# 확장 ID 찾는 법 (예전 방식이 실패하던 이유 포함):
#   예전에는 User Data\<프로필>\Extensions 폴더를 뒤졌는데, 그곳에는
#   웹스토어에서 설치한 확장만 있습니다. "압축해제된 확장 프로그램을 로드"로
#   올린 확장은 원본 폴더에서 바로 실행되므로 절대 찾을 수 없었습니다.
#
#   지금은 두 가지로 찾습니다.
#   ① 경로로 계산: 압축해제 확장의 ID는 폴더 경로의 SHA-256으로 정해집니다.
#   ② Chrome/Edge 설정 파일(Secure Preferences, Preferences)에서
#      이 폴더를 가리키는 확장을 찾습니다.
# ============================================================

param(
    # 점검용: 레지스트리를 건드리지 않고 무엇을 할지만 보여줍니다
    [switch]$DryRun,
    # update.bat 이 대신 실행할 때: 멈춰서 묻지 않고 끝냅니다 (Enter 대기 없음 · 확장 ID를 직접 묻지 않음)
    [switch]$Quiet
)

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'

$HostName = 'com.melon.ticket.updater'
$hostDir  = $PSScriptRoot
$root     = Split-Path -Parent $hostDir
$hostBat  = Join-Path $hostDir 'update-host.bat'
$manifestPath = Join-Path $hostDir ($HostName + '.json')
if ($DryRun) { $manifestPath = Join-Path $env:TEMP ($HostName + '.dryrun.json') }

function Pause-AndExit([int]$code) {
    Write-Host ''
    if (-not $DryRun -and -not $Quiet) { Read-Host '  Enter 키를 누르면 닫힙니다' | Out-Null }
    exit $code
}

if ($DryRun) { Write-Host '  ※ 점검 모드: 레지스트리는 바꾸지 않습니다' -ForegroundColor Yellow }

Write-Host ''
Write-Host '========================================'
Write-Host '  자동 업데이트 설치 (처음 한 번만)'
Write-Host '========================================'
Write-Host ''
Write-Host ('  폴더: ' + $root)
Write-Host ''

if (-not (Test-Path $hostBat)) {
    Write-Host '[!] native-host\update-host.bat 이 없습니다.' -ForegroundColor Red
    Pause-AndExit 1
}

# ------------------------------------------------------------
# 1) 확장 ID 찾기
# ------------------------------------------------------------
Write-Host '[1/4] 확장 ID 찾는 중...'

# 압축해제 확장 ID = 경로(드라이브 문자 대문자, UTF-16LE)의 SHA-256 앞 16바이트를
# 16진수로 바꾼 뒤 0~f 를 a~p 로 치환한 것
function Get-UnpackedExtensionId([string]$path) {
    $p = $path.TrimEnd('\')
    if ($p -match '^[a-zA-Z]:') { $p = $p.Substring(0, 1).ToUpper() + $p.Substring(1) }
    $bytes = [System.Text.Encoding]::Unicode.GetBytes($p)
    $sha   = [System.Security.Cryptography.SHA256]::Create()
    $hash  = $sha.ComputeHash($bytes)
    $sb = New-Object System.Text.StringBuilder
    for ($i = 0; $i -lt 16; $i++) {
        $b = $hash[$i]
        [void]$sb.Append([char](97 + ($b -shr 4)))
        [void]$sb.Append([char](97 + ($b -band 15)))
    }
    return $sb.ToString()
}

# 크기 제한 없이 JSON 읽기 (PowerShell 5.1의 ConvertFrom-Json은 2MB 제한이 있음)
function Read-LargeJson([string]$file) {
    $text = [System.IO.File]::ReadAllText($file, [System.Text.Encoding]::UTF8)
    try {
        Add-Type -AssemblyName System.Web.Extensions -ErrorAction Stop
        $ser = New-Object System.Web.Script.Serialization.JavaScriptSerializer
        $ser.MaxJsonLength = [int]::MaxValue
        $ser.RecursionLimit = 512
        return $ser.DeserializeObject($text)
    } catch {
        return ($text | ConvertFrom-Json)   # PowerShell 7 등
    }
}

function Get-Field($obj, [string]$name) {
    if ($null -eq $obj) { return $null }
    if ($obj -is [System.Collections.IDictionary]) {
        # Dictionary<string,object> 의 Contains 는 명시적 인터페이스 구현이라
        # PowerShell 5.1 에서 $obj.Contains() 로는 호출되지 않습니다. 인터페이스로 캐스팅합니다.
        if (([System.Collections.IDictionary]$obj).Contains($name)) { return $obj[$name] }
        return $null
    }
    return $obj.$name
}

$ids = New-Object System.Collections.Generic.List[string]

# ① 경로로 계산
$calc = Get-UnpackedExtensionId $root
$ids.Add($calc)
Write-Host ('  계산한 ID : ' + $calc)

# ② Chrome / Edge 설정 파일에서 이 폴더를 가리키는 확장 찾기
$userDataDirs = @(
    (Join-Path $env:LOCALAPPDATA 'Google\Chrome\User Data'),
    (Join-Path $env:LOCALAPPDATA 'Microsoft\Edge\User Data')
)
$normRoot = $root.TrimEnd('\').ToLowerInvariant()

foreach ($ud in $userDataDirs) {
    if (-not (Test-Path $ud)) { continue }
    $profiles = Get-ChildItem $ud -Directory -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -eq 'Default' -or $_.Name -match '^Profile \d+$' }
    foreach ($prof in $profiles) {
        foreach ($fname in @('Secure Preferences', 'Preferences')) {
            $f = Join-Path $prof.FullName $fname
            if (-not (Test-Path $f)) { continue }
            try {
                $json = Read-LargeJson $f
                $settings = Get-Field (Get-Field $json 'extensions') 'settings'
                if ($null -eq $settings) { continue }
                $keys = if ($settings -is [System.Collections.IDictionary]) { $settings.Keys } else { $settings.PSObject.Properties.Name }
                foreach ($id in $keys) {
                    $s = Get-Field $settings $id
                    $p = Get-Field $s 'path'
                    if (-not $p) { continue }
                    if ($p.TrimEnd('\').ToLowerInvariant() -eq $normRoot) {
                        if (-not $ids.Contains($id)) { $ids.Add($id) }
                        Write-Host ('  설정에서 찾음: ' + $id + '  (' + $prof.Name + ')')
                    }
                }
            } catch {
                # 브라우저가 파일을 쓰는 중이거나 형식이 다르면 건너뜁니다 (①로 충분)
            }
        }
    }
}

if ($ids.Count -eq 0) {
    Write-Host ''
    Write-Host '  확장 ID를 자동으로 찾지 못했습니다.'
    if ($Quiet) { Pause-AndExit 1 }
    Write-Host '  chrome://extensions 에서 이 확장의 ID를 복사해 붙여넣으세요.'
    $manual = (Read-Host '  확장 ID').Trim()
    if ($manual -notmatch '^[a-p]{32}$') {
        Write-Host '[!] 올바른 ID가 아닙니다 (a~p 소문자 32자).' -ForegroundColor Red
        Pause-AndExit 1
    }
    $ids.Add($manual)
}
Write-Host ''

# ------------------------------------------------------------
# 2) 호스트 매니페스트 작성
# ------------------------------------------------------------
Write-Host '[2/4] 호스트 매니페스트 작성...'

$origins = @($ids | ForEach-Object { 'chrome-extension://' + $_ + '/' })
$manifest = [ordered]@{
    name            = $HostName
    description     = 'Ticket Macro Auto Updater'
    path            = $hostBat
    type            = 'stdio'
    allowed_origins = $origins
}
$manifestJson = $manifest | ConvertTo-Json -Depth 4

# ⚠️ BOM 없이 저장합니다. PowerShell 5.1의 Out-File -Encoding UTF8 은 BOM을 붙이는데,
#    BOM이 있으면 브라우저가 매니페스트를 해석하지 못할 수 있습니다.
$enc = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($manifestPath, $manifestJson, $enc)
Write-Host ('  ' + $manifestPath)
Write-Host ''

# ------------------------------------------------------------
# 3) 레지스트리 등록 (Chrome + Edge, 현재 사용자 전용 → 관리자 권한 불필요)
# ------------------------------------------------------------
Write-Host '[3/4] 브라우저에 등록...'

$regPaths = @(
    "HKCU:\SOFTWARE\Google\Chrome\NativeMessagingHosts\$HostName",
    "HKCU:\SOFTWARE\Microsoft\Edge\NativeMessagingHosts\$HostName"
)
foreach ($rp in $regPaths) {
    if ($DryRun) {
        Write-Host ('  (점검 모드라 건너뜀) ' + $rp + '  →  ' + $manifestPath)
        continue
    }
    try {
        if (-not (Test-Path $rp)) { New-Item -Path $rp -Force | Out-Null }
        Set-ItemProperty -Path $rp -Name '(Default)' -Value $manifestPath -Force
        Write-Host ('  등록: ' + $rp)
    } catch {
        Write-Host ('[!] 등록 실패: ' + $rp + ' - ' + $_.Exception.Message) -ForegroundColor Red
        Pause-AndExit 1
    }
}
Write-Host ''

# ------------------------------------------------------------
# 4) 자가 진단: 브라우저가 하는 것과 똑같이 호스트를 실행해 응답을 받아봅니다
# ------------------------------------------------------------
Write-Host '[4/4] 호스트 동작 확인...'

$prevInputEncoding = $null
$selfTestOk = $false
try {
    # .NET은 Process.StandardInput 을 만들 때 콘솔 입력 인코딩의 BOM을 먼저 써버립니다.
    # 콘솔이 UTF-8이면 EF BB BF 가 요청 앞에 붙어 호스트가 길이를 잘못 읽으므로,
    # 잠시 BOM 없는 UTF-8로 바꿔서 실행합니다. (브라우저는 BOM을 보내지 않습니다)
    try {
        $prevInputEncoding = [Console]::InputEncoding
        [Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
    } catch {}

    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName  = $env:ComSpec
    $psi.Arguments = '/c "' + $hostBat + '"'
    $psi.UseShellExecute        = $false
    $psi.RedirectStandardInput  = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError  = $true
    $psi.CreateNoWindow         = $true
    $proc = [System.Diagnostics.Process]::Start($psi)

    $req = [System.Text.Encoding]::UTF8.GetBytes('{"action":"check"}')
    $in  = $proc.StandardInput.BaseStream
    $in.Write([BitConverter]::GetBytes([int32]$req.Length), 0, 4)
    $in.Write($req, 0, $req.Length)
    $in.Flush()
    $proc.StandardInput.Close()

    $out = New-Object System.IO.MemoryStream
    $proc.StandardOutput.BaseStream.CopyTo($out)
    [void]$proc.WaitForExit(20000)

    $bytes = $out.ToArray()
    if ($bytes.Length -lt 4) { throw ('응답이 없습니다. ' + $proc.StandardError.ReadToEnd()) }
    $len  = [BitConverter]::ToInt32($bytes, 0)
    $resp = [System.Text.Encoding]::UTF8.GetString($bytes, 4, $len) | ConvertFrom-Json
    if (-not $resp.success) { throw $resp.error }

    Write-Host ('  OK — 호스트가 정상 응답했습니다 (업데이트 대상: ' + $resp.projectRoot + ')') -ForegroundColor Green
    $selfTestOk = $true
} catch {
    Write-Host ('[!] 호스트 실행 확인 실패: ' + $_.Exception.Message) -ForegroundColor Yellow
    Write-Host '    등록은 됐지만 실행에 문제가 있을 수 있습니다. %TEMP%\melon-ticket-updater.log 를 확인하세요.'
} finally {
    if ($null -ne $prevInputEncoding) { try { [Console]::InputEncoding = $prevInputEncoding } catch {} }
}

Write-Host ''
Write-Host '========================================' -ForegroundColor Green
Write-Host '  설치 완료!' -ForegroundColor Green
Write-Host '========================================' -ForegroundColor Green
Write-Host ''
Write-Host '  이제 새 버전이 나오면 알아서 업데이트됩니다.'
Write-Host ''
Write-Host '  ※ 폴더를 다른 곳으로 옮기면 설치.bat 을 다시 실행하세요.'
Pause-AndExit $(if ($selfTestOk) { 0 } else { 2 })
