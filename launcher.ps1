# Windows PowerShell 5.1 reads Chinese text correctly with a UTF-8 BOM.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Get-NodeVersion {
    param([string] $Executable)
    if (-not (Test-Path -LiteralPath $Executable -PathType Leaf)) { return $null }
    try {
        $versionText = (& $Executable --version 2>$null | Out-String).Trim()
        if ($LASTEXITCODE -eq 0 -and $versionText -match '^v(\d+)\.(\d+)\.(\d+)$') {
            return [version] $versionText.Substring(1)
        }
    } catch { }
    return $null
}

function Assert-RuntimePath {
    param([string] $Path)
    $fullPath = [IO.Path]::GetFullPath($Path)
    $prefix = $script:RuntimeRoot.TrimEnd('\') + '\'
    if ($fullPath -ne $script:RuntimeRoot -and -not $fullPath.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) {
        throw "路径超出便携 Node 目录：$fullPath"
    }
    # Check every existing component, including the application directory, before writing or deleting.
    $current = $fullPath
    while ($current -and $current.Length -ge $script:LocalRoot.Length) {
        if (Test-Path -LiteralPath $current) {
            $item = Get-Item -LiteralPath $current -Force
            if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
                throw "便携 Node 路径包含链接或重解析点，已停止：$current"
            }
        }
        if ($current -eq $script:LocalRoot) { break }
        $current = [IO.Path]::GetDirectoryName($current)
    }
    return $fullPath
}

function Find-Node {
    foreach ($command in @(Get-Command node.exe -CommandType Application -All -ErrorAction SilentlyContinue)) {
        $version = Get-NodeVersion $command.Source
        if ($null -ne $version -and $version.Major -ge 18) { return $command.Source }
    }

    # Installed Codex runtimes are versioned MSIX packages; avoid depending on a fixed version.
    $candidates = @()
    if (Get-Command Get-AppxPackage -ErrorAction SilentlyContinue) {
        $packages = @(Get-AppxPackage '*Codex*' -ErrorAction SilentlyContinue | Sort-Object Version -Descending)
        foreach ($package in $packages) {
            if ($package.InstallLocation) {
                $candidates += Join-Path $package.InstallLocation 'dependencies\node\bin\node.exe'
                $candidates += Join-Path $package.InstallLocation 'resources\node.exe'
            }
        }
    }
    if ($env:CODEX_HOME) {
        $candidates += Join-Path $env:CODEX_HOME 'dependencies\node\bin\node.exe'
    }
    foreach ($candidate in $candidates) {
        $version = Get-NodeVersion $candidate
        if ($null -ne $version -and $version.Major -ge 18) { return $candidate }
    }

    if ([string]::IsNullOrWhiteSpace($env:LOCALAPPDATA) -or -not [IO.Path]::IsPathRooted($env:LOCALAPPDATA)) {
        throw '未找到 Node.js，且 LOCALAPPDATA 不是有效的绝对路径。请安装 Node.js 18 或更新版本。'
    }
    $script:LocalRoot = [IO.Path]::GetFullPath($env:LOCALAPPDATA).TrimEnd('\')
    if ($script:LocalRoot -eq [IO.Path]::GetPathRoot($script:LocalRoot).TrimEnd('\')) {
        throw 'LOCALAPPDATA 不能是磁盘根目录。'
    }
    $script:RuntimeRoot = [IO.Path]::GetFullPath((Join-Path $script:LocalRoot 'AntigravityZhCn\runtime'))
    $null = Assert-RuntimePath $script:RuntimeRoot
    if (Test-Path -LiteralPath $script:RuntimeRoot -PathType Container) {
        $portableDirectories = @(Get-ChildItem -LiteralPath $script:RuntimeRoot -Directory -Filter 'node-v22.*-win-x64' | Sort-Object LastWriteTime -Descending)
        foreach ($directory in $portableDirectories) {
            $candidate = Assert-RuntimePath (Join-Path $directory.FullName 'node.exe')
            $version = Get-NodeVersion $candidate
            if ($null -ne $version -and $version.Major -eq 22) { return $candidate }
        }
    }
    if (-not [Environment]::Is64BitOperatingSystem) {
        throw '自动下载使用 Windows x64 便携 Node；此系统请自行安装兼容的 Node.js 18 或更新版本。'
    }

    Write-Host '未找到可用的 Node.js；将从 nodejs.org 下载 Node 22 x64 便携版并验证 SHA256。'
    $null = New-Item -ItemType Directory -Path $script:RuntimeRoot -Force
    $downloadDirectory = Assert-RuntimePath (Join-Path $script:RuntimeRoot ('.download-' + [guid]::NewGuid().ToString('N')))
    $null = New-Item -ItemType Directory -Path $downloadDirectory
    $oldSecurityProtocol = [Net.ServicePointManager]::SecurityProtocol
    $oldProgressPreference = $ProgressPreference
    try {
        [Net.ServicePointManager]::SecurityProtocol = $oldSecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
        $ProgressPreference = 'SilentlyContinue'
        $baseUrl = 'https://nodejs.org/dist/latest-v22.x/'
        $checksumPath = Assert-RuntimePath (Join-Path $downloadDirectory 'SHASUMS256.txt')
        Invoke-WebRequest -UseBasicParsing -Uri ($baseUrl + 'SHASUMS256.txt') -OutFile $checksumPath -MaximumRedirection 0 -TimeoutSec 120
        $checksumText = [IO.File]::ReadAllText($checksumPath)
        $checksumMatches = [regex]::Matches($checksumText, '(?m)^([0-9a-fA-F]{64})[ \t]+\*?(node-v22\.\d+\.\d+-win-x64\.zip)\r?$')
        if ($checksumMatches.Count -ne 1) { throw '官方校验清单没有唯一的 Node 22 win-x64.zip 条目，已停止。' }
        $expectedHash = $checksumMatches[0].Groups[1].Value
        $zipName = $checksumMatches[0].Groups[2].Value
        $zipPath = Assert-RuntimePath (Join-Path $downloadDirectory $zipName)
        Invoke-WebRequest -UseBasicParsing -Uri ($baseUrl + $zipName) -OutFile $zipPath -MaximumRedirection 0 -TimeoutSec 600
        if ((Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash -ne $expectedHash) {
            throw 'Node 下载文件 SHA256 不匹配，未解压或运行。请稍后重试。'
        }

        $folderName = [IO.Path]::GetFileNameWithoutExtension($zipName)
        $destination = Assert-RuntimePath (Join-Path $script:RuntimeRoot $folderName)
        if (Test-Path -LiteralPath $destination) { throw "便携 Node 目标已存在且不可用，已停止以避免覆盖：$destination" }
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $archive = [IO.Compression.ZipFile]::OpenRead($zipPath)
        try {
            foreach ($entry in $archive.Entries) {
                $relativePath = $entry.FullName.Replace('/', '\')
                if ([IO.Path]::IsPathRooted($relativePath) -or $relativePath.Contains(':')) {
                    throw 'Node ZIP 包含无效路径，已停止。'
                }
                $entryPath = Assert-RuntimePath (Join-Path $downloadDirectory $relativePath)
                $extractionRoot = (Join-Path $downloadDirectory $folderName).TrimEnd('\')
                if ($entryPath -ne $extractionRoot -and -not $entryPath.StartsWith($extractionRoot + '\', [StringComparison]::OrdinalIgnoreCase)) {
                    throw 'Node ZIP 条目超出预期解压目录，已停止。'
                }
                if ((($entry.ExternalAttributes -shr 16) -band 0xF000) -eq 0xA000) {
                    throw 'Node ZIP 包含符号链接，已停止。'
                }
            }
        } finally { $archive.Dispose() }
        Expand-Archive -LiteralPath $zipPath -DestinationPath $downloadDirectory
        $extractedDirectory = Assert-RuntimePath (Join-Path $downloadDirectory $folderName)
        $nodePath = Assert-RuntimePath (Join-Path $extractedDirectory 'node.exe')
        $version = Get-NodeVersion $nodePath
        if ($null -eq $version -or $version.Major -ne 22) { throw '解压后的 Node 22 无法运行。' }
        $null = Assert-RuntimePath $destination
        [IO.Directory]::Move($extractedDirectory, $destination)
        return (Join-Path $destination 'node.exe')
    } finally {
        [Net.ServicePointManager]::SecurityProtocol = $oldSecurityProtocol
        $ProgressPreference = $oldProgressPreference
        # Only remove this invocation's randomly named staging directory, after checking its full tree.
        try {
            $safeDirectory = Assert-RuntimePath $downloadDirectory
            if ((Split-Path -Parent $safeDirectory) -ne $script:RuntimeRoot -or (Split-Path -Leaf $safeDirectory) -notmatch '^\.download-[0-9a-f]{32}$') {
                throw '临时目录校验失败。'
            }
            if (Test-Path -LiteralPath $safeDirectory -PathType Container) {
                foreach ($item in @(Get-ChildItem -LiteralPath $safeDirectory -Force -Recurse)) {
                    $null = Assert-RuntimePath $item.FullName
                }
                Remove-Item -LiteralPath $safeDirectory -Recurse -Force
            }
        } catch { Write-Warning "未清理临时下载目录：$($_.Exception.Message)" }
    }
}

try {
    $action = 'apply'
    $actionProvided = $false
    $resourcesPath = $null
    $outputPath = $null
    for ($index = 0; $index -lt $args.Count; $index++) {
        $argument = [string] $args[$index]
        switch -Regex ($argument) {
            '^(apply|restore|extract|check)$' {
                if ($actionProvided) { throw '只能指定一个操作：apply、restore、extract 或 check。' }
                $action = $argument.ToLowerInvariant()
                $actionProvided = $true
                break
            }
            '^--(resources|output)$' {
                $option = $argument
                $index++
                if ($index -ge $args.Count -or [string]::IsNullOrWhiteSpace([string] $args[$index]) -or ([string] $args[$index]).StartsWith('--')) {
                    throw "参数 $option 缺少路径。"
                }
                if ($option -eq '--resources') { $resourcesPath = [string] $args[$index] }
                else { $outputPath = [string] $args[$index] }
                break
            }
            '^(--help|-h|/\?)$' {
                Write-Host '用法：一键汉化.cmd [apply|restore|extract|check] [--resources <resources目录>] [--output <导出目录>]'
                Write-Host '不显示菜单；不带参数或省略操作时直接执行 apply，其他操作请传入 restore、extract 或 check。'
                exit 0
            }
            default { throw "无法识别的参数：$argument。使用 --help 查看用法。" }
        }
    }
    $patchPath = Join-Path $PSScriptRoot 'patch.cjs'
    if (-not (Test-Path -LiteralPath $patchPath -PathType Leaf)) { throw "未找到主程序：$patchPath" }
    # The old entry point silently applies for positional restore/extract/check. Never call it by mistake.
    $patchSource = [IO.File]::ReadAllText($patchPath)
    if ($patchSource -match 'process\.argv\.includes\([''"]--restore[''"]\)' -and $patchSource -notmatch '[''"]--resources[''"]') {
        throw 'patch.cjs 仍是只支持 --restore 的旧入口。请使用支持 apply|restore|extract|check 和 --resources/--output 的新版主程序；本次未执行补丁。'
    }
    $nodePath = Find-Node
    Write-Host "Node：$nodePath"
    Write-Host "操作：$action"
    $nodeArguments = @($patchPath, $action)
    if ($null -ne $resourcesPath) { $nodeArguments += @('--resources', $resourcesPath) }
    if ($null -ne $outputPath) { $nodeArguments += @('--output', $outputPath) }
    # Resolve relative paths and the default output directory against the project, even when double-clicked.
    Push-Location -LiteralPath $PSScriptRoot
    try {
        & $nodePath @nodeArguments
        $resultCode = $LASTEXITCODE
    } finally { Pop-Location }
    if ($resultCode -eq 0) { Write-Host '操作已完成。' }
    else { Write-Host "操作失败，主程序退出码：$resultCode" -ForegroundColor Red }
    exit $resultCode
} catch {
    Write-Host "错误：$($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
