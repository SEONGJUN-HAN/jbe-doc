# Opens a copied document in real Hangul (HWP) and exports page images / PDF. ASCII only (Windows PowerShell 5.1).
# Input: environment JBE_MODE, JBE_FILE, JBE_OUT, JBE_FROM, JBE_COUNT, JBE_DPI, JBE_PDF. Output: key=value lines.
$ErrorActionPreference = 'Stop'
# Hwp processes that were already running: never stopped by the caller on a timeout
"before=$(@(Get-Process -Name Hwp -ErrorAction SilentlyContinue | ForEach-Object { $_.Id }) -join ',')"
[Console]::Out.Flush()
$h = $null
try {
  try { $h = New-Object -ComObject HWPFrame.HwpObject } catch { 'error=nohwp'; exit 0 }
  $ok = $false
  $key = 'HKCU:\Software\HNC\HwpAutomation\Modules'
  if (Test-Path $key) {
    foreach ($n in (Get-Item $key).GetValueNames()) { if ($h.RegisterModule('FilePathCheckDLL', $n)) { $ok = $true; break } }
  }
  if (-not $ok) { 'error=nomodule'; exit 0 }
  # Count mode: JBE_FILE is a folder with 0.hwpx, 1.hwpx, ... (loosest first). Stops at the first file within JBE_GOAL pages.
  if ($env:JBE_MODE -eq 'count') {
    for ($i = 0; Test-Path (Join-Path $env:JBE_FILE "$i.hwpx"); $i++) {
      if (-not $h.Open((Join-Path $env:JBE_FILE "$i.hwpx"), '', 'forceopen:true')) { 'error=open'; exit 0 }
      [void]$h.HAction.Run('MoveDocEnd')
      $n = $h.PageCount
      "count=$n"
      [void]$h.Clear(1)
      if ($n -le [int]$env:JBE_GOAL) { break }
    }
    exit 0
  }
  # Real page of every top-level paragraph (place=index,page,printed number), and a copy saved by Hangul with its line layout
  function Write-Places([int]$limit) {
    $info = $h.XHwpDocuments.Item(0).XHwpDocumentInfo
    for ($i = 0; $i -lt $limit; $i++) {
      [void]$h.SetPos(0, $i, 0)
      $at = $h.GetPosBySet()
      if ($at.Item('List') -ne 0 -or $at.Item('Para') -ne $i) { break }
      "place=$i,$($info.CurrentPage + 1),$($info.CurrentPrintPage)"
    }
    if (-not $h.SaveAs((Join-Path $env:JBE_OUT 'saved.hwpx'), 'HWPX', '')) { throw 'saved' }
  }
  if (-not $h.Open($env:JBE_FILE, '', 'forceopen:true')) { 'error=open'; exit 0 }
  # Without this, pages may come out blank or half drawn (layout is still running)
  [void]$h.HAction.Run('MoveDocEnd')
  $total = $h.PageCount
  "pages=$total"
  if ($env:JBE_MODE -eq 'measure') { try { Write-Places 5000 } catch { 'error=saved' }; exit 0 }
  Add-Type -AssemblyName System.Drawing
  $from = [int]$env:JBE_FROM
  $to = [Math]::Min($total, $from + [int]$env:JBE_COUNT - 1)
  for ($p = $from; $p -le $to; $p++) {
    $bmp = Join-Path $env:JBE_OUT "$p.bmp"
    if (-not $h.CreatePageImage($bmp, $p - 1, [int]$env:JBE_DPI, 24, 'bmp')) { "error=image$p"; exit 0 }
    $img = [System.Drawing.Image]::FromFile($bmp)
    try { $img.Save((Join-Path $env:JBE_OUT "$p.png"), [System.Drawing.Imaging.ImageFormat]::Png) } finally { $img.Dispose() }
    "image=$p"
  }
  if ($env:JBE_PDF -eq '1') {
    if ($h.SaveAs((Join-Path $env:JBE_OUT 'out.pdf'), 'PDF', '')) { 'pdf=1' } else { 'error=pdf' }
  }
  # Only extra advice when viewing: never let it spoil the page images
  if ($env:JBE_MODE -eq 'view') { try { Write-Places 1500 } catch { 'nolayout=1' } }
} finally {
  if ($h) { try { $h.Clear(1); $h.Quit() } catch {} ; [void][Runtime.InteropServices.Marshal]::ReleaseComObject($h) }
}
