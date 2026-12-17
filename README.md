# Naiara Maison — Sistema de Gestão Imobiliária (Netlify)

Versão do sistema pronta para hospedar em **ambiente de teste no Netlify**, com:

- Login de administrador (usuário `naiara.admin`)
- Painel de controle com indicadores, alertas e gráfico de receita
- Proprietários, imóveis, inquilinos e contratos (com parcelas geradas automaticamente)
- Aluguéis com multa/juros, cobrança por WhatsApp e recibos imprimíveis
- Controle de IPTU, despesas, modelo de contrato
- Relatórios com repasse por proprietário e exportação em CSV
- Configurações da empresa e dos parâmetros financeiros
- Dados fictícios de demonstração já cadastrados na primeira abertura

> ⚠️ Os dados iniciais são **fictícios** (nomes, telefones e documentos de exemplo).
> Antes de usar com a carteira real, entre em **Configurações → Limpar todos os dados**.

---

## Como publicar no Netlify (grátis)

Você vai precisar de: uma conta no Netlify, uma conta no GitHub (para subir o código)
e um banco Postgres gratuito (Neon ou Supabase). Leva uns 10 minutos.

### 1. Criar o banco de dados (Neon — recomendado)

1. Acesse [neon.tech](https://neon.tech) e crie uma conta gratuita.
2. Crie um projeto novo (ex.: `naiara-maison`).
3. Na tela do projeto, clique em **Connect** e copie a **connection string**
   (algo como `postgresql://usuario:senha@ep-xxxx.aws.neon.tech/neondb?sslmode=require`).
   Guarde essa string: ela é a sua `DATABASE_URL`. **Não compartilhe com ninguém.**

> Alternativa: no [Supabase](https://supabase.com), crie um projeto e copie a
> connection string do **pooler** (modo *Transaction*) em *Project Settings → Database*.

### 2. Subir o projeto para o GitHub

1. Descompacte o arquivo `naiara-maison-netlify.zip`.
2. No GitHub, crie um repositório **privado** (ex.: `naiara-maison`).
3. Envie todos os arquivos da pasta descompactada para esse repositório
   (pelo botão *Add file → Upload files* do GitHub funciona).

> Não envie nenhum arquivo `.env` com senhas reais. Este projeto não contém segredos.

### 3. Criar o site no Netlify

1. Entre em [app.netlify.com](https://app.netlify.com) com a sua conta.
2. Clique em **Add new site → Import an existing project**.
3. Escolha **GitHub** e selecione o repositório `naiara-maison`.
4. O Netlify lê o arquivo `netlify.toml` sozinho (pasta `public` + funções).
   Não precisa mudar nada: clique em **Deploy**.

### 4. Configurar as 3 variáveis de ambiente

No painel do site no Netlify, vá em
**Site configuration → Environment variables → Add a variable** e crie:

| Variável | Valor |
| --- | --- |
| `DATABASE_URL` | A connection string copiada do Neon/Supabase (passo 1) |
| `ADMIN_PASSWORD` | A senha que você quer usar para entrar no sistema (escolha uma forte) |
| `SESSION_SECRET` | Um texto longo e aleatório qualquer (ex.: 40 letras e números misturados) |

### 5. Publicar de novo e abrir o sistema

1. Vá em **Deploys → Trigger deploy → Deploy site** (para o site enxergar as variáveis).
2. Quando o deploy terminar, abra o endereço do site, algo como
   `https://algum-nome.netlify.app` (dá para trocar o nome em *Site configuration → Change site name*).
3. Entre com o usuário **`naiara.admin`** e a senha que você colocou em `ADMIN_PASSWORD`.
4. Na primeira abertura, o sistema cria as tabelas e cadastra os dados fictícios automaticamente.

Pronto! 🎉

### Limite do plano gratuito do Netlify

O plano gratuito funciona com **créditos**: são **300 créditos por mês** (limite rígido,
sem opção de comprar mais nesse plano). Cada publicação (deploy) em produção consome
15 créditos, além do uso de banda e das funções. Para testar com poucas pessoas,
sobra. Se os créditos acabarem, o site **pausa até o mês seguinte** — por isso,
evite publicar muitas vezes seguidas e, para uso real com a equipe, considere um
plano pago ou outro servidor.

---

## Estrutura do projeto

```
naiara-maison-netlify/
├── netlify.toml              # configuração do Netlify (pasta pública + funções + /api)
├── package.json              # dependência: pg (driver Postgres)
├── public/
│   ├── index.html            # tela de login + estrutura do sistema
│   ├── styles.css            # visual azul-marinho e dourado, responsivo
│   └── app.js                # todas as telas e regras da interface
└── netlify/
    └── functions/
        └── api.mjs           # API: login, CRUD, parcelas, seed dos dados fictícios
```

## Como funciona por dentro

- **Banco:** Postgres externo acessado pela variável `DATABASE_URL`
  (Neon, Supabase ou Netlify Database). As tabelas são criadas automaticamente
  na primeira execução e os dados fictícios entram uma única vez.
- **Login:** usuário fixo `naiara.admin`; a senha vem da variável `ADMIN_PASSWORD`
  (nunca fica no código). A sessão é um cookie assinado com `SESSION_SECRET`,
  válido por 7 dias. Para trocar a senha, altere `ADMIN_PASSWORD` no Netlify e
  faça um novo deploy.
- **API:** uma única Netlify Function em `/api/*` (login, estado, salvar, excluir,
  receber parcela, configurações, limpar/restaurar dados de demonstração).
  Sem login válido, a API não entrega nenhum dado.

## Rodar localmente (opcional, para desenvolvedores)

```bash
npm install
cp .env.example .env   # preencha com valores de teste
npx netlify dev
```

## Problemas comuns

- **"DATABASE_URL não configurada"** → confira o passo 4 e faça um novo deploy.
- **Senha não aceita** → a senha é exatamente o valor de `ADMIN_PASSWORD`
  (sem espaços). Se trocar a variável, precisa publicar de novo.
- **Site pausou** → créditos do plano gratuito acabaram; aguarde o próximo mês
  ou faça upgrade do plano.
