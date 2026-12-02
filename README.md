# AlencCeverj — Orçamentos

Programa de PC para montar orçamentos da loja. Os **produtos e preços ficam aqui no GitHub**,
na pasta `data/`. O programa confere essa pasta sozinho e guarda uma cópia no computador
para continuar funcionando **sem internet**.

## Como está organizado

```
AlencCeverj/
├─ data/
│  ├─ produtos_e_precos.json   ← o catálogo (é aqui que os preços mudam)
│  └─ versao.json              ← "impressão digital" do catálogo (o GitHub Actions atualiza sozinho)
├─ programa/                   ← o programa (Electron)
│  ├─ main.js                  ← abre a janela, salva orçamentos e PDFs
│  ├─ sincronizacao.js         ← confere o GitHub e guarda a cópia local
│  ├─ catalogo.js              ← regras do catálogo (usadas pelo programa E pelo Actions)
│  ├─ orcamentos.js            ← orçamentos salvos no computador + página do PDF
│  ├─ preload.js               ← o que a tela pode pedir ao programa
│  ├─ configuracao.json        ← nome da loja, repositório, de quantos em quantos minutos conferir
│  ├─ tela/                    ← a tela (HTML, CSS e JavaScript)
│  └─ testes/                  ← testes automáticos (npm test)
├─ ferramentas/
│  └─ conferir-catalogo.js     ← confere o catálogo e atualiza data/versao.json
└─ .github/workflows/
   └─ conferir-catalogo.yml    ← roda a conferência a cada mudança e de 6 em 6 horas
```

## Como o programa pega os preços

1. A cada **2 minutos**, quando a janela volta ao foco ou quando você clica na pílula
   "Preços em dia" no topo, o programa baixa o `data/versao.json` (arquivo pequeno).
2. Se a impressão digital (`sha256`) mudou, ele baixa o `data/produtos_e_precos.json`,
   confere se a impressão digital bate e se o catálogo passa nas regras.
3. Só então troca os preços e salva a cópia no computador
   (`%APPDATA%\Orçamentos\catalogo\`).
4. Sem internet, ou com o catálogo do GitHub com erro, ele continua com a última cópia boa
   e avisa na pílula do topo.

Não existe servidor nem API: o programa só **lê** os arquivos da pasta `data/` direto do GitHub.

## Como mudar um preço

1. No GitHub, abra `data/produtos_e_precos.json` e clique no lápis (✏️ Edit).
2. Procure o produto (Ctrl+F pelo nome ou código) e mude o número. **Use ponto**: `12.5`, nunca `12,50`.
   Produto que não vende naquela modalidade fica `null`.
3. Clique em **Commit changes**.
4. O GitHub Actions confere o catálogo, recalcula a `unidade_comercio` e atualiza o `data/versao.json`
   (cerca de 1 minuto). Em poucos minutos, todos os programas abertos pegam o preço novo.

Se o Actions ficar vermelho, o catálogo tem um erro: abra a execução na aba **Actions** para
ver qual produto. Enquanto não for corrigido, os programas continuam com os preços anteriores.

### Formato de um produto

```json
{
  "codigo": "0001",
  "nome": "Coca-Cola 2L",
  "categoria": "Refrigerante",
  "embalagem": { "tipo": "Fardo", "quantidade": 9 },
  "ativo": true,
  "precos": {
    "unidade": 12,
    "embalagem": 90,
    "embalagem_comercio": 82,
    "unidade_comercio": 9.11
  }
}
```

- `embalagem: null` = vendido só por unidade (vinhos, cachaças…). Aí `embalagem` e
  `embalagem_comercio` precisam ser `null`, e a `unidade_comercio` é digitada.
- Com embalagem, a `unidade_comercio` é **calculada sozinha** (embalagem comércio ÷ quantidade,
  arredondando meio centavo para cima). Ela só existe se o produto também tiver preço de `unidade`.
- `ativo: false` esconde o produto do programa sem apagá-lo.

## Rodar o programa no computador (para desenvolver)

Precisa do [Node.js](https://nodejs.org) 22 ou mais novo.

```
cd programa
npm install
npm start      ← abre o programa
npm test       ← roda os testes
npm run conferir   ← confere o catálogo da pasta data
```

Se o `npm start` disser que o Electron não foi instalado direito (o npm 11 às vezes não roda o
instalador dele), rode uma vez: `node node_modules/electron/install.js`.

Os orçamentos ficam em `%APPDATA%\Orçamentos\orcamentos.json` e os PDFs em
`Documentos\Orçamentos\`.

## Próximos passos

- [ ] Gerar o instalador `.exe` (electron-builder) e publicar no Releases pelo Actions.
- [ ] Deixar o repositório privado (o programa vai precisar de um token só de leitura).
