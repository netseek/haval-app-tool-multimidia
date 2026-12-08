# Origem dos dados

Dados © OpenStreetMap contributors. Os recortes de `osm-recuts.js` estão disponíveis sob [Open Database License 1.0 (ODbL)](https://opendatacommons.org/licenses/odbl/1-0/). Consulte os [créditos e as condições de utilização do OpenStreetMap](https://www.openstreetmap.org/copyright).

| Recorte | Nós OSM incluídos | Área de referência |
| --- | ---: | --- |
| Brasília (DF) | 275 | Distrito Federal |
| São Paulo | 888 | Município de São Paulo, código IBGE 3550308 |

Consulta original Overpass de nós `highway=speed_camera` no Brasil. Data da base original `2026-11-07T22:36:05Z`. SHA-256 do snapshot JSON bruto `acb5403069df620024533f35304eb65e2e359201eff9b3e4f8c78f6bf74e536e`.

O extrator seleciona os IDs de cada recorte, confere latitude e longitude com os nós do snapshot original e grava apenas ID, latitude, longitude, `maxspeed` e direção (`camera:direction` ou `direction`). Os campos ausentes ficam em branco. Não há correções pessoais, ligações derivadas com outras bases ou dados de passagem. O script `extract-osm.cjs` permite repetir a extração a partir do snapshot e dos recortes JSON originais.

Os arquivos originais de MapaRadar e SCDB são importações locais opcionais, sujeitos aos [termos do MapaRadar](https://www.maparadar.com/termos.html) e [termos do SCDB](https://www.scdb.info/en/terms_and_conditions/).
