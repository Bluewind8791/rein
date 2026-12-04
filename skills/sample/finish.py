"""The file half of /rein:sample: turns build()'s kit-raw.css into the kit.

    python finish.py <work dir> <kit .css>

Each @font-face keeps one font, subset to woff2 and inlined: a text font to
ASCII and KS X 1001's Hangul (2,350), common symbols and jamo, an icon font
(its name holds "icon") whole, since its ligatures need every glyph. An image
of 40 KB or less is inlined once, as a custom property on the kit's roots,
and every rule that used it reads var(); a larger one becomes none. With a
shell (shell.html in the work dir), the slot cuts the inheritance from the
shell, as the iframe did. The last line is JSON: the fonts, images, what was
dropped and the kit's size.

Needs fontTools and brotli (pip install fonttools brotli).
"""
import base64, json, os, re, subprocess, sys

MAX_IMAGE = 40 * 1024
MIME = {"png": "image/png", "gif": "image/gif", "jpg": "image/jpeg", "jpeg": "image/jpeg", "svg": "image/svg+xml", "webp": "image/webp"}


def characters():
    """Printable ASCII and KS X 1001's Hangul (2,350), common symbols (rows 1-2) and jamo (row 4)."""
    chars = {chr(c) for c in range(0x20, 0x7F)}
    for b1 in [0xA1, 0xA2, 0xA4] + list(range(0xB0, 0xC9)):
        for b2 in range(0xA1, 0xFF):
            try:
                chars.add(bytes([b1, b2]).decode("euc-kr"))
            except UnicodeDecodeError:
                pass
    return "".join(sorted(chars))


def data_uri(path, mime):
    with open(path, "rb") as f:
        return f"data:{mime};base64," + base64.b64encode(f.read()).decode()


def main(work, out):
    css = open(os.path.join(work, "kit-raw.css"), encoding="utf-8").read()
    assets = {a["url"]: a for a in json.load(open(os.path.join(work, "assets.json"), encoding="utf-8")) if a.get("size")}
    text = os.path.join(work, "chars.txt")
    with open(text, "w", encoding="utf-8") as f:
        f.write(characters())
    stats = {"fonts": [], "images": 0, "image_bytes": 0, "dropped": []}

    def font_face(m):
        block = m.group(0)
        srcs = re.findall(r'url\("([^"]+)"\)', block)
        pick = None
        for ext in (".woff2", ".woff", ".ttf", ".otf"):
            pick = next((u for u in srcs if u.split("?")[0].lower().endswith(ext) and u in assets), None)
            if pick:
                break
        if not pick:
            if any(u.startswith("data:") for u in srcs):
                return block
            stats["dropped"].append("font " + (srcs[0].rsplit("/", 1)[-1] if srcs else block[:60]))
            return ""
        sub = assets[pick]["file"] + ".sub.woff2"
        keep = ["--glyphs=*", "--unicodes=*", "--layout-features=*"] if "icon" in pick.lower() else [f"--text-file={text}"]
        subprocess.run([sys.executable, "-m", "fontTools.subset", assets[pick]["file"], *keep,
                        "--flavor=woff2", "--no-hinting", "--desubroutinize", f"--output-file={sub}"],
                       check=True, capture_output=True)
        stats["fonts"].append([pick.rsplit("/", 1)[-1], os.path.getsize(sub)])
        return re.sub(r"src:[^;]*;", f'src: url("{data_uri(sub, "font/woff2")}") format("woff2");', block)

    css = re.sub(r"@font-face \{[^}]*\}", font_face, css)

    props = {}

    def prop(value, size):
        if value not in props:
            props[value] = f"--rein-img-{len(props)}"
            stats["images"] += 1
            stats["image_bytes"] += size
        return f"var({props[value]})"

    def remote(m):
        a = assets.get(m.group(1))
        if a and a["ext"] in MIME and a["size"] <= MAX_IMAGE:
            return prop(f'url("{data_uri(a["file"], MIME[a["ext"]])}")', a["size"])
        stats["dropped"].append(m.group(1).rsplit("/", 1)[-1])
        return "none"

    def inline(m):
        size = len(m.group(1)) * 3 // 4
        if size > MAX_IMAGE:
            stats["dropped"].append(f"inline image of {size} bytes")
            return "none"
        return prop(f'url("{m.group(1)}")', size)

    css = re.sub(r'url\("(https?:[^"]+)"\)', remote, css)
    css = re.sub(r'url\("(data:image/[^"]+)"\)', inline, css)

    shell = os.path.exists(os.path.join(work, "shell.html"))
    roots = ".shell-canvas, .canvas" if shell else ".canvas"
    head = f"{roots} {{ " + " ".join(f"{k}: {v};" for v, k in props.items()) + " }\n"
    if shell:
        head += "#rein-slot { all: initial; display: block; }\n"
    with open(out, "w", encoding="utf-8") as f:
        f.write(head + css)
    stats["kit_bytes"] = os.path.getsize(out)
    print(json.dumps(stats, ensure_ascii=False))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
