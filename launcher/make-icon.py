import io
import os
import shutil
import struct
from PIL import Image, ImageDraw, ImageFilter

LAUNCHER_DIR = os.path.dirname(os.path.abspath(__file__))
APP_ROOT = os.path.dirname(LAUNCHER_DIR)
PUBLIC_DIR = os.path.join(APP_ROOT, "public")
MASTER_PNG = os.path.join(LAUNCHER_DIR, "mita-master.png")
CRAZY_MASTER_PNG = os.path.join(LAUNCHER_DIR, "crazy-mita-master.png")
OUT_ICO = os.path.join(LAUNCHER_DIR, "cockpit.ico")
OUT_PNG = os.path.join(LAUNCHER_DIR, "app-icon.png")
OUT_ICNS = os.path.join(LAUNCHER_DIR, "AppIcon.icns")
OUT_PUBLIC_PNG = os.path.join(PUBLIC_DIR, "app-icon.png")
OUT_PUBLIC_ICO = os.path.join(PUBLIC_DIR, "favicon.ico")
OUT_CRAZY_PNG = os.path.join(PUBLIC_DIR, "app-icon-crazy.png")
OUT_CRAZY_ICO = os.path.join(PUBLIC_DIR, "favicon-crazy.ico")


def make_squircle_icon(master: Image.Image, size: int, rim_rgba=(255, 255, 255, 115)) -> Image.Image:
    # Supersample mask for razor-sharp antialiased rounded corners
    ss = max(size * 4, 512)
    base = master.convert("RGBA")

    # Center-crop to 1:1 square if needed
    w, h = base.size
    if w != h:
        side = min(w, h)
        left = (w - side) // 2
        top = (h - side) // 2
        base = base.crop((left, top, left + side, top + side))

    canvas = base.resize((ss, ss), Image.Resampling.LANCZOS)

    # Slight inset padding (3%) so Windows taskbar/desktop icons breathe nicely
    pad = int(ss * 0.03)
    inner = ss - pad * 2
    radius = int(inner * 0.23)

    fitted = canvas.resize((inner, inner), Image.Resampling.LANCZOS)
    layer = Image.new("RGBA", (ss, ss), (0, 0, 0, 0))
    layer.paste(fitted, (pad, pad))

    mask = Image.new("L", (ss, ss), 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [pad, pad, ss - pad - 1, ss - pad - 1],
        radius=radius,
        fill=255,
    )

    out = Image.new("RGBA", (ss, ss), (0, 0, 0, 0))
    out.paste(layer, (0, 0), mask)

    # Crisp subtle frosted inner rim highlight
    rim = Image.new("RGBA", (ss, ss), (0, 0, 0, 0))
    rdraw = ImageDraw.Draw(rim)
    stroke_w = max(4, int(ss * 0.014))
    rdraw.rounded_rectangle(
        [pad + stroke_w // 2, pad + stroke_w // 2, ss - pad - 1 - stroke_w // 2, ss - pad - 1 - stroke_w // 2],
        radius=max(1, radius - stroke_w // 2),
        outline=rim_rgba,
        width=stroke_w,
    )
    out = Image.alpha_composite(out, rim)

    resized = out.resize((size, size), Image.Resampling.LANCZOS)
    # Mild unsharp mask on small icon sizes keeps Mita's eyes & silhouette crisp
    if size <= 48:
        resized = resized.filter(ImageFilter.UnsharpMask(radius=0.8, percent=115, threshold=2))
    return resized


def build_icns(master: Image.Image, out_icns_path: str):
    """Build a standard macOS .icns file containing PNG icon chunks (macOS 10.7+)."""
    specs = [
        (b"ic07", 128),
        (b"ic08", 256),
        (b"ic09", 512),
        (b"ic10", 1024),
    ]
    chunks = []
    for ostype, px in specs:
        buf = io.BytesIO()
        make_squircle_icon(master, px).save(buf, format="PNG")
        png_bytes = buf.getvalue()
        chunks.append(ostype + struct.pack(">I", 8 + len(png_bytes)) + png_bytes)
    body = b"".join(chunks)
    total = 8 + len(body)
    with open(out_icns_path, "wb") as f:
        f.write(b"icns" + struct.pack(">I", total) + body)


def main():
    if not os.path.exists(MASTER_PNG):
        raise FileNotFoundError(f"Master Mita artwork not found: {MASTER_PNG}")

    master = Image.open(MASTER_PNG)
    sizes = [256, 128, 64, 48, 32, 24, 16]
    frames = [make_squircle_icon(master, s) for s in sizes]

    # Save multi-resolution Windows ICO with individually crafted frames
    frames[0].save(
        OUT_ICO,
        format="ICO",
        append_images=frames[1:],
    )
    frames[0].save(OUT_PNG, format="PNG", optimize=True)
    build_icns(master, OUT_ICNS)

    os.makedirs(PUBLIC_DIR, exist_ok=True)
    frames[0].save(OUT_PUBLIC_PNG, format="PNG", optimize=True)
    shutil.copyfile(OUT_ICO, OUT_PUBLIC_ICO)

    print(f"Mita Cockpit ICO saved:  {OUT_ICO} ({os.path.getsize(OUT_ICO)} bytes)")
    print(f"Mita Cockpit ICNS saved: {OUT_ICNS} ({os.path.getsize(OUT_ICNS)} bytes)")
    print(f"Web app icon saved:      {OUT_PUBLIC_PNG} ({os.path.getsize(OUT_PUBLIC_PNG)} bytes)")
    print(f"Web favicon saved:       {OUT_PUBLIC_ICO} ({os.path.getsize(OUT_PUBLIC_ICO)} bytes)")

    if os.path.exists(CRAZY_MASTER_PNG):
        crazy_master = Image.open(CRAZY_MASTER_PNG)
        crazy_frames = [make_squircle_icon(crazy_master, s, rim_rgba=(255, 68, 92, 135)) for s in sizes]
        crazy_frames[0].save(OUT_CRAZY_PNG, format="PNG", optimize=True)
        crazy_frames[0].save(OUT_CRAZY_ICO, format="ICO", append_images=crazy_frames[1:])
        print(f"Crazy Mita PNG saved:   {OUT_CRAZY_PNG} ({os.path.getsize(OUT_CRAZY_PNG)} bytes)")
        print(f"Crazy Mita ICO saved:   {OUT_CRAZY_ICO} ({os.path.getsize(OUT_CRAZY_ICO)} bytes)")


if __name__ == "__main__":
    main()
