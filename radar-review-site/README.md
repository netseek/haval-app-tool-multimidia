# Revisão de radares do Impulse

1. Configure **Marcar ponto para revisão** em um gesto do volante. A ação registra a marcação localmente sem alterar os alertas.
2. Em **Recursos → Alerta de Radar → Configurar → Revisão de radares**, use **Exportar revisão** para salvar as marcações, o contexto e os cadastros de origem em um arquivo JSON.
3. Abra `index.html` e use **Importar registros** para carregar o pacote e, opcionalmente, logs de radar. Clique em um radar no mapa para inspecionar origem, direção, limite e coordenadas. Use os filtros para navegar pelos alertas e passagens disponíveis.
4. Selecione os alvos e adicione as alterações à fila. É possível desativar alertas em lote e alterar posição ou limite em um cadastro por vez. **Ver fila e correções** também exibe as correções já confirmadas na central quando um pacote recente for carregado por **Importar revisão da central**.
5. Use **Exportar lote**, confira o conteúdo do pacote e carregue-o na central com **Importar correções**. A central apresenta uma prévia e deixa pendentes os alvos ambíguos, ausentes ou alterados na base. Para atualizar o estado no mapa, importe um novo pacote exportado pela central.

O editor abre localmente por arquivo. Em HTTP ou HTTPS, a opção **Mapa OSM online** solicita ao OpenStreetMap os mosaicos da região exibida. Os pacotes são processados no navegador. Use apenas o exemplo sintético para experimentar as operações sem dados do veículo. O intercâmbio lê os formatos v1 e v2. Correções de limite são exportadas como v2.

Para testar o contrato do editor, execute `node --test radar-review-site/tests/core.test.cjs` da raiz do repositório.
