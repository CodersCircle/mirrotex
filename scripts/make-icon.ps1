Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot
$logo = [System.Drawing.Image]::FromFile((Join-Path $root 'assets\logo.png'))
function Make($size, $outPath) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.InterpolationMode = 'HighQualityBicubic'; $g.Clear([System.Drawing.Color]::Transparent)
  $r = [int]($size * 0.22); $d = $r * 2
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $path.AddArc(0, 0, $d, $d, 180, 90); $path.AddArc($size - $d, 0, $d, $d, 270, 90)
  $path.AddArc($size - $d, $size - $d, $d, $d, 0, 90); $path.AddArc(0, $size - $d, $d, $d, 90, 90); $path.CloseFigure()
  $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush ([System.Drawing.Point]::new(0,0)), ([System.Drawing.Point]::new($size,$size)), ([System.Drawing.ColorTranslator]::FromHtml('#9468FF')), ([System.Drawing.ColorTranslator]::FromHtml('#6A36E0'))
  $g.FillPath($brush, $path)
  $pad = [int]($size * 0.06)
  $g.DrawImage($logo, $pad, $pad, $size - 2 * $pad, $size - 2 * $pad)
  $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose()
}
Make 512 (Join-Path $root 'assets\icon.png')
Make 128 (Join-Path $root 'assets\icon-128.png')
Write-Host 'icons ok'
