#!/usr/bin/env python3
"""
Combine all .ts, .tsx, and .py files into a single text file.

Usage:
  python combine_sources.py --root . --out project-bundle.txt
"""

import os
import argparse

DEFAULT_EXCLUDES = {
    ".git", ".hg", ".svn", "__pycache__", ".mypy_cache", ".pytest_cache",
    "node_modules", "dist", "build", ".next", "out", "coverage",
    ".venv", "venv", ".idea", ".vscode"
}
DEFAULT_PATTERNS = (".ts", ".tsx", ".py")  # file extensions to include
MAX_BYTES = 2 * 1024 * 1024  # safety cap per file (2 MB)

def read_text_safely(path: str) -> str:
    # Try UTF-8 first, then fall back to latin-1 (never crash on encoding)
    for enc in ("utf-8", "utf-8-sig", "latin-1"):
        try:
            with open(path, "r", encoding=enc, errors="strict") as f:
                return f.read()
        except Exception:
            continue
    # last resort: replace errors
    with open(path, "r", encoding="utf-8", errors="replace") as f:
        return f.read()

def should_skip_dir(dirname: str, excludes: set) -> bool:
    return dirname in excludes

def collect_files(root: str, patterns=DEFAULT_PATTERNS, excludes=DEFAULT_EXCLUDES):
    files = []
    for dirpath, dirnames, filenames in os.walk(root):
        # prune excluded directories in-place for speed
        dirnames[:] = [d for d in dirnames if not should_skip_dir(d, excludes)]
        for fn in filenames:
            if fn.lower().endswith(patterns):
                full = os.path.join(dirpath, fn)
                try:
                    if os.path.getsize(full) > MAX_BYTES:
                        continue
                except OSError:
                    continue
                files.append(full)
    # stable order: by extension group, then path
    files.sort(key=lambda p: (os.path.splitext(p)[1], p))
    return files

def main():
    ap = argparse.ArgumentParser(description="Combine TS/TSX/PY files into one .txt")
    ap.add_argument("--root", default=".", help="Project root to scan (default: .)")
    ap.add_argument("--out", default="project-bundle.txt", help="Output text file")
    ap.add_argument("--no-numbers", action="store_true", help="Do not add line numbers")
    ap.add_argument("--extra-exclude", action="append", default=[],
                    help="Extra directory names to exclude (repeatable)")
    args = ap.parse_args()

    excludes = set(DEFAULT_EXCLUDES) | set(args.extra_exclude)
    files = collect_files(args.root, DEFAULT_PATTERNS, excludes)

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as out:
        out.write("# Combined source bundle\n")
        out.write(f"# Root: {os.path.abspath(args.root)}\n")
        out.write(f"# Files: {len(files)}\n\n")

        for path in files:
            rel = os.path.relpath(path, args.root)
            try:
                text = read_text_safely(path)
            except Exception as e:
                out.write(f"\n===== FILE: {rel} (ERROR reading: {e}) =====\n")
                continue

            lines = text.splitlines()
            out.write(f"\n===== FILE: {rel}  (lines: {len(lines)}) =====\n")
            if args.no_numbers:
                out.write(text + ("\n" if not text.endswith("\n") else ""))
            else:
                for i, line in enumerate(lines, 1):
                    out.write(f"{i:5d} | {line}\n")

    print(f"✅ Wrote {len(files)} files into: {args.out}")

if __name__ == "__main__":
    main()
