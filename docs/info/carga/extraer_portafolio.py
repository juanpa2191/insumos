"""Extrae el portafolio de insumos y el de medicamentos (.docx) a datos estructurados.

Herramienta de una sola vez para la carga inicial (docs/specs/SPEC_CATALOGO_PRODUCTOS.md, "Carga inicial
del portafolio"). Solo usa la biblioteca estándar de Python.

Uso, desde la raíz del repositorio:
    python docs/info/carga/extraer_portafolio.py

Genera en docs/info/carga/:
    productos.json      productos listos para server/scripts/importPortfolio.js
    revision.csv        una fila por producto con lo interpretado y las observaciones (abre en Excel)
    lotes.csv           lote y vencimiento de cada fila, para la carga del inventario (todavía no existe)

Reglas de interpretación (las decidió quien planificó la carga; se reportan en revision.csv):
    - Tipo, categoría y uso salen de la sección del documento, con excepciones por palabra clave.
    - Código: el del documento. Si se repite, se le agrega el sufijo de su sección; si sigue repetido,
      -2, -3…; una fila sin código recibe SC-<sección>-<n>.
    - Nombre: el texto antes del primer dato de marca, laboratorio, lote, vencimiento o registro.
    - Precio: los dígitos de la columna de precio; sin precio, el producto NO se carga.
    - Medicamento sin forma farmacéutica o sin vía reconocible: "SIN ESPECIFICAR", marcado para revisar.
"""
import csv
import json
import re
import sys
import unicodedata
import zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[3]
INFO = ROOT / "docs" / "info"
OUT = INFO / "carga"
W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"

SOURCES = [
    ("insumos", INFO / "LISTA DE PRECIOS PORTAFOLIO DE INSUMOS LINEA HOSPITALARIA. LISTA 4.docx"),
    ("medicamentos", INFO / "PORTAFOLIO DE MEDICAMENTO 2.docx"),
]

# Sección → (clave, tipo, categoría, uso, sufijo de código para desempatar)
SECTIONS = {
    "INSUMOS HOSPITALARIO": ("HOSP", "MEDICAL_SUPPLY", "HOSPITALARIO", "HUMAN", ""),
    "INSUMOS PARA VETERINARIA": ("IVET", "MEDICAL_SUPPLY", "INSUMOS VETERINARIOS", "VETERINARY", "-IVET"),
    "SUTURAS VETERINARIAS": ("SUT", "MEDICAL_SUPPLY", "SUTURAS VETERINARIAS", "VETERINARY", "-SUT"),
    "EQUIPOS MÉDICOS": ("EQ", "EQUIPMENT", "EQUIPOS MÉDICOS", "HUMAN", "-EQ"),
    "INSTRUMENTAL QUIRURGICO": ("INS", "INSTRUMENT", "INSTRUMENTAL QUIRÚRGICO", "HUMAN", "-INS"),
    "INSUMOS DE LABORATORIOS": ("LAB", "LAB_REAGENT", "LABORATORIO", "HUMAN", "-LAB"),
    "MEDICAMENTOS USO INTRAHOSPITALARIO": ("MED", "MEDICATION", "MEDICAMENTOS INTRAHOSPITALARIOS", "HUMAN", "-MED"),
    "ADMINISTRACION DE LIQUIDOS": ("LIQ", "MEDICATION", "ADMINISTRACIÓN DE LÍQUIDOS", "HUMAN", "-LIQ"),
    "MEDICAMENTOS USO VETERINARIO": ("MVET", "MEDICATION", "MEDICAMENTOS VETERINARIOS", "VETERINARY", "-MVET"),
    "PRUEBAS RÁPIDAS DE LABORATORIO": ("PR", "LAB_REAGENT", "PRUEBAS RÁPIDAS VETERINARIAS", "VETERINARY", "-PR"),
}

BRAND_ALIASES = {
    "GENERICO": "GENÉRICA", "GENERICA": "GENÉRICA", "GENÉRICO": "GENÉRICA",
    "MEDICAL SUPPLIES CORP": "MEDICAL SUPPLIES", "ZIBOJECTL": "ZIBOJECT", "ZIBPOJECT": "ZIBOJECT",
    "LLIFE CARE": "LIFE CARE", "GLUCOQUICK G30A": "GLUCOQUICK", "FRESENIUS-KABI": "FRESENIUS KABI", "FLEX II -GMD": "GMD",
    "INTERSORB PLUS X 5 LITROS": "INTERSORB PLUS", "UNITRAL L.A 15%": "UNITRAL L.A", "BUPIROP 0.5% SIMPLE": "BUPIROP",
    "MELOXIPROC 0.5%": "MELOXIPROC", "QUINOCALF 5%": "QUINOCALF", "PISCAINA 2%": "PISCAINA",
}
LAB_ALIASES = {
    "B/BRAUM": "B/BRAUN", "FARMIONI": "FARMIONNI", "LABOTORIO CORPAUL": "CORPAUL", "ADS": "ADS PHARMA",
    "PISA FARMACÉUTICA": "PISA", "CRF (REPREFARCO S": "REPREFARCO", "CRF (REPREFARCO S.A.S)": "REPREFARCO",
}

# Unidad de venta y unidad de contenido: palabra del documento → nombre en el catálogo de presentaciones.
SALE_UNITS = {
    "CAJA": "CAJA", "CAJAX": "CAJA", "FRASCO": "FRASCO", "FCO": "FRASCO", "POTE": "POTE", "BOLSA": "BOLSA",
    "PAQUETE": "PAQUETE", "CONTENEDOR": "CONTENEDOR", "AMPOLLA": "AMPOLLA", "VIAL": "VIAL", "TUBO": "TUBO",
    "GRADILLA": "GRADILLA", "ENVASE": "ENVASE", "SOBRE": "SOBRE", "EMPAQUE": "CAJA",
}
CONTENT_UNITS = {
    "UNIDADES": "UNIDAD", "UNIDAD": "UNIDAD", "UNID": "UNIDAD", "AMPOLLAS": "AMPOLLA", "AMPOLLETAS": "AMPOLLA",
    "AMPOLLA": "AMPOLLA", "AMP": "AMPOLLA", "PARES": "PAR", "CAPSULAS": "CÁPSULA", "CÁPSULAS": "CÁPSULA",
    "TABLETAS": "TABLETA", "VIALES": "VIAL", "TIRAS": "UNIDAD", "TIRILLAS": "UNIDAD", "CATETER": "UNIDAD",
    "CATÉTER": "UNIDAD", "SOBRE": "SOBRE", "ML": "ML", "CC": "ML", "LITROS": "LITRO", "LTS": "LITRO",
}

FORMS = [  # (patrón, forma farmacéutica) en orden de prioridad
    (r"POLVO", "POLVO PARA RECONSTITUIR"),
    (r"SUSPENSI[OÓ]N ORAL", "SUSPENSIÓN ORAL"),
    (r"SUSPENSI[OÓ]N ACUOSA", "SUSPENSIÓN INYECTABLE"),
    (r"C[AÁ]PSULAS? BLANDAS", "CÁPSULA BLANDA"),
    (r"C[AÁ]PSULAS", "CÁPSULA"),
    (r"TABLETAS", "TABLETA"),
    (r"JALEA", "JALEA"),
    (r"AEROSOL", "AEROSOL PARA INHALACIÓN"),
    (r"EMULSI[OÓ]N", "EMULSIÓN INYECTABLE"),
    (r"INHALA|NEBULIZ", "SOLUCIÓN PARA INHALACIÓN"),
    (r"ANTIS[EÉ]PTICA|USO EXTERNO", "SOLUCIÓN TÓPICA"),
    (r"INYECTABLE|INECTABLE|SOLUCI[OÓ]N INY|AMPOLL|VIAL|VIAFLEX|KAVIFLEX|KABIFLEX|BFS|AMPOULEPACK", "SOLUCIÓN INYECTABLE"),
]
ROUTES = [
    (r"\bI\.?\s?V\b|INTRAVENOS|INFUSI[OÓ]N|\bIV/|/IV\b", "INTRAVENOSA"),
    (r"\bI\.?\s?M\b|INTRAMUSCULAR|/IM\b|\bIM/", "INTRAMUSCULAR"),
    (r"\bS\.?\s?C\b|SUBCUT[AÁ]NEA|/SC\b", "SUBCUTÁNEA"),
    (r"V[IÍ]A ORAL|SUSPENSI[OÓ]N ORAL|C[AÁ]PSULAS|TABLETAS", "ORAL"),
    (r"INHALA|NEBULIZ|AEROSOL", "INHALATORIA"),
    (r"T[OÓ]PIC|URETRAL|USO EXTERNO|ANTIS[EÉ]PTICA", "TÓPICA"),
    (r"EPIDURAL", "EPIDURAL"),
    (r"INTRA-?ARTICULAR", "INTRAARTICULAR"),
    (r"INTRA-?D[EÉ]RMICA", "INTRADÉRMICA"),
    (r"OFT[AÁ]LM", "OFTÁLMICA"),
]
UNSPECIFIED = "SIN ESPECIFICAR"
COLD_CHAIN = re.compile(r"INSULINA|ERITROPOYETINA")
METADATA = re.compile(
    r"\b(MARCA|LABORATORIO|LAB\b|LAB\.|LOTE|LOT\b|VENCIMIENTO|VENCE|F\.?V\b|REG\b|REG\.|REGISTRO|INVIMA|CERTIFICADO|"
    r"AUTORIZACI[OÓ]N|REFERENCIA|REF\b|REF\.|C[OÓ]DIGO|MODELO|SERIAL)"
)


def norm(text):
    return re.sub(r"\s+", " ", (text or "").replace(" ", " ")).strip()


def strip_accents(text):
    return "".join(c for c in unicodedata.normalize("NFD", text) if unicodedata.category(c) != "Mn")


def cell_text(tc):
    return norm(" ".join("".join(t.text or "" for t in p.iter(W + "t")) for p in tc.iter(W + "p")))


def read_rows(path):
    """Filas de todas las tablas del documento, en orden, como listas de celdas."""
    root = ET.fromstring(zipfile.ZipFile(path).read("word/document.xml"))
    for tbl in root.iter(W + "tbl"):
        for tr in tbl.iter(W + "tr"):
            yield [cell_text(tc) for tc in tr.findall(W + "tc")]


def section_of(cells):
    joined = strip_accents(" ".join(cells)).upper()
    for title, info in SECTIONS.items():
        if strip_accents(title) in joined:
            return info
    return None


def price_of(text):
    digits = re.sub(r"[^\d]", "", text or "")
    return digits if digits else None


def first(pattern, text, group=1):
    match = re.search(pattern, text)
    return norm(match.group(group)).strip(" .,:;-") if match else None


def clean_value(value, aliases=None, limit=100):
    if not value:
        return None
    value = norm(value).strip(" .,:;|-").upper()
    value = re.sub(r"\s*\|.*$", "", value)
    value = (aliases or {}).get(value, value)
    return value[:limit] if value else None


def extract_brand(text):
    # El punto corta solo seguido de espacio o al final: "MELOXIPROC 0.5%" y "UNITRAL L.A" no se cortan.
    raw = first(
        r"\bMARCA[.:]?\s+([A-ZÁÉÍÓÚÑ0-9&/'%\-. ]+?)"
        r"(?=\s*(?:\.\s|\.$|[,|{(]|\bLOTE\b|\bLAB|\bREF|\bLISTA\b|\bCAJA\b|\bMODELO\b|\bSOLUCI|\bFRASCO\b|\bFCO\b|\bAMPOLLA\b|$))",
        text,
    )
    return clean_value(raw, BRAND_ALIASES)


def extract_lab(text):
    raw = first(r"(?<!DE )\b(?:LABORATORIO|LAB)[.:]?\s+([A-ZÁÉÍÓÚÑ0-9&/'\-,() ]+?)(?=\s*(?:[.|{]|\bLOTE\b|\bLOT\b|\bCAJA\b|\bUNIDAD\b|\bREF|$))", text)
    if raw and re.match(r"^(QUIMICOS|QUÍMICOS)\b", raw):
        raw = raw.split(",")[-1]
    return clean_value(raw, LAB_ALIASES)


def extract_registration(text):
    patterns = [
        r"(MEDICAMENTO VITAL[^.]*?(?:INVIMA)?\s*(?:N[O.]?\s*)?\d{8,})",
        r"((?:AUTORIZACI[OÓ]N|AUT\.?)\s+INVIMA\s*(?:N[O.]?\s*)?\d{6,}[^.]*?)(?=\.|$)",
        r"(REG(?:ISTRO)?\.?\s*ICA\s*(?:N[O.]?\s*)?[\dA-Z\-]+)",
        r"(\bICA\s+(?:N[O.]?\s*)?\d+-?[A-Z]{1,2})",
        r"(NSOC-[\dA-Z\-]+)",
        r"((?:CERT(?:IFICADO)?\.?|AUTORIZACION CERT)\s+INIVMA?\.?\s*N?\.?\s*[\d\-]+|CERTIFICADO INVIMA\s+[\d\-]+)",
        r"(\d{4,6}\s?(?:DM|M|MB|RD)\s?-?\s?\d+(?:-\d+)*(?:-R\d+)?)",
        r"(INVIMA\s+\d{6,}(?:\s+DE\s+\d{4})?)",
    ]
    for pattern in patterns:
        found = first(pattern, text)
        if found:
            # Un número de registro sin emisor (2024DM-0028356) es del INVIMA.
            if re.match(r"^\d{4,6}\s?(?:DM|M|MB|RD)", found):
                found = f"INVIMA {found}"
            return found[:100]
    if re.search(r"NO (?:REQUIERE|APLICA)[^.]*(?:REG|INVIMA)|REG(?:ISTRO)? SANITARIO NO APLICA|NO REGISTRO SANITARIO|SIN REGISTRO", text):
        return "NO REQUIERE"
    return None


def extract_reference(text):
    raw = first(r"\b(?:REFERENCIA|REF\.?|C[OÓ]DIGO(?:\s+FABRICANTE)?|MODELO)[.:]?\s+([A-Z0-9][A-Z0-9/\-. ]{1,40}?)(?=\s*(?:[.,|{\[]|\bLOTE\b|\bMARCA\b|$))", text)
    return clean_value(raw, limit=100)


def extract_lot_expiry(text):
    lot = first(r"\b(?:LOTE|LOT)(?:/SERIE)?[.:]?\s*(?:N\.?\s*)?([A-Z0-9][A-Z0-9/\-.—]{1,30})", text)
    expiry = first(r"\b(?:VENCIMIENTO|VENCE|VECNIMIENTO|VENCMIENTO|VENCIMEINTO|VEWNCIMIENTO|FECHA DE VENCIMIENTO|F\.?V\.?)[.:]?\s*([0-9A-Z./\- ]{4,20}?)(?=\s*(?:\.\s|\||REG|INVIMA|$|[A-Z]{4,}))", text)
    return lot, expiry


def extract_presentation(text):
    """Unidad de venta y contenido: 'CAJA X 100 UNIDADES' → (CAJA, 100, UNIDAD)."""
    upper = strip_accents(text).upper()
    match = re.search(
        r"\b(CAJA|CAJAX|FRASCO|FCO|POTE|BOLSA|PAQUETE|CONTENEDOR|AMPOLLA|VIAL|TUBO|GRADILLA|ENVASE|SOBRE|UNIDAD DE EMPAQUE|EMPAQUE)"
        r"(?:\s+SELLAD[OA])?\s*X\s*(\d{1,3}(?:\.\d{3})*|\d+)\s*(UNIDADES|UNIDAD|UNID|AMPOLLAS|AMPOLLETAS|AMP|PARES|CAPSULAS|TABLETAS|VIALES|TIRAS|TIRILLAS|SOBRE|ML|CC|LITROS|LTS)?\b",
        upper,
    )
    if not match:
        return "UNIDAD", None, None
    word = match.group(1).replace("UNIDAD DE EMPAQUE", "EMPAQUE")
    sale = SALE_UNITS.get(word, "CAJA")
    quantity = int(match.group(2).replace(".", ""))
    unit = CONTENT_UNITS.get(match.group(3) or "", None)
    if unit is None:
        unit = "AMPOLLA" if "AMPOLL" in upper else "UNIDAD"
    if sale in ("AMPOLLA", "VIAL") and unit in ("ML", "LITRO"):
        return sale, None, None
    return sale, quantity, unit


def extract_name(text):
    match = METADATA.search(text)
    head = text[: match.start()] if match else text
    head = norm(head).strip(" .,;:-|")
    if len(head) < 3:
        head = text
    if len(head) > 200:
        head = head[:200].rsplit(" ", 1)[0]
    return head


def extract_ingredients(name):
    """'ÁCIDO TRANEXÁMICO 500 MG/5 ML' → [(ÁCIDO TRANEXÁMICO, 500 MG/5 ML)]; combos con +; marca con (activo)."""
    base = name
    paren = re.search(r"\(([^()]*\d[^()]*)\)", name)
    if paren and not re.match(r"^\s*[\d.]", name):
        base = paren.group(1)
    base = re.split(r"\.\s|\{|\[", base)[0]
    parts = [p for p in re.split(r"\s\+\s|\s\+|\+\s", base) if p.strip()]
    result = []
    for part in parts[:20]:
        part = norm(part).strip(" .,;:-()")
        m = re.match(r"^(.*?[A-ZÁÉÍÓÚÑ)])\s*(\d[\d.,]*\s*(?:MG|GR?|MCG|U\.?I\.?|UI|ML|%|MEQ|MOSM|MILL).*)$", part)
        if m:
            result.append({"name": m.group(1).strip()[:150], "concentration": m.group(2).strip()[:100]})
        elif part:
            result.append({"name": part[:150], "concentration": None})
    return result


def classify(section, cells, text, registration):
    _key, ptype, category, usage, _suffix = section
    upper = text.upper()
    notes = []
    if re.search(r"VETERINARI|ICA\b", upper) or cells[0].upper().endswith("VET"):
        usage = "VETERINARY"
    if ptype == "MEDICAL_SUPPLY" and re.match(r"^(FORMOL|ALCOHOL INDUSTRIAL)", upper):
        ptype = "CHEMICAL"
        notes.append("tipo químico por el nombre")
    if ptype == "MEDICAL_SUPPLY" and re.match(r"^(FONENDOSCOPIO)", upper):
        ptype = "EQUIPMENT"
        notes.append("tipo equipo por el nombre")
    if ptype == "MEDICATION" and registration and re.search(r"\d{4}\s?DM", registration):
        ptype = "MEDICAL_SUPPLY"
        notes.append("registro DM: se carga como insumo, no como medicamento")
    return ptype, category, usage, notes


def flags_for(ptype, text):
    upper = strip_accents(text).upper()
    defaults = {
        "MEDICAL_SUPPLY": (True, True), "MEDICATION": (True, True), "EQUIPMENT": (False, False), "INSTRUMENT": (True, False),
        "LAB_REAGENT": (True, True), "CHEMICAL": (True, True), "SERVICE": (False, False),
    }
    tracks_lot, tracks_expiry = defaults[ptype]
    if re.search(r"NO (?:APLICA|REQUIERE|REQUIEREN)[^.]{0,20}LOTE", upper):
        tracks_lot, tracks_expiry = False, False
    if re.search(r"VENCIMIENTO\.?\s*NO (?:APLICA|REQUIERE)|NO REQUIERE VENCIMIENTO|NI VENCIMIENTO|NO REQUIERE LOTE NI VENCIMIENTO", upper):
        tracks_expiry = False
    sterile = bool(re.search(r"\bESTERIL", upper)) and not re.search(r"NO ESTERIL|NO ESTREIL", upper)
    return tracks_lot, tracks_lot and tracks_expiry, sterile


def main():
    products, review, lots = [], [], []
    seen_codes = {}
    no_code = {}
    for doc, path in SOURCES:
        section = None
        for cells in read_rows(path):
            if len(cells) == 1 or (len(cells) == 3 and cells[0].upper().startswith("ÍTEMS")):
                found = section_of(cells)
                if found:
                    section = found
                continue
            if len(cells) < 3 or section is None:
                continue
            # Una celda con '|' en el texto original deja la fila con 4 celdas: se unen las del medio.
            code_raw, text, price_raw = cells[0], norm(" ".join(cells[1:-1])), cells[-1]
            if len(text) < 25:
                continue
            key, _ptype, _cat, _usage, suffix = section
            upper = text.upper()
            registration = extract_registration(upper)
            ptype, category, usage, notes = classify(section, cells, upper, registration)
            code = re.sub(r"[^A-Z0-9 .\-/]", "", strip_accents(code_raw).upper()).strip(" .-")
            code = re.sub(r"-{2,}", "-", code)
            if not code:
                no_code[key] = no_code.get(key, 0) + 1
                code = f"SC-{key}-{no_code[key]}"
                notes.append("sin código en el documento")
            original = code
            if code in seen_codes and suffix and not code.endswith(suffix):
                code = f"{code}{suffix}"
            n = 2
            base = code
            while code in seen_codes:
                code = f"{base}-{n}"
                n += 1
            if code != original:
                notes.append(f"código {original} repetido → {code}")
            seen_codes[code] = True

            name = extract_name(upper)
            sale, quantity, unit = extract_presentation(upper)
            tracks_lot, tracks_expiry, sterile = flags_for(ptype, upper)
            price = price_of(price_raw)
            lot, expiry = extract_lot_expiry(upper)
            product = {
                "code": code[:30],
                "name": name,
                "description": text[:1000],
                "type": ptype,
                "category": category,
                "brand": extract_brand(upper),
                "laboratory": extract_lab(upper),
                "reference": extract_reference(upper),
                "sanitaryRegistration": registration,
                "usage": usage,
                "saleUnit": sale,
                "contentQuantity": quantity,
                "contentUnit": unit,
                "salePrice": price,
                "tracksLot": tracks_lot,
                "tracksExpiry": tracks_expiry,
                "isSterile": sterile,
                "coldChain": bool(COLD_CHAIN.search(upper)),
                "pharmaceuticalForm": None,
                "ingredients": [],
                "routes": [],
                "source": f"{doc} / {key} / {code_raw or '(sin código)'}",
            }
            if ptype == "MEDICATION":
                product["pharmaceuticalForm"] = next((f for p, f in FORMS if re.search(p, upper)), None)
                product["routes"] = sorted({r for p, r in ROUTES if re.search(p, upper)})
                product["ingredients"] = extract_ingredients(name)
                if section[0] == "LIQ" and not product["pharmaceuticalForm"]:
                    product["pharmaceuticalForm"] = "SOLUCIÓN INYECTABLE"
                if section[0] == "LIQ" and not product["routes"]:
                    product["routes"] = ["INTRAVENOSA"]
                    notes.append("vía intravenosa supuesta (administración de líquidos)")
                if not product["pharmaceuticalForm"]:
                    product["pharmaceuticalForm"] = UNSPECIFIED
                    notes.append("forma farmacéutica sin identificar")
                if not product["routes"]:
                    product["routes"] = [UNSPECIFIED]
                    notes.append("vía de administración sin identificar")
                if not product["ingredients"]:
                    product["ingredients"] = [{"name": name[:150], "concentration": None}]
                    notes.append("principio activo sin identificar")
            if product["coldChain"]:
                notes.append("cadena de frío por el nombre")
            if not price:
                notes.append("SIN PRECIO: no se carga")
            if not product["brand"] and not product["laboratory"]:
                notes.append("sin marca ni laboratorio")
            if not registration:
                notes.append("sin registro sanitario")
            if price and len(price) >= 5 and code.startswith("60-") and price.startswith("45"):
                notes.append("precio dudoso frente a los otros tamaños")
            product["notes"] = notes
            if price:
                products.append(product)
            review.append(product)
            if lot or expiry:
                lots.append({"code": product["code"], "lot": lot, "expiry": expiry, "source": product["source"]})

    # Domicilio: el usuario decidió que se cobra como un producto de tipo servicio.
    products.append({
        "code": "DOMICILIO", "name": "DOMICILIO ÁREA METROPOLITANA", "type": "SERVICE", "category": "SERVICIOS",
        "description": "ENTREGA RÁPIDA, URGENTE Y PRIORITARIA. DOMINICALES Y FESTIVOS. PRECIO EDITABLE EN CADA VENTA.",
        "brand": None, "laboratory": None, "reference": None, "sanitaryRegistration": None, "usage": "HUMAN",
        "saleUnit": "UNIDAD", "contentQuantity": None, "contentUnit": None, "salePrice": "7000",
        "tracksLot": False, "tracksExpiry": False, "isSterile": False, "coldChain": False,
        "pharmaceuticalForm": None, "ingredients": [], "routes": [], "source": "nota de los dos documentos",
        "notes": ["el portafolio de insumos dice $7.000 y el de medicamentos $8.000: se cargó $7.000"],
    })
    review.append(products[-1])

    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "productos.json").write_text(json.dumps(products, ensure_ascii=False, indent=2), encoding="utf-8")
    columns = ["code", "name", "type", "category", "usage", "brand", "laboratory", "reference", "sanitaryRegistration",
               "saleUnit", "contentQuantity", "contentUnit", "salePrice", "tracksLot", "tracksExpiry", "isSterile",
               "coldChain", "pharmaceuticalForm", "routes", "ingredients", "notes", "source", "description"]
    with open(OUT / "revision.csv", "w", encoding="utf-8-sig", newline="") as fh:
        writer = csv.writer(fh, delimiter=";")
        writer.writerow(columns)
        for p in review:
            row = dict(p)
            row["routes"] = ", ".join(p["routes"])
            row["ingredients"] = "; ".join(f"{i['name']} {i['concentration'] or ''}".strip() for i in p["ingredients"])
            row["notes"] = "; ".join(p["notes"])
            writer.writerow([row.get(c) if row.get(c) is not None else "" for c in columns])
    with open(OUT / "lotes.csv", "w", encoding="utf-8-sig", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=["code", "lot", "expiry", "source"], delimiter=";")
        writer.writeheader()
        writer.writerows(lots)

    skipped = [p for p in review if not p["salePrice"]]
    print(f"Filas leídas: {len(review) - 1}. Productos a cargar: {len(products)}. Sin precio (no se cargan): {len(skipped)}.")
    print(f"Con observaciones: {sum(1 for p in review if p['notes'])}. Lotes para el inventario: {len(lots)}.")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
