#!/usr/bin/env python3
"""Empaqueta Submitt para Chrome Web Store y genera los recursos visuales oficiales."""

from __future__ import annotations

import json
import os
import zipfile
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
EXT_DIR = ROOT / "extension"
DIST_DIR = ROOT / "dist"
ASSETS_DIR = ROOT / "store" / "cws" / "assets"

FONT_DISPLAY = str(ROOT / "web" / "fonts" / "bricolage-grotesque-latin-wght-normal.woff2")
FONT_SANS = str(ROOT / "web" / "fonts" / "inter-latin-wght-normal.woff2")

# Paleta oficial Submitt (sin pesos > 600)
BG_DARK = (31, 30, 29)
SURFACE_DARK = (43, 42, 39)
SURFACE_DARK_2 = (36, 35, 33)
BORDER_DARK = (62, 60, 55)
TEXT_DARK = (240, 238, 230)
MUTED_DARK = (166, 162, 153)

BG_LIGHT = (245, 245, 245)
SURFACE_LIGHT = (255, 255, 255)
BORDER_LIGHT = (224, 222, 216)
TEXT_LIGHT = (26, 25, 23)
MUTED_LIGHT = (107, 104, 96)

ACCENT = (0, 13, 255)
ACCENT_BRIGHT = (59, 70, 255)
ACCENT_SOFT_DARK = (36, 42, 92)
OK_COLOR = (74, 222, 128)
OK_BG_DARK = (27, 66, 44)
OK_TEXT_LIGHT = (21, 115, 71)
OK_BG_LIGHT = (226, 244, 233)
HIGHLIGHT_TEXT = (255, 51, 133)
HIGHLIGHT_BG = (66, 27, 45)
WARN_TEXT = (250, 204, 21)
WARN_BG = (66, 56, 22)
WHITE = (255, 255, 255)


def load_font(path: str, size: int, weight: int = 400) -> ImageFont.FreeTypeFont:
    font = ImageFont.truetype(path, size)
    try:
        axes = font.get_variation_axes()
        if axes:
            clamped = max(axes[0]["minimum"], min(min(weight, 600), axes[0]["maximum"]))
            font.set_variation_by_axes([clamped])
    except Exception:
        pass
    return font


def validate_manifest() -> dict:
    manifest_path = EXT_DIR / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    assert manifest.get("manifest_version") == 3, "manifest_version debe ser 3"
    assert len(manifest.get("name", "")) <= 45, "name supera 45 caracteres"
    assert len(manifest.get("description", "")) <= 132, "description supera 132 caracteres"
    for hp in manifest.get("host_permissions", []):
        assert "localhost" not in hp and "127.0.0.1" not in hp and "<all_urls>" not in hp, f"host_permission inválido: {hp}"
    for size in ("16", "32", "48", "128"):
        icon_rel = manifest.get("icons", {}).get(size, "")
        assert icon_rel and (EXT_DIR / icon_rel).exists(), f"Falta icono {size}"
    return manifest


def build_zip(version: str) -> Path:
    DIST_DIR.mkdir(parents=True, exist_ok=True)
    zip_path = DIST_DIR / f"submitt-cws-v{version}.zip"
    if zip_path.exists():
        zip_path.unlink()

    excluded_suffixes = (":Zone.Identifier", ".map", ".DS_Store")
    file_count = 0

    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for root, dirs, files in os.walk(EXT_DIR):
            dirs[:] = sorted(d for d in dirs if not d.startswith("."))
            for fname in sorted(files):
                if fname.startswith(".") or fname.endswith(excluded_suffixes):
                    continue
                full_path = Path(root) / fname
                rel_path = full_path.relative_to(EXT_DIR)
                zf.write(full_path, rel_path.as_posix())
                file_count += 1

    print(f"ZIP generado: {zip_path} ({file_count} archivos, {zip_path.stat().st_size // 1024} KB)")
    return zip_path


def paste_rgba(base: Image.Image, overlay_path: Path, xy: tuple[int, int], target_h: int | None = None, target_w: int | None = None) -> None:
    ov = Image.open(overlay_path).convert("RGBA")
    if target_h is not None:
        w = max(1, round(ov.width * (target_h / ov.height)))
        ov = ov.resize((w, target_h), Image.Resampling.LANCZOS)
    elif target_w is not None:
        h = max(1, round(ov.height * (target_w / ov.width)))
        ov = ov.resize((target_w, h), Image.Resampling.LANCZOS)
    base.paste(ov, xy, ov)


def draw_pill(draw: ImageDraw.ImageDraw, xy: tuple[int, int], text: str, font: ImageFont.FreeTypeFont, bg: tuple[int, int, int], fg: tuple[int, int, int], pad_x: int = 12, pad_y: int = 6) -> tuple[int, int]:
    bbox = draw.textbbox((0, 0), text, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    x, y = xy
    w, h = tw + pad_x * 2, th + pad_y * 2
    draw.rounded_rectangle([x, y, x + w, y + h], radius=h // 2, fill=bg)
    draw.text((x + pad_x, y + pad_y - 1), text, font=font, fill=fg)
    return w, h


def draw_chrome_frame(img: Image.Image, draw: ImageDraw.ImageDraw, url_text: str, headline: str, subline: str) -> tuple[int, int, int, int]:
    f_head = load_font(FONT_DISPLAY, 32, 600)
    f_sub = load_font(FONT_SANS, 16, 400)
    f_mono = load_font(FONT_SANS, 13, 500)

    draw.text((56, 34), headline, font=f_head, fill=TEXT_DARK)
    draw.text((56, 76), subline, font=f_sub, fill=MUTED_DARK)

    # Ventana de navegador Chrome
    win_x1, win_y1, win_x2, win_y2 = 56, 118, 1224, 756
    draw.rounded_rectangle([win_x1, win_y1, win_x2, win_y2], radius=16, fill=SURFACE_DARK, outline=BORDER_DARK, width=2)
    draw.rounded_rectangle([win_x1, win_y1, win_x2, win_y1 + 44], radius=16, fill=SURFACE_DARK_2)
    draw.rectangle([win_x1, win_y1 + 24, win_x2, win_y1 + 44], fill=SURFACE_DARK_2)
    draw.line([win_x1, win_y1 + 44, win_x2, win_y1 + 44], fill=BORDER_DARK, width=1)

    for idx, col in enumerate(((92, 90, 84), (92, 90, 84), (92, 90, 84))):
        cx = win_x1 + 22 + idx * 18
        cy = win_y1 + 22
        draw.ellipse([cx - 5, cy - 5, cx + 5, cy + 5], fill=col)

    draw.rounded_rectangle([win_x1 + 88, win_y1 + 9, win_x1 + 640, win_y1 + 35], radius=6, fill=BG_DARK, outline=BORDER_DARK)
    draw.text((win_x1 + 102, win_y1 + 14), url_text, font=f_mono, fill=MUTED_DARK)

    return win_x1, win_y1 + 45, win_x2, win_y2


def generate_small_promo() -> None:
    img = Image.new("RGB", (440, 280), BG_DARK)
    draw = ImageDraw.Draw(img)

    # Marco sutil y brillo suave en esquina superior
    draw.rounded_rectangle([14, 14, 426, 266], radius=18, fill=SURFACE_DARK, outline=BORDER_DARK, width=2)
    paste_rgba(img, EXT_DIR / "icons" / "LogoSubmittWhite.png", (38, 36), target_h=28)

    f_h = load_font(FONT_DISPLAY, 27, 600)
    f_sub = load_font(FONT_SANS, 14, 400)
    f_pill = load_font(FONT_SANS, 12, 600)

    draw.text((38, 86), "Postula sin llenar", font=f_h, fill=TEXT_DARK)
    draw.text((38, 118), "cada aviso a mano", font=f_h, fill=TEXT_DARK)
    draw.text((38, 162), "Computrabajo y Bumeran · Desde tu CV en PDF", font=f_sub, fill=MUTED_DARK)

    draw_pill(draw, (38, 206), "Filtro salarial", f_pill, ACCENT_SOFT_DARK, TEXT_DARK)
    draw_pill(draw, (158, 206), "Modo lote", f_pill, OK_BG_DARK, OK_COLOR)
    draw_pill(draw, (260, 206), "Piloto PC", f_pill, BORDER_DARK, TEXT_DARK)

    out = ASSETS_DIR / "promo-small-440x280.png"
    img.save(out, format="PNG")


def generate_wide_banner(width: int, height: int, out_path: Path) -> None:
    img = Image.new("RGB", (width, height), BG_DARK)
    draw = ImageDraw.Draw(img)

    compact = width < 1300
    pad_x = 64 if compact else 76
    panel_w = 460 if compact else 514
    y_off = (height - 560) // 2

    paste_rgba(img, EXT_DIR / "icons" / "LogoSubmittWhite.png", (pad_x, 68 + y_off), target_h=34)

    f_h = load_font(FONT_DISPLAY, 44 if compact else 52, 600)
    f_sub = load_font(FONT_SANS, 18 if compact else 21, 400)
    f_btn = load_font(FONT_SANS, 16, 600)
    f_m = load_font(FONT_SANS, 14, 500)
    f_card_t = load_font(FONT_SANS, 18, 600)

    draw.text((pad_x, 134 + y_off), "Postula en Computrabajo y", font=f_h, fill=TEXT_DARK)
    draw.text((pad_x, 188 + y_off), "Bumeran con tu CV en PDF", font=f_h, fill=TEXT_DARK)
    draw.text((pad_x, 266 + y_off), "Filtra ofertas por sueldo mínimo, responde formularios", font=f_sub, fill=MUTED_DARK)
    draw.text((pad_x, 296 + y_off), "y guarda todo lo que enviaste desde tu Chrome.", font=f_sub, fill=MUTED_DARK)

    draw.rounded_rectangle([pad_x, 366 + y_off, pad_x + 218, 414 + y_off], radius=10, fill=ACCENT_BRIGHT)
    draw.text((pad_x + 24, 380 + y_off), "5 envíos gratis al iniciar", font=f_btn, fill=WHITE)

    px1, py1, px2, py2 = width - pad_x - panel_w, 62 + y_off, width - pad_x, height - 62 - y_off
    draw.rounded_rectangle([px1, py1, px2, py2], radius=18, fill=SURFACE_DARK, outline=BORDER_DARK, width=2)
    draw.rounded_rectangle([px1 + 22, py1 + 22, px1 + 132, py1 + 50], radius=8, fill=WHITE)
    draw.text((px1 + 34, py1 + 28), "Computrabajo", font=load_font(FONT_SANS, 12, 600), fill=TEXT_LIGHT)
    draw_pill(draw, (px2 - 110, py1 + 22), "25 créd.", load_font(FONT_SANS, 12, 600), HIGHLIGHT_BG, HIGHLIGHT_TEXT)

    draw.rounded_rectangle([px1 + 22, py1 + 74, px2 - 22, py1 + 228], radius=12, fill=BG_DARK, outline=BORDER_DARK)
    draw.text((px1 + 40, py1 + 92), "Analista Comercial", font=f_card_t, fill=TEXT_DARK)
    draw.text((px1 + 40, py1 + 120), "Modalidad híbrida · Salario en rango", font=f_m, fill=MUTED_DARK)
    draw_pill(draw, (px2 - 122, py1 + 90), "92% match", load_font(FONT_SANS, 13, 600), OK_BG_DARK, OK_COLOR)
    draw.text((px1 + 40, py1 + 162), "Pretensión salarial: Completada con tu filtro", font=f_m, fill=TEXT_DARK)
    draw.text((px1 + 40, py1 + 188), "Experiencia y disponibilidad: Listas desde PDF", font=f_m, fill=OK_COLOR)

    btn_mid = px1 + (px2 - px1) // 2 - 78
    draw.rounded_rectangle([px1 + 22, py1 + 250, px2 - 22, py1 + 300], radius=10, fill=ACCENT_BRIGHT)
    draw.text((btn_mid, py1 + 265), "Postular a este aviso", font=f_btn, fill=WHITE)

    draw.rounded_rectangle([px1 + 22, py1 + 322, px2 - 22, py2 - 22], radius=12, fill=BG_DARK, outline=BORDER_DARK)
    draw.text((px1 + 40, py1 + 340), "Piloto programado", font=f_card_t, fill=TEXT_DARK)
    draw.text((px1 + 40, py1 + 370), "2 búsquedas filtradas · Cada 6 h · Tope 10 al día", font=f_m, fill=MUTED_DARK)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    img.save(out_path, format="PNG")


def generate_marquee_promo() -> None:
    generate_wide_banner(1400, 560, ASSETS_DIR / "promo-marquee-1400x560.png")


def generate_og_banner() -> None:
    generate_wide_banner(1200, 630, ROOT / "public" / "og-submitt.png")


def generate_screenshot_1() -> None:
    img = Image.new("RGB", (1280, 800), BG_DARK)
    draw = ImageDraw.Draw(img)
    x1, y1, x2, y2 = draw_chrome_frame(
        img,
        draw,
        "https://computrabajo.com/ofertas/analista-comercial",
        "Completa formularios en Computrabajo y Bumeran desde tu CV",
        "Submitt analiza la vacante abierta, calcula tu afinidad y responde usando tu PDF real"
    )

    split_x = 840
    draw.line([split_x, y1, split_x, y2], fill=BORDER_DARK, width=2)

    # Portal izquierdo
    f_tag = load_font(FONT_SANS, 13, 600)
    f_title = load_font(FONT_SANS, 24, 600)
    f_body = load_font(FONT_SANS, 15, 400)
    f_lbl = load_font(FONT_SANS, 13, 500)
    f_val = load_font(FONT_SANS, 15, 500)

    draw.text((x1 + 36, y1 + 32), "Computrabajo · Oferta activa", font=f_tag, fill=ACCENT_BRIGHT)
    draw.text((x1 + 36, y1 + 58), "Analista Comercial Senior", font=f_title, fill=TEXT_DARK)
    draw.text((x1 + 36, y1 + 94), "Jornada completa · Híbrido · Salario dentro de tu rango", font=f_body, fill=MUTED_DARK)

    fields = [
        ("Pretensión salarial mensual", "Según tu sueldo mínimo configurado"),
        ("Disponibilidad de incorporación", "Inmediata"),
        ("Años de experiencia en el puesto", "4 años comprobados (desde tu CV en PDF)")
    ]
    fy = y1 + 146
    for q, a in fields:
        draw.text((x1 + 36, fy), q, font=f_lbl, fill=MUTED_DARK)
        draw.rounded_rectangle([x1 + 36, fy + 24, split_x - 36, fy + 68], radius=9, fill=BG_DARK, outline=BORDER_DARK)
        draw.text((x1 + 52, fy + 37), a, font=f_val, fill=TEXT_DARK)
        draw_pill(draw, (split_x - 122, fy + 32), "Listo", load_font(FONT_SANS, 11, 600), OK_BG_DARK, OK_COLOR)
        fy += 92

    # Sidepanel derecho
    px1, px2 = split_x + 20, x2 - 20
    paste_rgba(img, EXT_DIR / "icons" / "LogoSubmittWhite.png", (px1, y1 + 22), target_h=22)
    draw_pill(draw, (px2 - 86, y1 + 18), "25 créd.", load_font(FONT_SANS, 12, 600), HIGHLIGHT_BG, HIGHLIGHT_TEXT)
    draw.line([split_x, y1 + 58, x2, y1 + 58], fill=BORDER_DARK, width=1)

    draw.rounded_rectangle([px1, y1 + 78, px2, y1 + 296], radius=12, fill=BG_DARK, outline=BORDER_DARK)
    draw.text((px1 + 16, y1 + 96), "Aviso seleccionado", font=f_lbl, fill=MUTED_DARK)
    draw.text((px1 + 16, y1 + 118), "Analista Comercial", font=load_font(FONT_SANS, 17, 600), fill=TEXT_DARK)
    draw_pill(draw, (px2 - 90, y1 + 94), "89%", load_font(FONT_SANS, 14, 600), OK_BG_DARK, OK_COLOR)
    draw.text((px1 + 16, y1 + 154), "Preguntas completadas sin inventar.", font=f_lbl, fill=MUTED_DARK)
    draw.text((px1 + 16, y1 + 178), "[x] Revisar antes de enviar", font=f_lbl, fill=TEXT_DARK)

    draw.rounded_rectangle([px1 + 16, y1 + 222, px2 - 16, y1 + 270], radius=9, fill=ACCENT_BRIGHT)
    draw.text((px1 + 78, y1 + 237), "Postular a este aviso", font=load_font(FONT_SANS, 14, 600), fill=WHITE)

    draw.rounded_rectangle([px1, y1 + 318, px2, y1 + 410], radius=12, fill=BG_DARK, outline=BORDER_DARK)
    draw.text((px1 + 16, y1 + 334), "Si falta algún dato nuevo, Submitt", font=f_lbl, fill=TEXT_DARK)
    draw.text((px1 + 16, y1 + 356), "se detiene, te pregunta y recuerda", font=f_lbl, fill=MUTED_DARK)
    draw.text((px1 + 16, y1 + 378), "tu respuesta para próximos avisos.", font=f_lbl, fill=MUTED_DARK)

    img.save(ASSETS_DIR / "screenshot-1-asistente-1280x800.png", format="PNG")


def generate_screenshot_2() -> None:
    img = Image.new("RGB", (1280, 800), BG_DARK)
    draw = ImageDraw.Draw(img)
    x1, y1, x2, y2 = draw_chrome_frame(
        img,
        draw,
        "https://bumeran.com.pe/empleos-administracion.html",
        "Filtra toda una página de resultados antes de abrir cada oferta",
        "Omite avisos debajo de tu salario mínimo o con palabras excluidas sin gastar créditos"
    )

    split_x = 840
    draw.line([split_x, y1, split_x, y2], fill=BORDER_DARK, width=2)

    f_t = load_font(FONT_SANS, 17, 600)
    f_s = load_font(FONT_SANS, 13, 400)
    f_b = load_font(FONT_SANS, 12, 600)

    offers = [
        ("Coordinador(a) Administrativo", "Bumeran · Jornada completa · En rango salarial", "92% apto", True),
        ("Analista de Operaciones", "Bumeran · Modalidad híbrida · Salario publicado", "87% apto", True),
        ("Practicante de Administración", "Excluido automáticamente por palabra clave (prácticas)", "Omitido", False),
        ("Asistente Junior", "Omitido por sueldo debajo de tu mínimo configurado", "Omitido", False)
    ]

    oy = y1 + 28
    for title, sub, badge, ok in offers:
        bg_card = BG_DARK if ok else SURFACE_DARK_2
        draw.rounded_rectangle([x1 + 32, oy, split_x - 32, oy + 114], radius=12, fill=bg_card, outline=BORDER_DARK)
        draw.text((x1 + 52, oy + 22), title, font=f_t, fill=TEXT_DARK if ok else MUTED_DARK)
        draw.text((x1 + 52, oy + 52), sub, font=f_s, fill=MUTED_DARK)
        draw_pill(
            draw,
            (split_x - 150, oy + 22),
            badge,
            f_b,
            OK_BG_DARK if ok else BORDER_DARK,
            OK_COLOR if ok else MUTED_DARK
        )
        oy += 134

    px1, px2 = split_x + 20, x2 - 20
    paste_rgba(img, EXT_DIR / "icons" / "LogoSubmittWhite.png", (px1, y1 + 22), target_h=22)
    draw_pill(draw, (px2 - 86, y1 + 18), "22 créd.", f_b, HIGHLIGHT_BG, HIGHLIGHT_TEXT)
    draw.line([split_x, y1 + 58, x2, y1 + 58], fill=BORDER_DARK, width=1)

    draw.rounded_rectangle([px1, y1 + 78, px2, y1 + 258], radius=12, fill=BG_DARK, outline=BORDER_DARK)
    draw.text((px1 + 16, y1 + 96), "En esta página", font=f_b, fill=MUTED_DARK)
    draw.text((px1 + 16, y1 + 120), "14 avisos detectados", font=f_t, fill=TEXT_DARK)
    draw.text((px1 + 16, y1 + 150), "9 cumplen sueldo y filtros", font=f_s, fill=OK_COLOR)
    draw.text((px1 + 16, y1 + 172), "5 omitidos sin gastar saldo", font=f_s, fill=MUTED_DARK)
    draw.rounded_rectangle([px1 + 16, y1 + 202, px2 - 16, y1 + 244], radius=9, fill=ACCENT_BRIGHT)
    draw.text((px1 + 94, y1 + 214), "Postular en lote", font=load_font(FONT_SANS, 14, 600), fill=WHITE)

    draw.rounded_rectangle([px1, y1 + 278, px2, y1 + 430], radius=12, fill=BG_DARK, outline=BORDER_DARK)
    draw.text((px1 + 16, y1 + 296), "Control anti-bloqueos", font=f_b, fill=TEXT_DARK)
    draw.text((px1 + 16, y1 + 324), "• Pausa entre postulaciones", font=f_s, fill=MUTED_DARK)
    draw.text((px1 + 16, y1 + 350), "• Frena si salta un CAPTCHA", font=f_s, fill=MUTED_DARK)
    draw.text((px1 + 16, y1 + 376), "• Reembolso si el aviso cerró", font=f_s, fill=MUTED_DARK)

    img.save(ASSETS_DIR / "screenshot-2-filtros-1280x800.png", format="PNG")


def generate_screenshot_3() -> None:
    img = Image.new("RGB", (1280, 800), BG_DARK)
    draw = ImageDraw.Draw(img)
    x1, y1, x2, y2 = draw_chrome_frame(
        img,
        draw,
        "chrome-extension://submitt/sidepanel.html",
        "Piloto programado y filtros personalizados en tu panel lateral",
        "Guarda hasta 10 búsquedas filtradas y ajusta tu sueldo mínimo, inclusiones y respuestas"
    )

    f_t = load_font(FONT_SANS, 18, 600)
    f_l = load_font(FONT_SANS, 13, 500)
    f_v = load_font(FONT_SANS, 14, 500)
    f_b = load_font(FONT_SANS, 12, 600)

    # Dos tarjetas grandes claras dentro del viewport
    lx1, lx2 = x1 + 48, 616
    rx1, rx2 = 656, x2 - 48

    draw.rounded_rectangle([lx1, y1 + 36, lx2, y2 - 36], radius=14, fill=BG_DARK, outline=BORDER_DARK)
    draw.text((lx1 + 24, y1 + 60), "Piloto programado en PC", font=f_t, fill=TEXT_DARK)
    draw_pill(draw, (lx2 - 110, y1 + 56), "Cada 6 h", f_b, OK_BG_DARK, OK_COLOR)
    draw.text((lx1 + 24, y1 + 92), "Búsquedas guardadas (Computrabajo y Bumeran)", font=f_l, fill=MUTED_DARK)

    urls = [
        "computrabajo.com/empleos?q=ventas-hibrido",
        "bumeran.com.pe/empleos-administracion.html"
    ]
    uy = y1 + 128
    for u in urls:
        draw.rounded_rectangle([lx1 + 24, uy, lx2 - 24, uy + 52], radius=8, fill=SURFACE_DARK, outline=BORDER_DARK)
        draw.text((lx1 + 40, uy + 18), u, font=f_v, fill=TEXT_DARK)
        uy += 68

    draw.text((lx1 + 24, uy + 16), "Meta diaria segura: 10 postulaciones", font=f_v, fill=TEXT_DARK)
    draw.text((lx1 + 24, uy + 44), "Última ronda: 7 enviadas · 2 omitidas por sueldo", font=f_l, fill=OK_COLOR)
    draw.rounded_rectangle([lx1 + 24, y2 - 108, lx2 - 24, y2 - 60], radius=9, fill=ACCENT_BRIGHT)
    draw.text((lx1 + 184, y2 - 93), "Ejecutar ahora", font=load_font(FONT_SANS, 15, 600), fill=WHITE)

    draw.rounded_rectangle([rx1, y1 + 36, rx2, y2 - 36], radius=14, fill=BG_DARK, outline=BORDER_DARK)
    draw.text((rx1 + 24, y1 + 60), "Perfil y filtros del CV", font=f_t, fill=TEXT_DARK)
    settings_fields = [
        ("Sueldo mínimo esperado", "Configurado en tu moneda local"),
        ("Incluir palabras", "analista, coordinador, remoto"),
        ("Excluir palabras", "prácticas, trainee, ad honorem"),
        ("Respuestas aprendidas", "Nivel de inglés: Intermedio · Disponibilidad: Inmediata")
    ]
    sy = y1 + 110
    for k, v in settings_fields:
        draw.text((rx1 + 24, sy), k, font=f_l, fill=MUTED_DARK)
        draw.rounded_rectangle([rx1 + 24, sy + 22, rx2 - 24, sy + 64], radius=8, fill=SURFACE_DARK, outline=BORDER_DARK)
        draw.text((rx1 + 38, sy + 35), v, font=f_v, fill=TEXT_DARK)
        sy += 82

    img.save(ASSETS_DIR / "screenshot-3-piloto-1280x800.png", format="PNG")


def generate_screenshot_4() -> None:
    img = Image.new("RGB", (1280, 800), BG_DARK)
    draw = ImageDraw.Draw(img)
    x1, y1, x2, y2 = draw_chrome_frame(
        img,
        draw,
        "https://submittcv.com/cuenta",
        "Historial de postulaciones y respuestas enviadas en Mi Cuenta",
        "Revisa qué sueldo pretendido y qué respuestas enviaste cuando te llamen a entrevista"
    )

    f_h = load_font(FONT_SANS, 22, 600)
    f_th = load_font(FONT_SANS, 13, 500)
    f_td = load_font(FONT_SANS, 14, 500)
    f_b = load_font(FONT_SANS, 12, 600)

    draw.text((x1 + 48, y1 + 34), "Postulaciones enviadas", font=f_h, fill=TEXT_DARK)

    headers = [(x1 + 48, "Fecha"), (x1 + 180, "Portal"), (x1 + 360, "Puesto y empresa"), (x1 + 780, "Match"), (x1 + 920, "Estado"), (x1 + 1060, "Respuestas")]
    for hx, label in headers:
        draw.text((hx, y1 + 88), label, font=f_th, fill=MUTED_DARK)
    draw.line([x1 + 48, y1 + 114, x2 - 48, y1 + 114], fill=BORDER_DARK, width=1)

    rows = [
        ("04 dic", "Computrabajo", "Analista Comercial · Corporación Andina", "92%", "Entrevista", "3 guardadas"),
        ("04 dic", "Bumeran", "Coordinador de Operaciones · Logística Sur", "88%", "Vista", "4 guardadas"),
        ("03 dic", "Computrabajo", "Soporte de Sistemas · Red Digital", "85%", "Enviada", "2 guardadas"),
        ("03 dic", "Bumeran", "Ejecutivo de Cuentas · Comercial Pacífico", "90%", "Enviada", "3 guardadas")
    ]

    ry = y1 + 134
    for date_txt, portal, role, match, status, ans in rows:
        draw.text((x1 + 48, ry + 14), date_txt, font=f_td, fill=MUTED_DARK)
        draw_pill(draw, (x1 + 180, ry + 8), portal, f_b, WHITE, TEXT_LIGHT, pad_x=10, pad_y=5)
        draw.text((x1 + 360, ry + 14), role, font=f_td, fill=TEXT_DARK)
        draw_pill(draw, (x1 + 780, ry + 8), match, f_b, OK_BG_DARK, OK_COLOR)
        is_good = status in ("Entrevista", "Vista")
        draw_pill(draw, (x1 + 920, ry + 8), status, f_b, OK_BG_DARK if is_good else BORDER_DARK, OK_COLOR if is_good else MUTED_DARK)
        draw.text((x1 + 1060, ry + 14), ans, font=f_td, fill=ACCENT_BRIGHT)
        draw.line([x1 + 48, ry + 62, x2 - 48, ry + 62], fill=BORDER_DARK, width=1)
        ry += 78

    img.save(ASSETS_DIR / "screenshot-4-historial-1280x800.png", format="PNG")


def main() -> None:
    manifest = validate_manifest()
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    build_zip(manifest["version"])
    generate_small_promo()
    generate_marquee_promo()
    generate_og_banner()
    generate_screenshot_1()
    generate_screenshot_2()
    generate_screenshot_3()
    generate_screenshot_4()
    print(f"Assets generados en: {ASSETS_DIR}")


if __name__ == "__main__":
    main()
