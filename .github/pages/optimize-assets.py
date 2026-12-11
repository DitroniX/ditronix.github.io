"""Reduce deployment-only brochure and documentation assets in the built site."""

from io import BytesIO
from pathlib import Path
import sys

from PIL import Image
import pymupdf


def pdf_content(document):
    return [
        (
            tuple(page.rect),
            page.get_text(),
            [{key: value for key, value in link.items() if key not in {"xref", "id"}}
             for link in page.get_links()],
        )
        for page in document
    ]


def optimize_pdf(file):
    with pymupdf.open(file) as source:
        expected = pdf_content(source)
        source.rewrite_images(dpi_threshold=340, dpi_target=300, quality=88)
        result = source.tobytes(garbage=4, deflate=True, use_objstms=1)
    with pymupdf.open(stream=result, filetype="pdf") as candidate:
        if pdf_content(candidate) != expected:
            raise ValueError("Optimized brochure changed its dimensions, text, or links")
    return result


def optimize_image(file):
    with Image.open(file) as image:
        if getattr(image, "is_animated", False) or max(image.size) <= 1800:
            return None
        output = BytesIO()
        options = {
            name: image.info[name] for name in ("icc_profile", "exif") if name in image.info
        }
        image.thumbnail((1800, 1800), Image.Resampling.LANCZOS)
        if image.format == "JPEG":
            options.update(quality=90, progressive=True)
        image.save(output, format=image.format, optimize=True, **options)
        return output.getvalue()


def main(site):
    before = after = changed = 0
    for file in (site / "projects").rglob("*"):
        if not file.is_file():
            continue
        original = file.stat().st_size
        before += original
        optimized = None
        if original >= 512 * 1024:
            suffix = file.suffix.lower()
            try:
                if suffix == ".pdf" and file.parent.name == "brochure":
                    optimized = optimize_pdf(file)
                elif suffix in {".png", ".jpg", ".jpeg"}:
                    optimized = optimize_image(file)
            except (OSError, RuntimeError, ValueError) as error:
                print(f"Keeping original {file}: {error}")
        if optimized and len(optimized) < original:
            file.write_bytes(optimized)
            changed += 1
            after += len(optimized)
        else:
            after += original
    print(f"Reduced {changed} project assets. Project size: {before / 2**20:.1f} MiB to {after / 2**20:.1f} MiB.")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
