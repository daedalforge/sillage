#!/usr/bin/env python3
"""Génère la table CIQUAL embarquée par Sillage.

Sources officielles (Anses, Ciqual 2025) :
- le classeur des compositions nutritionnelles ;
- les noms français des aliments ;
- les noms des groupes d'aliments.
"""

from __future__ import annotations

import argparse
import re
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

ZENODO = "https://zenodo.org/api/records/17550133/files"
SOURCES = {
    "xlsx": f"{ZENODO}/Table%20Ciqual%202025_ENG_2025_11_03.xlsx/content",
    "alim": f"{ZENODO}/alim_2025_11_03.xml/content",
    "grp": f"{ZENODO}/alim_grp_2025_11_03.xml/content",
}
FILENAMES = {
    "xlsx": "Table Ciqual 2025_ENG_2025_11_03.xlsx",
    "alim": "alim_2025_11_03.xml",
    "grp": "alim_grp_2025_11_03.xml",
}
HEADER = [
    "source_id",
    "name",
    "group_name",
    "energy_kj",
    "energy_kcal",
    "water_g",
    "protein_g",
    "carbohydrate_g",
    "fat_g",
    "sugars_g",
    "fiber_g",
    "salt_g",
    "sodium_mg",
    "calcium_mg",
    "iron_mg",
    "magnesium_mg",
    "potassium_mg",
    "vitamin_c_mg",
    "vitamin_e_mg",
    "vitamin_d_ug",
]
NUTRIENTS = HEADER[3:]
SPREADSHEET_COLUMNS = {
    "energy_kj": "Energy, Regulation EU No 1169 2011 (kJ",
    "energy_kcal": "Energy, Regulation EU No 1169 2011 (kcal",
    "water_g": "Water (g 100g)",
    "protein_g": "Protein (g 100g)",
    "carbohydrate_g": "Carbohydrate (g 100g)",
    "fat_g": "Fat (g 100g)",
    "sugars_g": "Sugars (g 100g)",
    "fiber_g": "Fibres (g 100g)",
    "salt_g": "Salt (g 100g)",
    "sodium_mg": "Sodium (mg 100g)",
    "calcium_mg": "Calcium (mg 100g)",
    "iron_mg": "Iron (mg 100g)",
    "magnesium_mg": "Magnesium (mg 100g)",
    "potassium_mg": "Potassium (mg 100g)",
    "vitamin_c_mg": "Vitamin C (mg 100g)",
    "vitamin_e_mg": "Alpha-tocopherol (vitamine E)(mg 100g)",
    "vitamin_d_ug": "Vitamin D (µg 100g)",
}
NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
CELL_NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"


def download(cache_dir: Path) -> dict[str, Path]:
    cache_dir.mkdir(parents=True, exist_ok=True)
    paths: dict[str, Path] = {}
    for key, url in SOURCES.items():
        path = cache_dir / FILENAMES[key]
        if not path.exists():
            request = urllib.request.Request(
                url, headers={"User-Agent": "Sillage-generate-ciqual/1.0"}
            )
            with urllib.request.urlopen(request, timeout=120) as response:
                path.write_bytes(response.read())
        paths[key] = path
    return paths


def read_xlsx_rows(path: Path) -> list[dict[str, str]]:
    with zipfile.ZipFile(path) as archive:
        shared: list[str] = []
        root = ET.fromstring(archive.read("xl/sharedStrings.xml"))
        for item in root.findall("m:si", NS):
            shared.append("".join(node.text or "" for node in item.iter(CELL_NS + "t")))

        root = ET.fromstring(archive.read("xl/worksheets/sheet1.xml"))
        rows: list[dict[str, str]] = []
        for row in root.findall(".//m:row", NS):
            cells: dict[str, str] = {}
            for cell in row.findall("m:c", NS):
                column = "".join(ch for ch in (cell.get("r") or "") if ch.isalpha())
                kind = cell.get("t")
                value = cell.find("m:v", NS)
                text = ""
                if value is not None and value.text is not None:
                    text = value.text
                    if kind == "s":
                        text = shared[int(text)]
                elif kind == "inlineStr":
                    text = "".join(
                        node.text or "" for node in cell.iter(CELL_NS + "t")
                    )
                cells[column] = text
            rows.append(cells)
        return rows


def find_column(headers: dict[str, str], prefix: str) -> str:
    for column, header in headers.items():
        cleaned = (header or "").replace("\n", " ").strip()
        if cleaned.startswith(prefix):
            return column
    raise SystemExit(f"Colonne introuvable dans la table CIQUAL : {prefix}")


def parse_number(raw: str | None) -> str:
    if raw is None:
        return ""
    value = re.sub(r"\s+", "", raw).strip().replace("\u00a0", "")
    if value in ("", "-", "NA", "nd"):
        return ""
    if value.lower() == "traces":
        return "0"
    if value.startswith(("<", ">")):
        value = value[1:]
    value = value.replace(",", ".")
    match = re.match(r"^(\d+(?:\.\d+)?)", value)
    return match.group(1) if match else ""


def clean_text(value: str) -> str:
    return value.replace("\t", " ").replace("\r", " ").replace("\n", " ").strip()


def french_metadata(alim_path: Path, grp_path: Path) -> tuple[dict[str, tuple], dict[tuple, tuple]]:
    foods: dict[str, tuple] = {}
    alim_root = ET.parse(alim_path).getroot()
    for food in alim_root.findall("ALIM"):
        code = (food.findtext("alim_code") or "").strip()
        foods[code] = (
            (food.findtext("alim_nom_fr") or "").strip(),
            (food.findtext("alim_grp_code") or "").strip(),
            (food.findtext("alim_ssgrp_code") or "").strip(),
            (food.findtext("alim_ssssgrp_code") or "").strip(),
        )

    groups: dict[tuple, tuple] = {}
    grp_root = ET.parse(grp_path).getroot()
    for group in grp_root.findall("ALIM_GRP"):
        key = (
            (group.findtext("alim_grp_code") or "").strip(),
            (group.findtext("alim_ssgrp_code") or "").strip(),
            (group.findtext("alim_ssssgrp_code") or "").strip(),
        )
        groups[key] = (
            (group.findtext("alim_grp_nom_fr") or "").strip(),
            (group.findtext("alim_ssgrp_nom_fr") or "").strip(),
            (group.findtext("alim_ssssgrp_nom_fr") or "").strip(),
        )
    return foods, groups


def generate(paths: dict[str, Path], output: Path) -> int:
    rows = read_xlsx_rows(paths["xlsx"])
    headers = rows[0]
    columns = {key: find_column(headers, prefix) for key, prefix in SPREADSHEET_COLUMNS.items()}
    code_column = find_column(headers, "alim_code")
    english_name_column = find_column(headers, "alim_nom_eng")
    vitamin_e_fallback_column = find_column(headers, "Vitamin E (mg 100g)")
    vitamin_e_index = 3 + NUTRIENTS.index("vitamin_e_mg")
    foods, groups = french_metadata(paths["alim"], paths["grp"])

    lines = ["\t".join(HEADER)]
    for cells in rows[1:]:
        code = clean_text(cells.get(code_column, ""))
        if not code:
            continue
        name, group_code, subgroup_code, subsubgroup_code = foods.get(
            code, ("", "", "", "")
        )
        if not name:
            name = clean_text(cells.get(english_name_column, ""))
        if not name:
            continue
        group_names = groups.get((group_code, subgroup_code, subsubgroup_code), ("", "", ""))
        parts: list[str] = []
        for part in group_names:
            cleaned = clean_text(part)
            if cleaned and cleaned != "-" and cleaned not in parts:
                parts.append(cleaned)

        values = [code, clean_text(name), " › ".join(parts)]
        values.extend(parse_number(cells.get(columns[key])) for key in NUTRIENTS)
        if not values[vitamin_e_index]:
            values[vitamin_e_index] = parse_number(cells.get(vitamin_e_fallback_column))
        lines.append("\t".join(values).rstrip("\t"))

    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return len(lines) - 1


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--cache-dir",
        type=Path,
        default=Path(".preview-tools/ciqual"),
        help="Dossier des fichiers sources téléchargés.",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=Path("src-tauri/data/ciqual.tsv"),
        help="Fichier TSV généré.",
    )
    args = parser.parse_args()
    paths = download(args.cache_dir)
    count = generate(paths, args.output)
    print(f"{count} aliments écrits dans {args.output}")


if __name__ == "__main__":
    main()
