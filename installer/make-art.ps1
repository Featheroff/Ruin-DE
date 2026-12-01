# Ruin DE installer artwork: the wizard side panel and the small badge.
#
# Everything is drawn here from the app's own brand assets (app\icon-256.png) with
# System.Drawing, so the media\*.png files in this folder are reproducible:
#
#     powershell -NoProfile -ExecutionPolicy Bypass -File installer\make-art.ps1
#
# Sizes follow the official Inno Setup 6 docs (help topic "WizardImageFile"): the side
# panel keeps an aspect ratio of 164:314 and should be larger than 202x386 to stay sharp
# on high-DPI screens, the small image must be square and larger than 58x58.
#
# The wizard itself is light on purpose: a dark installer looks like a cracked build, and
# the panel has to sit next to white page text without fighting it.

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$proj = Split-Path -Parent $root
$media = Join-Path $root 'media'
if (-not (Test-Path $media)) { New-Item -ItemType Directory -Path $media | Out-Null }

function New-Canvas([int]$w, [int]$h) {
  $bmp = New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  # 5 = TextRenderingHint.ClearTypeGridFit; the enum type is not resolvable from a plain
  # Add-Type in Windows PowerShell, the numeric value is (and is converted on assignment).
  $g.TextRenderingHint = 5
  return @{ bmp = $bmp; g = $g }
}

function C([int]$a, [int]$r, [int]$gg, [int]$b) {
  return [System.Drawing.Color]::FromArgb($a, $r, $gg, $b)
}

function Round-Path([int]$x, [int]$y, [int]$w, [int]$h, [int]$r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $p.AddArc($x, $y, $d, $d, 180, 90)
  $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure()
  return $p
}

function Measure-Text($g, [string]$s, $f) {
  $sz = $g.MeasureString($s, $f)
  return @{ w = [int]$sz.Width; h = [int]$sz.Height }
}

# ---------------------------------------------------------------- side panel 492x942
# 164:314 aspect at 3x, so the panel stays sharp up to 250% DPI.
$W = 492
$H = 942
$c = New-Canvas $W $H
$g = $c.g

# background: near-white at the top into a soft violet wash at the bottom
$bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush( `
  (New-Object System.Drawing.Rectangle(0, 0, $W, $H)), `
  (C 255 255 255 255), (C 255 236 230 252), [System.Drawing.Drawing2D.LinearGradientMode]::Vertical)
$blend = New-Object System.Drawing.Drawing2D.ColorBlend(3)
$blend.Colors = @( (C 255 255 255 255), (C 255 246 243 253), (C 255 231 224 250) )
$blend.Positions = @(0.0, 0.55, 1.0)
$bg.InterpolationColors = $blend
$g.FillRectangle($bg, 0, 0, $W, $H)
$bg.Dispose()

# soft violet glow behind the badge
$glow = New-Object System.Drawing.Drawing2D.GraphicsPath
$glow.AddEllipse(40, 120, 420, 420)
$pb = New-Object System.Drawing.Drawing2D.PathGradientBrush($glow)
$pb.CenterColor = (C 70 124 58 237)
$pb.SurroundColors = @( (C 0 124 58 237) )
$g.FillEllipse($pb, 40, 120, 420, 420)
$pb.Dispose(); $glow.Dispose()

# accent shards: two thin diagonal ribbons, violet into blue
function Ribbon($g, [int]$y, [int]$th, [int]$a) {
  # -ArgumentList everywhere: `Type(0, $y - $th * 3)` parses as an array in Windows
  # PowerShell and then arithmetic blows up with "Object[] has no op_Multiply".
  $top = $y - $th * 2
  $pts = @(
    (New-Object System.Drawing.PointF -ArgumentList 0, $y),
    (New-Object System.Drawing.PointF -ArgumentList $W, $top),
    (New-Object System.Drawing.PointF -ArgumentList $W, ($top + $th)),
    (New-Object System.Drawing.PointF -ArgumentList 0, ($y + $th))
  )
  $rect = New-Object System.Drawing.Rectangle -ArgumentList 0, ($y - $th * 3), $W, ($th * 4)
  $lb = New-Object System.Drawing.Drawing2D.LinearGradientBrush -ArgumentList `
    $rect, (C $a 124 58 237), (C $a 37 99 235), ([System.Drawing.Drawing2D.LinearGradientMode]::Horizontal)
  $g.FillPolygon($lb, $pts)
  $lb.Dispose()
}
Ribbon $g 700 26 90
Ribbon $g 760 14 60

# badge: the app icon, rounded corners, with a thin light border
$icon = Join-Path $proj 'app\icon-256.png'
$img = [System.Drawing.Image]::FromFile($icon)
$bs = 236
$bx = [int](($W - $bs) / 2)
$by = 96
$clip = Round-Path $bx $by $bs $bs 46
$g.SetClip($clip)
$g.DrawImage($img, $bx, $by, $bs, $bs)
$g.ResetClip()
$clip.Dispose()
$pen = New-Object System.Drawing.Pen((C 90 255 255 255), 3)
$p2 = Round-Path $bx $by $bs $bs 46
$g.DrawPath($pen, $p2)
$p2.Dispose(); $pen.Dispose(); $img.Dispose()

# wordmark
$f1 = New-Object System.Drawing.Font('Segoe UI', 46, [System.Drawing.FontStyle]::Bold)
$f2 = New-Object System.Drawing.Font('Segoe UI', 19, [System.Drawing.FontStyle]::Regular)
$f3 = New-Object System.Drawing.Font('Segoe UI', 15, [System.Drawing.FontStyle]::Bold)
$f4 = New-Object System.Drawing.Font('Segoe UI', 13, [System.Drawing.FontStyle]::Regular)
$sf = New-Object System.Drawing.StringFormat
$sf.Alignment = [System.Drawing.StringAlignment]::Center

function Center($g, [string]$s, $f, $col, [int]$y) {
  $b = New-Object System.Drawing.SolidBrush($col)
  $m = $g.MeasureString($s, $f)
  $g.DrawString($s, $f, $b, [single](($W - $m.Width) / 2), [single]$y)
  $b.Dispose()
}

Center $g 'Ruin DE' $f1 (C 255 23 26 38) 372
Center $g 'decompiler for Paper plugins' $f2 (C 255 88 92 112) 442

# beta chip
$chip = 'BETA'
$m = Measure-Text $g $chip $f3
$cw = $m.w + 44
$cx = [int](($W - $cw) / 2)
$path = Round-Path $cx 486 $cw 44 22
$brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush( `
  (New-Object System.Drawing.Rectangle($cx, 486, $cw, 44)), `
  (C 255 124 58 237), (C 255 37 99 235), [System.Drawing.Drawing2D.LinearGradientMode]::Horizontal)
$g.FillPath($brush, $path)
$path.Dispose(); $brush.Dispose()
$tb = New-Object System.Drawing.SolidBrush((C 255 255 255 255))
$g.DrawString($chip, $f3, $tb, [single]($cx + 22), [single]495)
$tb.Dispose()

# what the wizard is about
Center $g 'Windows installer' $f4 (C 255 120 124 144) 556

# footer signature
$f5 = New-Object System.Drawing.Font('Segoe UI', 13, [System.Drawing.FontStyle]::Bold)
Center $g '@feather_off' $f5 (C 200 60 52 96) 856
$f6 = New-Object System.Drawing.Font('Segoe UI', 12, [System.Drawing.FontStyle]::Regular)
Center $g '#Heaven' $f6 (C 170 88 92 112) 884

$f1.Dispose(); $f2.Dispose(); $f3.Dispose(); $f4.Dispose(); $f5.Dispose(); $f6.Dispose()
$side = Join-Path $media 'wizard-side.png'
$c.bmp.Save($side, [System.Drawing.Imaging.ImageFormat]::Png)
$c.g.Dispose(); $c.bmp.Dispose()
'side  ' + $side

# ---------------------------------------------------------------- small badge 294x294
# Square, larger than the 58x58 minimum, same rounded crop as the panel artwork.
$c2 = New-Canvas 294 294
$g2 = $c2.g
$img2 = [System.Drawing.Image]::FromFile($icon)
$clip2 = Round-Path 6 6 282 282 56
$g2.SetClip($clip2)
$g2.DrawImage($img2, 6, 6, 282, 282)
$g2.ResetClip()
$clip2.Dispose(); $img2.Dispose()
$small = Join-Path $media 'wizard-badge.png'
$c2.bmp.Save($small, [System.Drawing.Imaging.ImageFormat]::Png)
$c2.g.Dispose(); $c2.bmp.Dispose()
'badge ' + $small

# ---------------------------------------------------------------- back image 994x720
# Very light wash used behind the page content; it must not compete with the text.
$c3 = New-Canvas 994 720
$g3 = $c3.g
$lb3 = New-Object System.Drawing.Drawing2D.LinearGradientBrush( `
  (New-Object System.Drawing.Rectangle(0, 0, 994, 720)), `
  (C 255 255 255 255), (C 255 243 239 252), [System.Drawing.Drawing2D.LinearGradientMode]::ForwardDiagonal)
$g3.FillRectangle($lb3, 0, 0, 994, 720)
$lb3.Dispose()
$g3.FillEllipse((New-Object System.Drawing.SolidBrush((C 14 124 58 237))), 620, -180, 560, 560)
$g3.FillEllipse((New-Object System.Drawing.SolidBrush((C 12 37 99 235))), -160, 460, 520, 520)
$back = Join-Path $media 'wizard-back.png'
$c3.bmp.Save($back, [System.Drawing.Imaging.ImageFormat]::Png)
$c3.g.Dispose(); $c3.bmp.Dispose()
'back  ' + $back

Get-ChildItem $media | ForEach-Object { $_.Name + '  ' + $_.Length + ' B' }
