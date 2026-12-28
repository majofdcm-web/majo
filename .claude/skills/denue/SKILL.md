---
name: denue
description: Busca negocios en México con la API oficial del DENUE (INEGI). Usar cuando pidan competencia cercana, proveedores, prospectos o negocios por giro, nombre, zona o estado en México, o mencionen DENUE o INEGI.
---

# DENUE (INEGI)

Ejecuta `denue.py` (Python 3, sin dependencias) desde la raíz del repositorio:

```bash
# Negocios por giro o palabra alrededor de un punto (radio en metros, máximo 5000)
python3 .claude/skills/denue/denue.py cerca "cafeterias" 19.4326 -99.1332 --radio 1000

# Por estado (clave INEGI de 2 dígitos: 09 CDMX, 14 Jalisco, 19 Nuevo León; 00 = todo el país)
python3 .claude/skills/denue/denue.py estado "panaderia" 09 --desde 1 --hasta 50

# Por nombre o razón social
python3 .claude/skills/denue/denue.py nombre "la esperanza" 09
```

En `cerca` y `estado`, separa varias palabras con coma (`"cafe,postres"`); `"todos"` trae todos los giros.

Agrega `--json` para obtener todos los campos.

## Requisitos

- Variable de entorno `INEGI_TOKEN` (gratuita, se pide en la página de la API del DENUE). Nunca la pidas en el chat, la imprimas ni la guardes en el repositorio.
- Acceso de red a `www.inegi.org.mx`.

## Al responder

- Si no hay coordenadas del local, pídelas; no las inventes.
- Di que la fuente es el DENUE del INEGI. Puede incluir negocios cerrados u omitir los nuevos.
- En `estado` y `nombre`, si llegan tantos resultados como el rango pedido, puede haber más: pide el siguiente rango.
- Si falla, reporta el error; no completes con datos inventados.
