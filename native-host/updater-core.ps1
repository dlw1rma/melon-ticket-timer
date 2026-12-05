# ============================================================
# 티켓 매크로 업데이트 공통 로직
# ============================================================
# update-host.ps1(확장의 업데이트 버튼 · 자동 업데이트)이 씁니다.
#
#  1순위: git pull   (폴더가 git 저장소이고 git이 설치돼 있을 때 = 개발 폴더)
#  2순위: 확장이 server + token 을 보냈으면 → 회원 서버에서 배포 파일(zip)
#    - /api/release/download 를 로그인 토큰으로 받습니다.
#    - server 는 정식 서버 주소만 허용합니다. (시험 때만 TICKETMACRO_DEV=1 이면 http://127.0.0.1:<포트>)
#    - 받은 zip 의 SHA-256 이 서버가 알려 준 값과 다르면 아무 파일도 바꾸지 않습니다.
#    - 토큰은 기록(로그)·파일 어디에도 남기지 않습니다.
#  2순위: server + token 이 없으면 → 예전처럼 GitHub ZIP (저장소가 공개인 동안 · 로그아웃 상태)
#    - 저장소가 비공개로 바뀌면 404 → 아무 파일도 바꾸지 않고 실패를 알립니다.
#
# 업데이트가 끝나면 version.json 에 설치된 버전을 기록합니다.
#   서버      : {"version":"x.y.z","source":"server","updatedAt":<밀리초 epoch>}
#   git / zip : {"commit":"abc1234","method":"git"|"zip","updatedAt":"<ISO 시각>"}
# ============================================================

$script:UpdRepo      = 'dlw1rma/melon-ticket-timer'
$script:UpdBranch    = 'main'
$script:UpdGitHubApi = 'https://api.github.com'
$script:UpdServer    = 'https://ticket-macro.tpgks2020.workers.dev'
$script:UpdLogFile   = Join-Path $env:TEMP 'melon-ticket-updater.log'

# $true 면 화면에도 출력, $false 면 로그 파일에만 (네이티브 메시징)
# 네이티브 메시징 모드에서 Write-Host를 쓰면 stdout으로 새어 나가
# Chrome과의 통신 데이터가 깨집니다. 그래서 반드시 끌 수 있어야 합니다.
$script:UpdEcho = $false

function Write-UpdLog {
    param([string]$Message, [string]$Color = 'Gray')
    $line = '[' + (Get-Date).ToString('yyyy-MM-dd HH:mm:ss') + '] ' + $Message
    try { Add-Content -Path $script:UpdLogFile -Value $line -Encoding UTF8 } catch {}
    if ($script:UpdEcho) { Write-Host $Message -ForegroundColor $Color }
}

# git 경로용 (개발 폴더)
function Write-VersionFile {
    param([string]$Root, [string]$Commit, [string]$Method)
    $obj = [ordered]@{
        commit    = $Commit
        method    = $Method
        updatedAt = (Get-Date).ToString('o')
    }
    $json = $obj | ConvertTo-Json -Compress
    # BOM 없는 UTF-8 (확장 프로그램에서 fetch로 읽습니다)
    $enc = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText((Join-Path $Root 'version.json'), $json, $enc)
}

# 서버 경로용
function Write-ServerVersionFile {
    param([string]$Root, [string]$Version)
    $obj = [ordered]@{
        version   = $Version
        source    = 'server'
        updatedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    }
    $json = $obj | ConvertTo-Json -Compress
    $enc = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText((Join-Path $Root 'version.json'), $json, $enc)
}

# ------------------------------------------------------------
# 자동 업데이트 도우미(네이티브 메시징 호스트)가 등록돼 있는지 확인
# ------------------------------------------------------------
# 여기서는 레지스트리를 읽기만 합니다.
$script:UpdHostName = 'com.melon.ticket.updater'

<#
.SYNOPSIS
  매니페스트 파일이 이 폴더의 도우미(native-host\update-host.bat)를 가리키는지 확인합니다.
#>
function Test-UpdaterManifest {
    param(
        [string]$ManifestPath,
        [Parameter(Mandatory = $true)][string]$Root
    )
    try {
        if (-not $ManifestPath) { return $false }
        if (-not (Test-Path -LiteralPath $ManifestPath -PathType Leaf)) { return $false }
        $m = [System.IO.File]::ReadAllText($ManifestPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
        if (-not $m.path) { return $false }
        $want = Join-Path (Join-Path $Root 'native-host') 'update-host.bat'
        return (([string]$m.path).TrimEnd('\').ToLowerInvariant() -eq $want.TrimEnd('\').ToLowerInvariant())
    } catch {
        return $false
    }
}

<#
.SYNOPSIS
  이 폴더의 도우미가 브라우저(Chrome · Edge)에 등록돼 있는지 확인합니다. (레지스트리를 읽기만 합니다)
  등록돼 있다 = 레지스트리 값이 가리키는 매니페스트 파일이 있고, 그 파일이 이 폴더의 update-host.bat 을 가리킴.
  폴더를 옮겼거나 다른 복사본이 등록돼 있으면 "안 돼 있음"으로 봅니다.
#>
function Test-UpdaterHostRegistered {
    param(
        [Parameter(Mandatory = $true)][string]$Root,
        [string[]]$RegistryPaths = @(
            ('HKCU:\SOFTWARE\Google\Chrome\NativeMessagingHosts\' + $script:UpdHostName),
            ('HKCU:\SOFTWARE\Microsoft\Edge\NativeMessagingHosts\' + $script:UpdHostName)
        )
    )
    foreach ($rp in $RegistryPaths) {
        $manifestPath = $null
        try {
            if (Test-Path -LiteralPath $rp) { $manifestPath = (Get-Item -LiteralPath $rp).GetValue('') }
        } catch {
            $manifestPath = $null
        }
        if (-not (Test-UpdaterManifest -ManifestPath $manifestPath -Root $Root)) { return $false }
    }
    return $true
}

function Test-GitAvailable {
    try {
        $null = & git --version 2>$null
        return ($LASTEXITCODE -eq 0)
    } catch {
        return $false
    }
}

function Update-ViaGit {
    param([string]$Root)

    # ⚠️ PowerShell 5.1에서 $ErrorActionPreference='Stop' 상태로 git 을 2>&1 하면
    #    git이 정상 진행 메시지를 stderr로 쓰는 것만으로 예외가 터집니다.
    #    git을 부르는 동안만 Continue로 둡니다.
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    Push-Location $Root
    try {
        $out  = (& git pull --ff-only origin $script:UpdBranch 2>&1 | Out-String).Trim()
        $code = $LASTEXITCODE
        $sha  = ''
        if ($code -eq 0) {
            $sha = (& git rev-parse --short=7 HEAD 2>$null | Out-String).Trim()
        }
    } finally {
        Pop-Location
        $ErrorActionPreference = $prev
    }

    return [pscustomobject]@{ Ok = ($code -eq 0); Commit = $sha; Output = $out }
}

# ------------------------------------------------------------
# GitHub ZIP (예전 방식 — 로그인 정보 없이 올 때)
# ------------------------------------------------------------

# GitHub API 주소. 시험할 때(TICKETMACRO_DEV=1)만 TICKETMACRO_GITHUB_API=http://127.0.0.1:<포트> 로 바꿀 수 있음
function Get-UpdGitHubApi {
    $o = [string]$env:TICKETMACRO_GITHUB_API
    if ($env:TICKETMACRO_DEV -eq '1' -and $o -cmatch '^http://127\.0\.0\.1:\d{1,5}$') { return $o }
    return $script:UpdGitHubApi
}

function Update-ViaZip {
    param([string]$Root)

    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    # 진행률 표시줄이 켜져 있으면 PowerShell 5.1 다운로드가 수십 배 느려집니다.
    $ProgressPreference = 'SilentlyContinue'

    $headers = @{ 'User-Agent' = 'MelonTicketUpdater'; 'Accept' = 'application/vnd.github+json' }
    $zipUrl  = (Get-UpdGitHubApi) + "/repos/$($script:UpdRepo)/zipball/$($script:UpdBranch)"

    $work       = Join-Path $env:TEMP ('melon-ticket-update-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
    $zipFile    = Join-Path $work 'update.zip'
    $extractDir = Join-Path $work 'x'
    New-Item -ItemType Directory -Path $extractDir -Force | Out-Null

    try {
        Write-UpdLog 'GitHub에서 최신 코드를 받는 중...'
        try {
            Invoke-WebRequest -Uri $zipUrl -Headers $headers -OutFile $zipFile -UseBasicParsing
        } catch {
            # 받기 전에 실패 → 파일은 하나도 안 바뀜
            $status = 0
            try { $status = [int]$_.Exception.Response.StatusCode } catch { $status = 0 }
            if ($status -in @(401, 403, 404)) {
                throw ('GitHub 에서 받을 수 없어요 (' + $status + '). 확장에서 로그인하면 회원 서버에서 받아요. 파일은 바꾸지 않았어요.')
            }
            throw ('GitHub 에서 받지 못했어요: ' + $_.Exception.Message + ' (파일은 바꾸지 않았어요)')
        }

        Write-UpdLog '압축을 푸는 중...'
        Expand-Archive -Path $zipFile -DestinationPath $extractDir -Force

        $inner = Get-ChildItem -Path $extractDir -Directory | Select-Object -First 1
        if (-not $inner) { throw 'ZIP 안에 폴더가 없습니다' }
        if (-not (Test-Path -LiteralPath (Join-Path $inner.FullName 'manifest.json'))) { throw 'ZIP 에 manifest.json 이 없어요. 파일은 바꾸지 않았어요.' }

        # GitHub zipball 의 최상위 폴더명: <owner>-<repo>-<커밋 7자리>
        # 여기서 커밋을 읽으면 API를 한 번 더 부를 필요가 없습니다.
        $commit = ''
        if ($inner.Name -match '-([0-9a-f]{7,40})$') { $commit = $Matches[1].Substring(0, 7) }

        Write-UpdLog '파일을 교체하는 중...'
        $source = $inner.FullName
        $copied = 0
        $failed = @()
        Get-ChildItem -Path $source -Recurse -File | ForEach-Object {
            $rel     = $_.FullName.Substring($source.Length + 1)
            if (Test-UpdSkipPath $rel) { return }
            $dest    = Join-Path $Root $rel
            $destDir = Split-Path $dest -Parent
            try {
                if (-not (Test-Path $destDir)) {
                    New-Item -ItemType Directory -Path $destDir -Force | Out-Null
                }
                Copy-Item -Path $_.FullName -Destination $dest -Force
                $copied++
            } catch {
                # 한 파일이 잠겨 있어도 나머지는 계속 교체합니다
                $failed += $rel
                Write-UpdLog ("교체 실패: " + $rel + " - " + $_.Exception.Message) 'Yellow'
            }
        }

        return [pscustomobject]@{
            Ok     = ($failed.Count -eq 0)
            Commit = $commit
            Copied = $copied
            Failed = $failed
            Output = "ZIP: $copied 개 파일 교체" + $(if ($failed.Count) { ", $($failed.Count) 개 실패" } else { '' })
        }
    } finally {
        Remove-Item -Path $work -Recurse -Force -ErrorAction SilentlyContinue
    }
}

# ------------------------------------------------------------
# 회원 서버에서 받기
# ------------------------------------------------------------

<#
.SYNOPSIS
  업데이트를 받아도 되는 서버 주소인지 확인합니다.
  정식 서버만 허용. 시험할 때(환경 변수 TICKETMACRO_DEV=1)만 이 PC 의 http://127.0.0.1:<포트> 도 허용.
#>
function Test-UpdServer {
    param([string]$Server)
    if (-not $Server) { return $false }
    $s = $Server
    if ($s.EndsWith('/')) { $s = $s.Substring(0, $s.Length - 1) }
    if ($s -ceq $script:UpdServer) { return $true }
    if ($env:TICKETMACRO_DEV -eq '1' -and $s -cmatch '^http://127\.0\.0\.1:(\d{1,5})$') {
        $port = [int]$Matches[1]
        return ($port -ge 1 -and $port -le 65535)
    }
    return $false
}

# 로그인 토큰 모양 확인 (헤더에 이상한 글자가 들어가지 않게)
function Test-UpdToken {
    param([string]$Token)
    return ($Token -cmatch '^[A-Za-z0-9_-]{16,256}$')
}

# 업데이트 때 덮어쓰지 않는 것: 개발용 폴더 · 이 PC 에서 만드는 파일
function Test-UpdSkipPath {
    param([string]$Rel)
    if ($Rel -match '^(\.git|\.backup|\.claude)(\\|$)') { return $true }
    return ($Rel -in @('version.json', '.setup-install', 'native-host\com.melon.ticket.updater.json'))
}

# /api/release/download 를 파일로 받습니다. 돌려줌: @{ Version; Sha256 }
function Get-UpdRelease {
    param([string]$Server, [string]$Token, [string]$OutFile)
    $base = $Server.TrimEnd('/')
    $resp = $null
    try {
        $req = [System.Net.HttpWebRequest]::Create($base + '/api/release/download')
        $req.Method            = 'GET'
        $req.UserAgent         = 'TicketMacroUpdater'
        $req.Timeout           = 30000
        $req.ReadWriteTimeout  = 120000
        $req.AllowAutoRedirect = $false
        $req.Headers['Authorization'] = 'Bearer ' + $Token
        $resp = $req.GetResponse()
    } catch {
        $ex = $_.Exception
        while ($ex -and -not ($ex -is [System.Net.WebException])) { $ex = $ex.InnerException }
        if ($ex -and $ex.Response) {
            $resp = $ex.Response
        } else {
            $inner = $_.Exception
            while ($inner.InnerException) { $inner = $inner.InnerException }
            throw ('서버에 연결하지 못했어요: ' + $inner.Message)
        }
    }
    try {
        $status = [int]$resp.StatusCode
        if ($status -eq 401) { throw '로그인이 풀렸어요. 확장에서 다시 로그인해 주세요.' }
        if ($status -eq 404) { throw '서버에 배포 파일이 없어요.' }
        if ($status -ne 200) { throw ('서버 오류 (' + $status + ')') }
        $version = ([string]$resp.Headers['X-Release-Version']).Trim()
        $sha     = ([string]$resp.Headers['X-Release-Sha256']).Trim().ToLowerInvariant()
        if ($version -notmatch '^\d{1,9}(\.\d{1,9}){0,3}$') { throw '서버가 보낸 버전 정보가 이상해요.' }
        if ($sha -notmatch '^[0-9a-f]{64}$') { throw '서버가 확인값(SHA-256)을 보내지 않았어요.' }
        $fs = [System.IO.File]::Create($OutFile)
        try { $resp.GetResponseStream().CopyTo($fs) } finally { $fs.Close() }
        return @{ Version = $version; Sha256 = $sha }
    } finally {
        $resp.Close()
    }
}

# zip 풀기 (모든 항목이 대상 폴더 안에 풀리는지 확인)
function Expand-UpdZip {
    param([string]$ZipPath, [string]$Dest)
    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $destFull = [System.IO.Path]::GetFullPath($Dest).TrimEnd('\') + '\'
    [void][System.IO.Directory]::CreateDirectory($destFull)
    $archive = [System.IO.Compression.ZipFile]::OpenRead($ZipPath)
    try {
        foreach ($entry in $archive.Entries) {
            $name = $entry.FullName.Replace('/', '\')
            if (-not $name -or $name.EndsWith('\')) { continue }
            $target = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($destFull, $name))
            if (-not $target.StartsWith($destFull, [System.StringComparison]::OrdinalIgnoreCase)) {
                throw ('zip 안에 이상한 경로가 있어요: ' + $entry.FullName)
            }
            [void][System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($target))
            [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $target, $true)
        }
    } finally {
        $archive.Dispose()
    }
}

function Update-ViaServer {
    param([string]$Root, [string]$Server, [string]$Token)

    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $ProgressPreference = 'SilentlyContinue'

    $work       = Join-Path $env:TEMP ('melon-ticket-update-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
    $zipFile    = Join-Path $work 'release.zip'
    $extractDir = Join-Path $work 'x'
    New-Item -ItemType Directory -Path $work -Force | Out-Null

    try {
        Write-UpdLog ('서버에서 최신 버전을 받는 중... (' + $Server + ')')
        $rel = Get-UpdRelease -Server $Server -Token $Token -OutFile $zipFile

        $got = (Get-FileHash -LiteralPath $zipFile -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($got -ne $rel.Sha256) {
            throw '받은 파일의 확인값(SHA-256)이 서버 값과 달라요. 아무 파일도 바꾸지 않았어요.'
        }

        Write-UpdLog ('확인값 OK, 압축을 푸는 중... (v' + $rel.Version + ')')
        Expand-UpdZip -ZipPath $zipFile -Dest $extractDir
        if (-not (Test-Path -LiteralPath (Join-Path $extractDir 'manifest.json'))) {
            throw '받은 파일에 manifest.json 이 없어요. 아무 파일도 바꾸지 않았어요.'
        }

        Write-UpdLog '파일을 교체하는 중...'
        $source = [System.IO.Path]::GetFullPath($extractDir).TrimEnd('\')
        $copied = 0
        $failed = @()
        Get-ChildItem -LiteralPath $source -Recurse -File | ForEach-Object {
            $relPath = $_.FullName.Substring($source.Length).TrimStart('\')
            if (Test-UpdSkipPath $relPath) { return }
            $dest    = Join-Path $Root $relPath
            $destDir = Split-Path $dest -Parent
            try {
                if (-not (Test-Path -LiteralPath $destDir)) {
                    New-Item -ItemType Directory -Path $destDir -Force | Out-Null
                }
                Copy-Item -LiteralPath $_.FullName -Destination $dest -Force
                $copied++
            } catch {
                # 한 파일이 잠겨 있어도 나머지는 계속 교체합니다
                $failed += $relPath
                Write-UpdLog ('교체 실패: ' + $relPath + ' - ' + $_.Exception.Message) 'Yellow'
            }
        }

        return [pscustomobject]@{
            Ok      = ($failed.Count -eq 0)
            Version = $rel.Version
            Copied  = $copied
            Failed  = $failed
            Output  = "서버: $copied 개 파일 교체" + $(if ($failed.Count) { ", $($failed.Count) 개 실패" } else { '' })
        }
    } finally {
        Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
    }
}

<#
.SYNOPSIS
  프로젝트 폴더를 최신으로 업데이트하고 결과를 돌려줍니다.
  -Server / -Token 은 확장이 보낸 값 (로그인한 회원 서버 · 세션 토큰).
.OUTPUTS
  [pscustomobject] Ok, Method('git'|'zip'|'server'|''), Version, Commit, Output, Error
#>
function Invoke-MelonUpdate {
    param(
        [Parameter(Mandatory = $true)][string]$Root,
        [string]$Server,
        [string]$Token
    )

    Write-UpdLog ("업데이트 시작: " + $Root)

    $hasServer = [bool]($Server -or $Token)
    if ($hasServer) {
        if (-not (Test-UpdServer $Server)) {
            $msg = '허용되지 않은 서버 주소라 업데이트하지 않았어요'
            $shown = [string]$Server
            if ($shown.Length -gt 80) { $shown = $shown.Substring(0, 80) + '...' }
            Write-UpdLog ($msg + ': ' + $shown) 'Red'
            return [pscustomobject]@{ Ok = $false; Method = ''; Version = ''; Commit = ''; Output = ''; Error = $msg }
        }
        if (-not (Test-UpdToken $Token)) {
            $msg = '로그인 정보가 이상해요. 확장에서 다시 로그인해 주세요'
            Write-UpdLog $msg 'Red'
            return [pscustomobject]@{ Ok = $false; Method = ''; Version = ''; Commit = ''; Output = ''; Error = $msg }
        }
        $Server = $Server.TrimEnd('/')
    }

    # 1순위: git pull (개발 폴더)
    if ((Test-GitAvailable) -and (Test-Path (Join-Path $Root '.git'))) {
        Write-UpdLog 'git pull 시도...'
        $g = Update-ViaGit -Root $Root
        if ($g.Ok) {
            if ($g.Commit) { Write-VersionFile -Root $Root -Commit $g.Commit -Method 'git' }
            Write-UpdLog ("git pull 완료 (" + $g.Commit + ")") 'Green'
            return [pscustomobject]@{ Ok = $true; Method = 'git'; Version = ''; Commit = $g.Commit; Output = $g.Output; Error = '' }
        }
        if ($hasServer) { Write-UpdLog ("git pull 실패 → 서버에서 받기: " + $g.Output) 'Yellow' }
        else { Write-UpdLog ("git pull 실패 → ZIP으로 전환: " + $g.Output) 'Yellow' }
    }

    # 2순위 (로그인 정보 없음): 예전처럼 GitHub ZIP
    if (-not $hasServer) {
        try {
            $z = Update-ViaZip -Root $Root
            if ($z.Commit) { Write-VersionFile -Root $Root -Commit $z.Commit -Method 'zip' }
            if ($z.Ok) {
                Write-UpdLog ("ZIP 업데이트 완료 (" + $z.Commit + ", " + $z.Copied + "개 파일)") 'Green'
                return [pscustomobject]@{ Ok = $true; Method = 'zip'; Version = ''; Commit = $z.Commit; Output = $z.Output; Error = '' }
            }
            $msg = '일부 파일을 교체하지 못했습니다: ' + ($z.Failed -join ', ')
            Write-UpdLog $msg 'Yellow'
            return [pscustomobject]@{ Ok = $false; Method = 'zip'; Version = ''; Commit = $z.Commit; Output = $z.Output; Error = $msg }
        } catch {
            $msg = $_.Exception.Message
            Write-UpdLog ("ZIP 업데이트 실패: " + $msg) 'Red'
            return [pscustomobject]@{ Ok = $false; Method = 'zip'; Version = ''; Commit = ''; Output = ''; Error = $msg }
        }
    }

    # 2순위 (로그인 정보 있음): 회원 서버에서 받기
    try {
        $z = Update-ViaServer -Root $Root -Server $Server -Token $Token
        if ($z.Ok) {
            Write-ServerVersionFile -Root $Root -Version $z.Version
            Write-UpdLog ("서버 업데이트 완료 (v" + $z.Version + ", " + $z.Copied + "개 파일)") 'Green'
            return [pscustomobject]@{ Ok = $true; Method = 'server'; Version = $z.Version; Commit = ''; Output = $z.Output; Error = '' }
        }
        $msg = '일부 파일을 교체하지 못했어요. 크롬을 끄고 다시 해 보세요: ' + ($z.Failed -join ', ')
        Write-UpdLog $msg 'Yellow'
        return [pscustomobject]@{ Ok = $false; Method = 'server'; Version = $z.Version; Commit = ''; Output = $z.Output; Error = $msg }
    } catch {
        $msg = $_.Exception.Message
        Write-UpdLog ("서버 업데이트 실패: " + $msg) 'Red'
        return [pscustomobject]@{ Ok = $false; Method = 'server'; Version = ''; Commit = ''; Output = ''; Error = $msg }
    }
}
