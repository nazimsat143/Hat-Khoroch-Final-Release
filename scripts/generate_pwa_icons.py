#!/usr/bin/env python3
"""
Generate adaptive and maskable PWA icons for "হাত খরচ".
Requirements:
1. 100% full-bleed background (#071225 theme with radial electric-blue glow #0f3d8a).
2. Artwork (gold ৳ coin, 3D hand, 'হাত খরচ' typography) centered within the 80% safe zone.
3. Feathered blend of the badge edges to eliminate pre-cut squircle borders.
4. Outputs:
   - public/icons/icon-512-maskable.png (512x512, purpose="maskable")
   - public/icons/icon-512.png (512x512, purpose="any")
   - public/icons/icon-192.png (192x192, purpose="any")
   - public/icons/apple-touch-icon.png (180x180, iOS non-transparent square)
"""

import os
import subprocess
import base64

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ICONS_DIR = os.path.join(ROOT, "public", "icons")
SOURCE_LOGO = os.path.join(ICONS_DIR, "hat-khoroch-approved-logo.png")

def main():
    print("Generating PWA adaptive and maskable icons...")
    os.makedirs(ICONS_DIR, exist_ok=True)
    
    # 1. Background (512x512 with radial gradient from #0f3d8a to #071225)
    bg_path = "/tmp/pwa_bg.png"
    subprocess.run([
        "convert", "-size", "512x512",
        "radial-gradient:#0f3d8a-#071225",
        bg_path
    ], check=True)
    
    # 2. Crop inner artwork from 1536x1536 source logo (1336x1336+100+100) and resize to 365x365
    art_path = "/tmp/pwa_art.png"
    subprocess.run([
        "convert", SOURCE_LOGO,
        "-crop", "1336x1336+100+100",
        "+repage",
        "-resize", "365x365",
        art_path
    ], check=True)
    
    # 3. Create soft edge mask to blend inner artwork into background without hard squircle edges
    mask_path = "/tmp/pwa_mask.png"
    subprocess.run([
        "convert", "-size", "365x365", "xc:black",
        "-fill", "white", "-draw", "circle 182,182 182,24",
        "-blur", "0x20",
        mask_path
    ], check=True)
    
    # 4. Composite softened artwork
    soft_art_path = "/tmp/pwa_soft_art.png"
    subprocess.run([
        "convert", art_path, mask_path,
        "-alpha", "off", "-compose", "CopyOpacity", "-composite",
        soft_art_path
    ], check=True)
    
    # 5. Composite onto full-bleed background -> icon-512-maskable.png (512x512)
    maskable_512 = os.path.join(ICONS_DIR, "icon-512-maskable.png")
    subprocess.run([
        "convert", bg_path, soft_art_path,
        "-gravity", "center",
        "-geometry", "+0-8",
        "-composite",
        maskable_512
    ], check=True)
    print(f"Created: {maskable_512}")
    
    # 6. For standard 'any' 512x512 icon: use the same full-bleed base
    icon_512 = os.path.join(ICONS_DIR, "icon-512.png")
    subprocess.run(["cp", maskable_512, icon_512], check=True)
    print(f"Created: {icon_512}")
    
    # 7. icon-192.png (192x192)
    icon_192 = os.path.join(ICONS_DIR, "icon-192.png")
    subprocess.run([
        "convert", maskable_512,
        "-filter", "Lanczos",
        "-resize", "192x192",
        "-unsharp", "0x0.75+0.75+0.008",
        icon_192
    ], check=True)
    print(f"Created: {icon_192}")
    
    # 8. apple-touch-icon.png (180x180, iOS non-transparent square)
    apple_icon = os.path.join(ICONS_DIR, "apple-touch-icon.png")
    subprocess.run([
        "convert", maskable_512,
        "-filter", "Lanczos",
        "-resize", "180x180",
        "-unsharp", "0x0.75+0.75+0.008",
        apple_icon
    ], check=True)
    print(f"Created: {apple_icon}")
    
    # 9. Update public/icon.svg with embedded PNG
    with open(icon_192, "rb") as f:
        b64_data = base64.b64encode(f.read()).decode("ascii")
    
    svg_content = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><image width="192" height="192" href="data:image/png;base64,{b64_data}"/></svg>\n'
    svg_path = os.path.join(ROOT, "public", "icon.svg")
    with open(svg_path, "w", encoding="utf-8") as f:
        f.write(svg_content)
    print(f"Updated: {svg_path}")
    
    # Clean up temp files
    for p in [bg_path, art_path, mask_path, soft_art_path]:
        if os.path.exists(p):
            os.remove(p)
            
    print("All PWA adaptive and maskable icons successfully generated!")

if __name__ == "__main__":
    main()
