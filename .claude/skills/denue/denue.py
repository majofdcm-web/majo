#!/usr/bin/env python3
"""Consulta la API oficial del DENUE (INEGI). Requiere INEGI_TOKEN."""
import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from urllib.parse import quote

BASE = "https://www.inegi.org.mx/app/api/denue/v1/consulta"


def build_path(a):
    texto = quote(a.texto, safe="")
    if a.modo == "cerca":
        return f"Buscar/{texto}/{a.lat},{a.lon}/{a.radio}"
    metodo = "BuscarEntidad" if a.modo == "estado" else "Nombre"
    return f"{metodo}/{texto}/{a.entidad}/{a.desde}/{a.hasta}"


def parse_args(argv=None):
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="modo", required=True)
    c = sub.add_parser("cerca")
    c.add_argument("texto")
    c.add_argument("lat", type=float)
    c.add_argument("lon", type=float)
    c.add_argument("--radio", type=int, default=1000)
    for modo in ("estado", "nombre"):
        s = sub.add_parser(modo)
        s.add_argument("texto")
        s.add_argument("entidad", choices=[f"{i:02d}" for i in range(33)], metavar="entidad")
        s.add_argument("--desde", type=int, default=1)
        s.add_argument("--hasta", type=int, default=50)
    for s in sub.choices.values():
        s.add_argument("--json", action="store_true")
    a = p.parse_args(argv)
    if a.modo == "cerca" and not 1 <= a.radio <= 5000:
        p.error("--radio debe estar entre 1 y 5000 metros")
    if a.modo != "cerca" and not 1 <= a.desde <= a.hasta:
        p.error("se requiere 1 <= --desde <= --hasta")
    return a


def main():
    a = parse_args()
    token = os.environ.get("INEGI_TOKEN", "").strip()
    if not token:
        sys.exit("Falta la variable de entorno INEGI_TOKEN.")
    # El token va en la URL: los errores nunca deben mostrarla.
    url = f"{BASE}/{build_path(a)}/{quote(token, safe='')}"
    try:
        with urllib.request.urlopen(url, timeout=60) as r:
            cuerpo = r.read().decode("utf-8-sig")
    except urllib.error.HTTPError as e:
        sys.exit(f"El DENUE respondió HTTP {e.code} (token inválido, consulta sin resultados o servicio caído).")
    except (urllib.error.URLError, TimeoutError) as e:
        sys.exit(f"No se pudo conectar con el DENUE: {getattr(e, 'reason', e)}")
    try:
        datos = json.loads(cuerpo)
    except json.JSONDecodeError:
        sys.exit("El DENUE no devolvió JSON válido; revisa que INEGI_TOKEN sea correcto.")
    if not isinstance(datos, list) or not all(isinstance(d, dict) for d in datos):
        sys.exit("Respuesta inesperada del DENUE: " + str(datos).replace(token, "***")[:300])
    if a.json:
        print(json.dumps(datos, ensure_ascii=False, indent=2))
        return
    print(f"{len(datos)} resultados")
    for d in datos:
        v = lambda k: str(d.get(k) or "").strip()
        calle = " ".join(filter(None, (v("Tipo_vialidad"), v("Calle"), v("Num_Exterior"))))
        partes = [v("Nombre"), v("Clase_actividad"), v("Estrato"), calle, v("Colonia"), v("Ubicacion"), v("Telefono")]
        print("- " + " | ".join(filter(None, partes)))


if __name__ == "__main__":
    main()
