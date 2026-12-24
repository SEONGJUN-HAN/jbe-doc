# Re-encode photos as upright JPEG (long side <= max). EXIF (GPS etc.) is dropped. ASCII only.
param([string]$Job)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$list = [IO.File]::ReadAllText($Job, [Text.Encoding]::UTF8) | ConvertFrom-Json
$enc = [Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$ep = New-Object Drawing.Imaging.EncoderParameters 1
$ep.Param[0] = New-Object Drawing.Imaging.EncoderParameter ([Drawing.Imaging.Encoder]::Quality), ([long]85)
$res = @()
foreach ($j in $list) {
  $fs = $null; $img = $null; $bmp = $null; $g = $null
  try {
    $fs = New-Object IO.FileStream $j.src, 'Open', 'Read', 'ReadWrite'
    $img = [Drawing.Image]::FromStream($fs)
    if ($img.PropertyIdList -contains 274) {
      $flip = @{ 2 = 'RotateNoneFlipX'; 3 = 'Rotate180FlipNone'; 4 = 'Rotate180FlipX'; 5 = 'Rotate90FlipX'; 6 = 'Rotate90FlipNone'; 7 = 'Rotate270FlipX'; 8 = 'Rotate270FlipNone' }[[int][BitConverter]::ToUInt16($img.GetPropertyItem(274).Value, 0)]
      if ($flip) { $img.RotateFlip([Drawing.RotateFlipType]$flip) }
    }
    $k = [Math]::Min(1.0, $j.max / [Math]::Max($img.Width, $img.Height))
    $w = [Math]::Max(1, [int][Math]::Round($img.Width * $k)); $h = [Math]::Max(1, [int][Math]::Round($img.Height * $k))
    $bmp = New-Object Drawing.Bitmap $w, $h, ([Drawing.Imaging.PixelFormat]::Format24bppRgb)
    $g = [Drawing.Graphics]::FromImage($bmp)
    $g.Clear([Drawing.Color]::White)
    $g.InterpolationMode = 'HighQualityBicubic'; $g.PixelOffsetMode = 'HighQuality'
    $g.DrawImage($img, (New-Object Drawing.Rectangle 0, 0, $w, $h))
    $bmp.Save($j.dst, $enc, $ep)
    $res += "ok $w $h"
  } catch { $res += 'bad' } finally {
    foreach ($o in @($g, $bmp, $img, $fs)) { if ($o) { $o.Dispose() } }
  }
}
$res -join "`n"
