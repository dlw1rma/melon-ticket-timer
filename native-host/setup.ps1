# ============================================================
# 티켓 매크로 - 설치 · 다시 설치 (설치.bat 이 서버에서 받아 실행합니다)
# ============================================================
#  1) 아이디·비밀번호로 로그인 (관리자가 등록한 사람만)
#  2) 최신 배포 파일(zip)을 받아 SHA-256 을 확인하고 %LOCALAPPDATA%\TicketMacro 에 풉니다 (있으면 덮어씀)
#     받고 나면 바로 로그아웃합니다. 토큰·비밀번호는 화면·파일 어디에도 남기지 않습니다.
#  3) 자동 업데이트 도우미를 크롬에 등록합니다 (native-host\install-host.ps1)
#  4) 크롬에 아직 없으면: 폴더 경로를 복사해 두고 확장 페이지를 엽니다 → 3번만 누르면 끝
#
#  관리자 권한이 필요 없습니다 (내 계정 폴더와 HKCU 만 씁니다).
#  시험용 옵션: -Server <주소>  -Credential <PSCredential>  -InstallDir <폴더>  -SourceDir <로컬 소스 폴더>
#              -NoRegister  -NoBrowser  -NoPause
# ============================================================

param(
    [string]$InstallDir = (Join-Path $env:LOCALAPPDATA 'TicketMacro'),
    # 시험용: 다른 서버 (https:// 주소, 또는 이 PC 의 http://127.0.0.1:<포트> · http://localhost:<포트>)
    [string]$Server = 'https://ticket-macro.tpgks2020.workers.dev',
    # 시험용: 묻지 않고 이 계정으로 로그인 (한 번만 시도)
    [System.Management.Automation.PSCredential]$Credential,
    # 시험용: 서버 대신 이 폴더에서 복사 (로그인 안 함)
    [string]$SourceDir,
    # 시험용: 레지스트리를 건드리지 않음 (install-host.ps1 -DryRun)
    [switch]$NoRegister,
    # 시험용: 크롬 확장 페이지를 열지 않고 클립보드도 건드리지 않음
    [switch]$NoBrowser,
    # 시험용: 끝에 Enter 를 기다리지 않음
    [switch]$NoPause
)

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
$ProgressPreference    = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
[Net.ServicePointManager]::Expect100Continue = $false

$ExtName = '티켓 매크로'

function Finish([int]$code) {
    Write-Host ''
    if (-not $NoPause) { Read-Host '  Enter 키를 누르면 닫힙니다' | Out-Null }
    exit $code
}

function Say([string]$text, [string]$color = 'Gray') {
    Write-Host ('  ' + $text) -ForegroundColor $color
}

# 크기 제한 없이 JSON 읽기 (PowerShell 5.1 의 ConvertFrom-Json 은 2MB 제한이 있음)
function Read-LargeJson([string]$file) {
    $text = [System.IO.File]::ReadAllText($file, [System.Text.Encoding]::UTF8)
    try {
        Add-Type -AssemblyName System.Web.Extensions -ErrorAction Stop
        $ser = New-Object System.Web.Script.Serialization.JavaScriptSerializer
        $ser.MaxJsonLength = [int]::MaxValue
        $ser.RecursionLimit = 512
        return $ser.DeserializeObject($text)
    } catch {
        return ($text | ConvertFrom-Json)
    }
}

function Get-Field($obj, [string]$name) {
    if ($null -eq $obj) { return $null }
    if ($obj -is [System.Collections.IDictionary]) {
        if (([System.Collections.IDictionary]$obj).Contains($name)) { return $obj[$name] }
        return $null
    }
    return $obj.$name
}

# ------------------------------------------------------------
# 서버 통신
# ------------------------------------------------------------
$Server = $Server.Trim().TrimEnd('/')
if ($Server -notmatch '^https://[A-Za-z0-9.-]+(:\d{1,5})?$' -and
    $Server -notmatch '^http://(127\.0\.0\.1|localhost)(:\d{1,5})?$') {
    Say ('[!] 서버 주소가 이상해요: ' + $Server) 'Red'
    Finish 1
}

$script:NetDetail = ''

# 서버에 요청을 보냅니다. 401·429 같은 오류 상태도 예외 없이 돌려줍니다.
# 서버에 아예 닿지 못하면(인터넷 끊김 등) 예외를 던집니다.
# -OutFile 을 주면 상태가 200 일 때 본문을 그 파일에 바로 씁니다.
# 돌려줌: @{ Status = <숫자>; Json = <객체 또는 $null>; Headers = <응답 헤더> }
function Invoke-Api {
    param(
        [string]$Method,
        [string]$Path,
        [hashtable]$Body,
        [string]$Token,
        [string]$OutFile
    )
    $resp = $null
    try {
        $req = [System.Net.HttpWebRequest]::Create($Server + $Path)
        $req.Method            = $Method
        $req.UserAgent         = 'TicketMacroSetup'
        $req.Accept            = 'application/json'
        $req.Timeout           = 30000
        $req.ReadWriteTimeout  = 120000
        $req.AllowAutoRedirect = $false
        if ($Token) { $req.Headers['Authorization'] = 'Bearer ' + $Token }
        if ($null -ne $Body) {
            $bytes = [System.Text.Encoding]::UTF8.GetBytes(($Body | ConvertTo-Json -Compress))
            $req.ContentType   = 'application/json; charset=utf-8'
            $req.ContentLength = $bytes.Length
            $rs = $req.GetRequestStream()
            try { $rs.Write($bytes, 0, $bytes.Length) } finally { $rs.Close() }
            $bytes = $null
        } elseif ($Method -ne 'GET') {
            $req.ContentLength = 0
        }
        $resp = $req.GetResponse()
    } catch {
        # 401 · 429 같은 응답은 WebException 안에 들어 있음 → 꺼내서 그대로 처리
        $ex = $_.Exception
        while ($ex -and -not ($ex -is [System.Net.WebException])) { $ex = $ex.InnerException }
        if ($ex -and $ex.Response) {
            $resp = $ex.Response
        } else {
            $inner = $_.Exception
            while ($inner.InnerException) { $inner = $inner.InnerException }
            $script:NetDetail = $inner.Message
            throw '서버에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.'
        }
    }
    try {
        $status = [int]$resp.StatusCode
        $stream = $resp.GetResponseStream()
        if ($OutFile -and $status -eq 200) {
            $fs = [System.IO.File]::Create($OutFile)
            try { $stream.CopyTo($fs) } finally { $fs.Close() }
            return @{ Status = $status; Json = $null; Headers = $resp.Headers }
        }
        $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::UTF8)
        $text = $reader.ReadToEnd()
        $json = $null
        if ($text) { try { $json = $text | ConvertFrom-Json } catch { $json = $null } }
        return @{ Status = $status; Json = $json; Headers = $resp.Headers }
    } catch {
        $script:NetDetail = $_.Exception.Message
        throw '서버에서 받는 도중 연결이 끊겼어요. 다시 해 주세요.'
    } finally {
        $resp.Close()
    }
}

# SecureString → 일반 문자열 (BSTR 은 바로 0으로 지움)
function ConvertFrom-SecureText([System.Security.SecureString]$secure) {
    if ($null -eq $secure) { return '' }
    $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try {
        return [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
    } finally {
        [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
}

# 로그인 (최대 3번). 성공하면 토큰, 실패하면 $null (안내는 여기서 출력)
function Connect-Server {
    $tries = 3
    if ($Credential) { $tries = 1 }
    for ($i = 1; $i -le $tries; $i++) {
        if ($Credential) {
            $user   = [string]$Credential.UserName
            $secure = $Credential.Password
        } else {
            $user   = [string](Read-Host '  아이디')
            $secure = Read-Host '  비밀번호' -AsSecureString
        }
        $user = $user.Trim()
        if (-not $user -or $null -eq $secure -or $secure.Length -eq 0) {
            Say '아이디와 비밀번호를 모두 입력해 주세요.' 'Yellow'
            continue
        }

        $body = @{ username = $user; password = (ConvertFrom-SecureText $secure); client = 'install'; device = 'Windows 설치' }
        try {
            $r = Invoke-Api -Method 'POST' -Path '/api/login' -Body $body
        } catch {
            Say ('[!] ' + $_.Exception.Message) 'Red'
            if ($script:NetDetail) { Say ('    (' + $script:NetDetail + ')') 'DarkGray' }
            return $null
        } finally {
            $body.password = $null
            $body = $null
        }

        if ($r.Status -eq 200) {
            $token = [string](Get-Field $r.Json 'token')
            if ($token -notmatch '^[A-Za-z0-9_-]{16,256}$') {
                Say '[!] 서버 응답이 이상해요. 잠시 뒤 다시 해 주세요.' 'Red'
                return $null
            }
            Say ('로그인했어요: ' + $user) 'Green'
            if (Get-Field (Get-Field $r.Json 'user') 'mustChangePassword') {
                Say '임시 비밀번호예요. 설치 뒤 확장에서 로그인하면 새 비밀번호로 바꾸게 돼요.' 'DarkGray'
            }
            return $token
        }
        if ($r.Status -eq 429) {
            $sec = 0
            try { $sec = [int](Get-Field $r.Json 'retryAfterSec') } catch { $sec = 0 }
            $min = [int][Math]::Ceiling($sec / 60.0)
            if ($min -lt 1) { $min = 15 }
            Say ('[!] 비밀번호를 여러 번 틀려서 잠겼어요. ' + $min + '분 뒤에 다시 해 주세요.') 'Red'
            return $null
        }
        if ($r.Status -eq 401) {
            if ($i -lt $tries) {
                Say ('아이디나 비밀번호가 틀렸어요. 다시 입력해 주세요. (남은 기회 ' + ($tries - $i) + '번)') 'Yellow'
                continue
            }
            Say '[!] 아이디나 비밀번호가 틀렸어요.' 'Red'
            return $null
        }
        Say ('[!] 서버 오류예요 (' + $r.Status + '). 잠시 뒤 다시 해 주세요.') 'Red'
        return $null
    }
    Say '[!] 로그인하지 못했어요.' 'Red'
    return $null
}

function Invoke-Logout([string]$token) {
    if (-not $token) { return }
    try { [void](Invoke-Api -Method 'POST' -Path '/api/logout' -Token $token) } catch { }
}

# zip 풀기 (모든 항목이 대상 폴더 안에 풀리는지 확인)
function Expand-ZipSafe([string]$zipPath, [string]$dest) {
    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $destFull = [System.IO.Path]::GetFullPath($dest).TrimEnd('\') + '\'
    [void][System.IO.Directory]::CreateDirectory($destFull)
    $archive = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
    try {
        foreach ($entry in $archive.Entries) {
            $name = $entry.FullName.Replace('/', '\')
            if (-not $name -or $name.EndsWith('\')) { continue }
            $target = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($destFull, $name))
            if (-not $target.StartsWith($destFull, [System.StringComparison]::OrdinalIgnoreCase)) {
                throw ('받은 파일 안에 이상한 경로가 있어요: ' + $entry.FullName)
            }
            [void][System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($target))
            [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $target, $true)
        }
    } finally {
        $archive.Dispose()
    }
}

# 설치 폴더로 복사하지 않는 것: 개발용 폴더 · 이 PC 에서 만드는 파일
function Test-SkipPath([string]$rel) {
    if ($rel -match '^(\.git|\.backup|\.claude)(\\|$)') { return $true }
    return ($rel -in @('version.json', '.setup-install', 'native-host\com.melon.ticket.updater.json'))
}

Write-Host ''
Write-Host '  ======================================'
Write-Host '    티켓 매크로 설치'
Write-Host '  ======================================'
Write-Host ''

# ------------------------------------------------------------
# 1) 로그인 → 2) 최신 버전 받기 → 설치 폴더에 풀기
# ------------------------------------------------------------
$work    = Join-Path $env:TEMP ('ticketmacro-setup-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
$token   = $null
$version = ''
$sourceKind = 'server'
try {
    New-Item -ItemType Directory -Path $work -Force | Out-Null

    if ($SourceDir) {
        $source = (Resolve-Path -LiteralPath $SourceDir).Path.TrimEnd('\')
        $sourceKind = 'local'
        Say ('[1/4] 로컬 폴더에서 복사 (시험용): ' + $source)
        Say '[2/4] (서버 받기 건너뜀)'
    } else {
        Say '[1/4] 로그인'
        $token = Connect-Server
        if (-not $token) { Finish 1 }

        Say '[2/4] 최신 버전을 받는 중...'
        $zipFile = Join-Path $work 'release.zip'
        try {
            $r = Invoke-Api -Method 'GET' -Path '/api/release/download' -Token $token -OutFile $zipFile
        } finally {
            # 토큰은 받기에만 씀 → 바로 로그아웃
            Invoke-Logout $token
            $token = $null
        }
        if ($r.Status -eq 404) { throw '서버에 아직 배포 파일이 없어요. 관리자에게 알려 주세요.' }
        if ($r.Status -eq 401) { throw '로그인이 풀렸어요. 설치.bat 을 다시 실행해 주세요.' }
        if ($r.Status -ne 200) { throw ('서버 오류예요 (' + $r.Status + '). 잠시 뒤 다시 해 주세요.') }

        $want    = ([string]$r.Headers['X-Release-Sha256']).Trim().ToLowerInvariant()
        $version = ([string]$r.Headers['X-Release-Version']).Trim()
        if ($want -notmatch '^[0-9a-f]{64}$') { throw '서버가 확인값(SHA-256)을 보내지 않았어요.' }
        if ($version -notmatch '^\d{1,9}(\.\d{1,9}){0,3}$') { throw '서버가 보낸 버전 정보가 이상해요.' }
        $got = (Get-FileHash -LiteralPath $zipFile -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($got -ne $want) { throw '받은 파일이 손상됐어요 (확인값이 달라요). 다시 실행해 주세요.' }

        $source = Join-Path $work 'x'
        Expand-ZipSafe $zipFile $source
        $source = $source.TrimEnd('\')
    }

    if (-not (Test-Path -LiteralPath (Join-Path $source 'manifest.json'))) { throw '받은 파일에 manifest.json 이 없어요.' }

    New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
    $failed = @()
    Get-ChildItem -LiteralPath $source -Recurse -File | ForEach-Object {
        $rel = $_.FullName.Substring($source.Length).TrimStart('\')
        if (Test-SkipPath $rel) { return }
        $dest    = Join-Path $InstallDir $rel
        $destDir = Split-Path $dest -Parent
        try {
            if (-not (Test-Path -LiteralPath $destDir)) { New-Item -ItemType Directory -Path $destDir -Force | Out-Null }
            Copy-Item -LiteralPath $_.FullName -Destination $dest -Force
        } catch {
            $failed += $rel
        }
    }
    if ($failed.Count) {
        throw ('파일 ' + $failed.Count + '개를 바꾸지 못했어요. 크롬을 끄고 다시 해 보세요: ' + ($failed -join ', '))
    }

    $manifest = [System.IO.File]::ReadAllText((Join-Path $InstallDir 'manifest.json'), [System.Text.Encoding]::UTF8) | ConvertFrom-Json
    if (-not $version) { $version = [string]$manifest.version }

    # 설치 기록 (BOM 없는 UTF-8, 업데이트 도우미와 같은 형식, 시각은 밀리초 epoch)
    $utf8 = New-Object System.Text.UTF8Encoding($false)
    $ver = [ordered]@{
        version     = $version
        source      = $sourceKind
        installedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    } | ConvertTo-Json -Compress
    [System.IO.File]::WriteAllText((Join-Path $InstallDir 'version.json'), $ver, $utf8)
    # 이 폴더는 설치.bat 으로 깐 것 → 자동 업데이트 허용 (update-host.ps1 이 확인)
    [System.IO.File]::WriteAllText((Join-Path $InstallDir '.setup-install'), 'installed by setup.ps1', $utf8)

    Say ('      v' + $manifest.version + '  →  ' + $InstallDir) 'Green'
} catch {
    Say ('[!] 설치하지 못했어요: ' + $_.Exception.Message) 'Red'
    if ($script:NetDetail) { Say ('    (' + $script:NetDetail + ')') 'DarkGray' }
    Finish 1
} finally {
    if ($token) { Invoke-Logout $token; $token = $null }
    Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}

# ------------------------------------------------------------
# 3) 자동 업데이트 도우미 등록 (자세한 출력은 숨기고 결과만)
# ------------------------------------------------------------
Say '[3/4] 자동 업데이트 도우미 등록...'
$ih = Join-Path $InstallDir 'native-host\install-host.ps1'
$ihArgs = @{ Quiet = $true }
if ($NoRegister) { $ihArgs = @{ DryRun = $true } }
$global:LASTEXITCODE = 0
try {
    & $ih @ihArgs 6>$null | Out-Null
    $code = $LASTEXITCODE
} catch {
    $code = 1
}
switch ($code) {
    0 { Say '      OK' 'Green' }
    2 {
        Say '      등록은 했지만 시험 실행이 안 됐어요. 자동 업데이트가 안 되면 이 창을 캡처해 알려 주세요.' 'Yellow'
        Say ('      기록: ' + (Join-Path $env:TEMP 'melon-ticket-updater.log')) 'Yellow'
    }
    default { Say '[!] 도우미를 등록하지 못했어요. 확장은 쓸 수 있지만 자동 업데이트가 안 돼요.' 'Red' }
}

# ------------------------------------------------------------
# 4) 크롬에 이미 있는지 확인 → 없으면 확장 페이지 열기
# ------------------------------------------------------------
Say '[4/4] 크롬 확인...'
$normInstall = $InstallDir.TrimEnd('\').ToLowerInvariant()
$loadedHere  = $false
$oldInstalls = New-Object System.Collections.Generic.List[string]

$ud = Join-Path $env:LOCALAPPDATA 'Google\Chrome\User Data'
if (Test-Path -LiteralPath $ud) {
    $profiles = Get-ChildItem -LiteralPath $ud -Directory -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -eq 'Default' -or $_.Name -match '^Profile \d+$' }
    foreach ($prof in $profiles) {
        foreach ($fname in @('Secure Preferences', 'Preferences')) {
            $f = Join-Path $prof.FullName $fname
            if (-not (Test-Path -LiteralPath $f)) { continue }
            try {
                $settings = Get-Field (Get-Field (Read-LargeJson $f) 'extensions') 'settings'
                if ($null -eq $settings) { continue }
                $keys = if ($settings -is [System.Collections.IDictionary]) { @($settings.Keys) } else { @($settings.PSObject.Properties.Name) }
                foreach ($id in $keys) {
                    $p = Get-Field (Get-Field $settings $id) 'path'
                    # 압축해제로 올린 확장만 절대 경로를 가짐
                    if (-not $p -or -not [System.IO.Path]::IsPathRooted([string]$p)) { continue }
                    $p = ([string]$p).TrimEnd('\')
                    if ($p.ToLowerInvariant() -eq $normInstall) { $loadedHere = $true; continue }
                    $mf = Join-Path $p 'manifest.json'
                    if (-not (Test-Path -LiteralPath $mf)) { continue }
                    try {
                        $name = ([System.IO.File]::ReadAllText($mf, [System.Text.Encoding]::UTF8) | ConvertFrom-Json).name
                    } catch {
                        continue
                    }
                    if (([string]$name) -like ($ExtName + '*') -and -not $oldInstalls.Contains($p)) { $oldInstalls.Add($p) }
                }
            } catch {
                # 크롬이 파일을 쓰는 중이면 건너뜀
            }
        }
    }
}

Write-Host ''
if ($oldInstalls.Count) {
    Say '예전에 설치한 티켓 매크로가 크롬에 있어요. 확장 페이지에서 [삭제]해 주세요:' 'Yellow'
    foreach ($p in $oldInstalls) { Say ('  - ' + $p) 'Yellow' }
    Say '(설정은 새 버전에서 한 번 다시 입력해야 해요)' 'Yellow'
    Write-Host ''
}

if ($loadedHere) {
    Write-Host '  ======================================' -ForegroundColor Green
    Say '  최신으로 바꿨어요!' 'Green'
    Write-Host '  ======================================' -ForegroundColor Green
    Say '확장 창 아래 [다시 불러오기]를 누르거나 크롬을 껐다 켜면 적용돼요.'
    Finish 0
}

$opened = $false
if (-not $NoBrowser) {
    try { Set-Clipboard -Value $InstallDir } catch { }
    $chrome = $null
    foreach ($rk in @('HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe',
                      'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe')) {
        try {
            $v = (Get-Item -LiteralPath $rk -ErrorAction Stop).GetValue('')
            if ($v -and (Test-Path -LiteralPath $v)) { $chrome = $v; break }
        } catch { }
    }
    if ($chrome) {
        try { Start-Process -FilePath $chrome -ArgumentList 'chrome://extensions/'; $opened = $true } catch { }
    }
}

Write-Host '  ======================================' -ForegroundColor Green
Say '  거의 끝났어요! 크롬에서 3번만 누르면 돼요' 'Green'
Write-Host '  ======================================' -ForegroundColor Green
Write-Host ''
if (-not $opened) {
    Say '크롬 주소창에 chrome://extensions 를 입력해 들어가세요.'
    Write-Host ''
}
Say '1. 오른쪽 위 [개발자 모드] 켜기'
Say '2. 왼쪽 위 [압축해제된 확장 프로그램을 로드] 누르기'
Say '3. 뜬 창 아래 [폴더] 칸에 Ctrl+V → [폴더 선택]'
Write-Host ''
Say ('폴더 경로는 복사해 뒀어요: ' + $InstallDir) 'DarkGray'
Say '그다음부터는 새 버전이 나오면 알아서 업데이트돼요.' 'DarkGray'
Finish 0
