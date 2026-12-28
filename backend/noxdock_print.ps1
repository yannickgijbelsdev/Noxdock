#### noxdock print ####
# Prints what colleagues send from Noxdock on the printers of this PC (network and USB).
# It only asks Noxdock for work; nothing can connect to this PC. Its log: %LOCALAPPDATA%\NoxdockPrint\log.txt
# Written for the PowerShell that comes with Windows 10 and 11. Keep this file plain ASCII.
param([switch]$Setup, [switch]$Once)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$Version = 1
$Dir = Join-Path $env:LOCALAPPDATA 'NoxdockPrint'
$Script = Join-Path $Dir 'NoxdockPrint.ps1'
$Config = Join-Path $Dir 'config.json'
$Log = Join-Path $Dir 'log.txt'
$RunKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$Arguments = '-NoProfile -ExecutionPolicy RemoteSigned -WindowStyle Hidden -File "' + $Script + '"'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

function Write-Log($text) {
    try {
        if ((Test-Path $Log) -and (Get-Item $Log).Length -gt 500KB) { Remove-Item $Log -Force }
        Add-Content -Path $Log -Encoding UTF8 -Value ((Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + '  ' + $text)
    } catch { }
}

function Get-Code($err) { try { return [int]$err.Exception.Response.StatusCode } catch { return 0 } }

function Get-Printers {
    foreach ($p in @(Get-CimInstance -ClassName Win32_Printer)) {
        @{ name = [string]$p.Name; driver = [string]$p.DriverName; port = [string]$p.PortName }
    }
}

function Send-Noxdock($path, $body, $timeout) {
    $bytes = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json $body -Depth 5 -Compress))
    return Invoke-RestMethod -Method Post -Uri ($script:Url + '/api/print/agent/' + $path) -Headers $script:Headers -Body $bytes -ContentType 'application/json' -TimeoutSec $timeout
}

function Read-Config {
    $c = Get-Content $Config -Raw | ConvertFrom-Json
    $secure = ConvertTo-SecureString $c.token
    $token = (New-Object System.Management.Automation.PSCredential 'x', $secure).GetNetworkCredential().Password
    $script:Url = $c.url
    $script:Headers = @{ 'Authorization' = "Print $token"; 'X-Requested-With' = 'XMLHttpRequest' }
}

function Import-Printing {
    if ('NoxdockPrinter' -as [type]) { return }
    Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Printing;

public static class NoxdockPrinter
{
    // sizes in 1/100 inch, like Windows' own print sizes
    static SizeF SizeOf(Image img)
    {
        return new SizeF(img.Width * 100f / img.HorizontalResolution, img.Height * 100f / img.VerticalResolution);
    }

    static bool Fits(PaperSize p, SizeF s)
    {
        return Math.Abs(Math.Min(p.Width, p.Height) - Math.Min(s.Width, s.Height)) <= 8
            && Math.Abs(Math.Max(p.Width, p.Height) - Math.Max(s.Width, s.Height)) <= 8;
    }

    static PaperSize Match(PrinterSettings printer, PaperSize standard, SizeF s)
    {
        if (Fits(standard, s)) return standard;
        foreach (PaperSize p in printer.PaperSizes) if (Fits(p, s)) return p;
        return null;
    }

    public static void Print(string printer, string title, string[] files, string sides)
    {
        using (PrintDocument doc = new PrintDocument())
        {
            doc.DocumentName = title;
            doc.PrinterSettings.PrinterName = printer;
            if (!doc.PrinterSettings.IsValid) throw new Exception("Windows doesn't know the printer " + printer);
            doc.PrintController = new StandardPrintController();      // no window
            if (sides == "one") doc.PrinterSettings.Duplex = Duplex.Simplex;
            PaperSize standard = doc.DefaultPageSettings.PaperSize;
            int n = 0;
            Image img = null;
            bool same = false;
            try
            {
                doc.QueryPageSettings += delegate(object o, QueryPageSettingsEventArgs e)
                {
                    if (img != null) img.Dispose();
                    img = Image.FromFile(files[n]);
                    SizeF s = SizeOf(img);
                    PaperSize paper = Match(doc.PrinterSettings, standard, s);
                    same = paper != null;
                    if (paper == null) paper = standard;
                    e.PageSettings.PaperSize = paper;
                    e.PageSettings.Landscape = (s.Width > s.Height) != (paper.Width > paper.Height);
                };
                if (sides == "two" && doc.PrinterSettings.CanDuplex)
                {
                    using (Image first = Image.FromFile(files[0]))
                        doc.PrinterSettings.Duplex = first.Width > first.Height ? Duplex.Horizontal : Duplex.Vertical;
                }
                doc.PrintPage += delegate(object o, PrintPageEventArgs e)
                {
                    SizeF s = SizeOf(img);
                    RectangleF to;
                    if (same)       // the right paper: real size, from the edge of the sheet
                    {
                        to = new RectangleF(-e.PageSettings.HardMarginX, -e.PageSettings.HardMarginY, s.Width, s.Height);
                    }
                    else            // other paper: shrink until it fits, in the middle
                    {
                        SizeF room = new SizeF(e.PageBounds.Width - 2 * e.PageSettings.HardMarginX, e.PageBounds.Height - 2 * e.PageSettings.HardMarginY);
                        float k = Math.Min(1f, Math.Min(room.Width / s.Width, room.Height / s.Height));
                        to = new RectangleF((room.Width - s.Width * k) / 2, (room.Height - s.Height * k) / 2, s.Width * k, s.Height * k);
                    }
                    e.Graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    e.Graphics.DrawImage(img, to);
                    n++;
                    e.HasMorePages = n < files.Length;
                };
                doc.Print();
            }
            finally { if (img != null) img.Dispose(); }
        }
    }
}
'@
}

function Invoke-Job($job) {
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ('noxdock-' + $job.id)
    $answer = @{ ok = $true; error = '' }
    try {
        Import-Printing
        New-Item -ItemType Directory -Path $tmp -Force | Out-Null
        $files = @()
        for ($i = 0; $i -lt $job.pages; $i++) {
            $file = Join-Path $tmp "$i.png"
            Invoke-WebRequest -UseBasicParsing -Uri "$($script:Url)/api/print/agent/jobs/$($job.id)/pages/$i" -Headers $script:Headers -OutFile $file -TimeoutSec 120
            $files += $file
        }
        # every copy is a print of its own: always sorted, whatever the driver can do
        for ($c = 0; $c -lt $job.copies; $c++) { [NoxdockPrinter]::Print($job.printer, $job.title, [string[]]$files, $job.sides) }
        Write-Log "Printed on $($job.printer): $($job.pages) page(s), $($job.copies) time(s)"
    } catch {
        $e = $_.Exception
        while ($e.InnerException) { $e = $e.InnerException }
        $answer = @{ ok = $false; error = [string]$e.Message }
        Write-Log "Failed on $($job.printer): $($e.Message)"
    } finally {
        Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
    }
    for ($t = 0; $t -lt 5; $t++) {
        try { Send-Noxdock "jobs/$($job.id)/done" $answer 30 | Out-Null; break } catch { Start-Sleep -Seconds 3 }
    }
}

function Stop-Others {
    Get-CimInstance -ClassName Win32_Process -Filter "Name = 'powershell.exe'" |
        Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like "*$Script*" -and $_.CommandLine -notlike '*-Setup*' } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

function Uninstall {
    Remove-ItemProperty -Path $RunKey -Name 'Noxdock Print' -ErrorAction SilentlyContinue
    Remove-Item $Config -Force -ErrorAction SilentlyContinue
    Write-Log 'This PC was removed in Noxdock: stopped, and no longer starts with Windows.'
}

if ($Setup) {
    Write-Host ''
    Write-Host '  Noxdock Print' -ForegroundColor Cyan
    Write-Host ''
    try {
        $secure = ConvertTo-SecureString $env:NOXDOCK_PRINT_TOKEN -AsPlainText -Force
        $script:Url = $env:NOXDOCK_PRINT_URL
        $script:Headers = @{ 'Authorization' = "Print $($env:NOXDOCK_PRINT_TOKEN)"; 'X-Requested-With' = 'XMLHttpRequest' }
        $printers = @(Get-Printers)
        $r = Send-Noxdock 'poll' @{ host = $env:COMPUTERNAME; version = $Version; printers = $printers; wait = $false } 40
        Stop-Others
        # encrypted for this Windows user on this PC
        @{ url = $script:Url; token = (ConvertFrom-SecureString $secure) } | ConvertTo-Json | Set-Content -Path $Config -Encoding ASCII
        if (-not (Test-Path $RunKey)) { New-Item -Path $RunKey -Force | Out-Null }
        Set-ItemProperty -Path $RunKey -Name 'Noxdock Print' -Value ('powershell.exe ' + $Arguments)
        $env:NOXDOCK_PRINT_TOKEN = $null       # not needed anymore, and not for the program in the background
        Start-Process powershell.exe -ArgumentList $Arguments -WindowStyle Hidden
        Write-Host "  Done. This PC is linked to Noxdock as '$($r.station)'." -ForegroundColor Green
        Write-Host '  Printers on this PC:'
        foreach ($p in $printers) { Write-Host "   - $($p.name)" }
        Write-Host ''
        Write-Host '  Go back to Noxdock (Printers) and choose which ones to use.'
        Write-Host '  It keeps running in the background and starts by itself when you sign in to Windows.'
        Write-Host '  You can delete the downloaded file now.'
    } catch {
        $code = Get-Code $_
        Write-Host '  That did not work.' -ForegroundColor Red
        if ($code -eq 410) { Write-Host '  This file is no longer valid. Download a new one in Noxdock (Printers).' }
        elseif ($code -eq 403 -or $_.Exception -is [Net.WebException]) { Write-Host '  Noxdock is not reachable from this PC. Connect it to both VPNs (KOODH NOXDOCK VPN and KOODH AUTH VPN) and run this file again.' }
        Write-Host "  ($($_.Exception.Message))"
        exit 1
    }
    exit 0
}

# --- running in the background ---
$mutex = New-Object System.Threading.Mutex($false, 'Local\NoxdockPrint')
try { if (-not $mutex.WaitOne(5000)) { exit 0 } } catch [System.Threading.AbandonedMutexException] { }
Read-Config
Write-Log "Started (version $Version)"
$printers = $null
$looked = Get-Date
$down = $false
while ($true) {
    try {
        if ($null -eq $printers -or ((Get-Date) - $looked).TotalSeconds -gt 60) { $printers = @(Get-Printers); $looked = Get-Date }
        $r = Send-Noxdock 'poll' @{ host = $env:COMPUTERNAME; version = $Version; printers = $printers; wait = $true } 60
        if ($down) { Write-Log 'Connected again'; $down = $false }
        if ($r.job) { Invoke-Job $r.job }
    } catch {
        if ((Get-Code $_) -eq 410) { Uninstall; exit 0 }
        if (-not $down) { Write-Log "No connection: $($_.Exception.Message)"; $down = $true }
        Start-Sleep -Seconds 10
    }
    if ($Once) { break }
}
