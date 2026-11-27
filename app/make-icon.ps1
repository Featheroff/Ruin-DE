# Нарезает растровые размеры иконки из artwork'а app\icon-source.png (256x256).
# Итоговый .ico собирает app\make-icon.js.
# Запуск: powershell -ExecutionPolicy Bypass -File app\make-icon.ps1
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$srcPath = Join-Path $here "icon-source.png"
if (-not (Test-Path $srcPath)) { throw "net artwork: $srcPath" }

$src = New-Object System.Drawing.Bitmap -ArgumentList $srcPath
$jpeg = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq "image/jpeg" }
Write-Host "artwork: $srcPath ($($src.Width)x$($src.Height))"

# Квадрат вокруг метки «R»: на 16-48 px подпись «Ruin DE (Beta)» всё равно нечитаема, берём только знак.
# По нижней границе 158 px начинается надпись — поэтому высота кадра 154.
$MARK = New-Object System.Drawing.Rectangle 51, 4, 154, 154

function Save-Image([int]$px, [bool]$full, [string]$out, [int]$quality) {
  $bmp = New-Object System.Drawing.Bitmap -ArgumentList $px, $px
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.Clear([System.Drawing.Color]::Transparent)
  $rect = if ($full) { New-Object System.Drawing.Rectangle 0, 0, $src.Width, $src.Height } else { $MARK }
  $g.DrawImage($src, (New-Object System.Drawing.Rectangle 0, 0, $px, $px), $rect, [System.Drawing.GraphicsUnit]::Pixel)
  $g.Dispose()
  if ($quality) {
    $ep = New-Object System.Drawing.Imaging.EncoderParameters 1
    $ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]$quality)
    $bmp.Save($out, $jpeg, $ep)
  } else {
    $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
  }
  $bmp.Dispose()
  $kb = [math]::Round((Get-Item $out).Length / 1KB, 1)
  Write-Host ("  {0,-16} {1,3}px  {2} KB" -f (Split-Path -Leaf $out), $px, $kb)
}

foreach ($px in @(256, 128)) { Save-Image $px $true (Join-Path $here "icon-$px.png") 0 }
foreach ($px in @(48, 32, 16)) { Save-Image $px $false (Join-Path $here "icon-$px.png") 0 }

# Для интерфейса: знак в шапке/фавикон (PNG 32) и постер на главной (JPEG 160 — меньше весит, фон непрозрачный).
Save-Image 32 $false (Join-Path $here "logo-mark.png") 0
Save-Image 160 $true (Join-Path $here "logo-full.jpg") 85

node (Join-Path $here "make-icon.js")
