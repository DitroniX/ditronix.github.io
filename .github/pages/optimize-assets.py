"""Reduce deployment-only brochure and documentation assets in the built site."""

from hashlib import file_digest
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


def optimizer_for(file, size):
    if size < 512 * 1024:
        return None
    if file.suffix.lower() in {".png", ".jpg", ".jpeg"}:
        return optimize_image
    if file.suffix.lower() == ".pdf" and file.parent.name == "brochure":
        return optimize_pdf
    return None


def cache_path(cache, file, optimizer):
    with file.open("rb") as source:
        digest = file_digest(source, "sha256").hexdigest()
    return cache / f"{optimizer.__name__}-{digest}"


def main(site, cache=None):
    before = after = changed = reused = processed = 0
    active_cache_paths = set()
    if cache is not None:
        cache.mkdir(parents=True, exist_ok=True)
    for file in (site / "projects").rglob("*"):
        if not file.is_file():
            continue
        original = file.stat().st_size
        before += original
        optimizer = optimizer_for(file, original)
        optimized = None
        if optimizer is not None:
            entry = cache_path(cache, file, optimizer) if cache is not None else None
            if entry is not None:
                active_cache_paths.add(entry)
            if entry is not None and entry.is_file():
                optimized = entry.read_bytes()
                reused += 1
            else:
                processed += 1
                try:
                    optimized = optimizer(file)
                except (OSError, RuntimeError, ValueError) as error:
                    print(f"Keeping original {file}: {error}")
                else:
                    if entry is not None:
                        # An empty entry records a successful check with no size reduction.
                        entry.write_bytes(optimized if optimized and len(optimized) < original else b"")
        if optimized and len(optimized) < original:
            file.write_bytes(optimized)
            changed += 1
            after += len(optimized)
        else:
            after += original
    if cache is not None:
        for prefix in ("optimize_pdf-", "optimize_image-"):
            for entry in cache.glob(prefix + "[0-9a-f]" * 64):
                if entry.is_file() and entry not in active_cache_paths:
                    entry.unlink()
    print(f"Reused {reused} cached assets and processed {processed} assets.")
    print(f"Reduced {changed} project assets. Project size: {before / 2**20:.1f} MiB to {after / 2**20:.1f} MiB.")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv) > 2 else None)
