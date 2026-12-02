# Comparador de cobertura de radares

Abra `index.html` diretamente no navegador. O mapa funciona offline e os dados não passam pela central ou por um servidor. O comparador não altera o cadastro de nenhuma base.

1. Selecione **Brasília (DF)** ou **São Paulo (município)**. O recorte do OpenStreetMap já vem carregado.
2. Para comparar com as demais bases, abra **Carregar arquivos de outras bases** e selecione os CSVs correspondentes ao recorte escolhido. Ao trocar de região, cada recorte mantém os arquivos carregados para ele enquanto a página estiver aberta.
3. Escolha a base de referência e o raio de 20, 30, 50 ou 100 m. Use **Grupo** para ver uma parte da referência no mapa.
4. Selecione um ponto no mapa ou na lista de cadastros da referência. O painel mostra coordenadas, limite, direção e a distância até o cadastro mais próximo de cada base carregada.

Para MapaRadar, acesse o [Fórum MapaRadar](https://forum.maparadar.com/), onde é possível [criar uma conta](https://forum.maparadar.com/ucp.php?mode=register), e use a página de [exportação da base](https://maparadar.com/#exportacao). Para SCDB, consulte os radares em [Busca de radares SCDB](https://www.scdb.info/en/suche/). Obtenha e recorte as bases conforme as condições de seus provedores.

Use arquivos que já contenham somente os cadastros do recorte ou carregue um GeoJSON com o limite geográfico. O limite é aplicado às importações atuais e futuras daquele recorte. Para reproduzir o recorte municipal de São Paulo, use o polígono do município de código IBGE 3550308. A ferramenta aceita cabeçalho com `latitude,longitude` ou `Y,X`, inclusive CSV e TXT de exportação iGO com campos separados por vírgula ou ponto e vírgula. Os campos `id`, `speed` ou `maxspeed` e `direction` são opcionais. Quando a exportação MapaRadar contém `TYPE`, a comparação usa os tipos 1 e 2. Uma importação substitui o arquivo anterior daquela base no recorte selecionado.

O comparador mede a distância de Haversine entre os pontos. Com três bases carregadas, a referência é dividida em quatro grupos disjuntos. Cada ponto pode ter vizinho nas duas outras bases, em somente uma delas ou em nenhuma. Mais de um ponto da referência pode ter o mesmo vizinho. Esse resultado indica proximidade geográfica e requer conferência para identificar o equipamento físico. O formato da direção permanece o publicado pela fonte, pois provedores podem usar convenções diferentes.

O [registro de procedência](SOURCES.md) descreve os recortes incluídos. Para executar os testes locais, use `node --test comparison.test.cjs` neste diretório.
