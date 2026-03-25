# 🎯 Radar de Prioridade - Documentação do Sistema (Brain & Skeleton)

Este documento serve como o "cérebro e esqueleto" do sistema **Radar de Prioridade**. Ele detalha a arquitetura, a estrutura de dados, as regras de negócio e os fluxos de integração, servindo como guia definitivo para desenvolvedores e agentes de IA que precisem dar manutenção ou evoluir a plataforma.

---

## 🏗️ 1. Visão Geral e Arquitetura

O **Radar de Prioridade** é uma plataforma full-stack projetada para agências e gestores de tráfego. Seu objetivo é monitorar contas do Meta Ads, analisar a performance usando Inteligência Artificial (Google Gemini) e classificar os clientes em uma matriz de prioridade operacional, gerando planos de ação automáticos.

### Stack Tecnológica
- **Frontend:** React 18, Vite, Tailwind CSS, Lucide React (Ícones).
- **Backend:** Node.js, Express (integrado via Vite Middleware no ambiente de dev).
- **Banco de Dados:** SQLite (via `better-sqlite3`).
- **Integrações Externas:** 
  - Meta Graph API (Coleta de métricas de anúncios).
  - Google Gemini API (`@google/genai`) (Análise de dados e geração de planos de ação).

---

## 🗄️ 2. Estrutura de Dados (Database Schema)

O banco de dados relacional (SQLite) é o coração do estado do sistema. Abaixo estão as tabelas principais e suas responsabilidades:

### `clients` (Clientes)
Armazena os dados cadastrais, financeiros e estratégicos.
- **Campos Chave:** `id`, `name`, `meta_ad_account_id` (ID da conta no Meta), `objective`.
- **Financeiro:** `investimento_diario_planejado`, `valor_imposto_diario`, `valor_para_anuncios_diario`.
- **Estratégico:** `importancia_estrategica` (alta, média, baixa).

### `meta_account_snapshots` (Retratos de Performance)
Armazena o histórico de métricas extraídas do Meta Ads em um momento específico.
- **Campos Chave:** `client_id`, `spend`, `impressions`, `clicks`, `ctr`, `cpc`, `cpm`, `frequency`, `results_count`, `cost_per_result`.
- **Relacionamento:** `client_id` -> `clients(id)`.

### `ai_priority_analyses` (Análises de IA)
Guarda o resultado da análise do Gemini sobre um snapshot específico.
- **Campos Chave:** `client_id`, `snapshot_id`, `score_prioridade` (0-100), `nivel_prioridade` (Alta, Média, Baixa), `performance_trend` (up, down, stable).
- **Diagnóstico:** `motivo_prioridade`, `causa_provavel`, `categoria_problema`.

### `action_plans` & `alignment_messages`
Armazenam os planos de ação detalhados e mensagens geradas pela IA para a equipe (Operador, Analista, Líder).

### `sync_summaries` & `global_sync_state`
Controlam o sistema de sincronização em lote (Auto-Sync).
- Registram janelas de sincronização (Manhã, Tarde, Final do dia), sucessos, erros e evitam concorrência (locks).

---

## 🧠 3. Lógica de Negócio e Motor de Prioridade

A inteligência do sistema reside na forma como a prioridade é calculada. A IA (Gemini) recebe um prompt estruturado contendo os dados do cliente e o último snapshot do Meta Ads, e retorna um JSON estruturado.

### Regra de Pesos da Prioridade (0 a 100)
A prioridade é estritamente baseada na performance real, com o investimento servindo apenas como contexto:

1. **Performance e Métricas (85% do peso) - Fator Dominante:**
   - **Gatilhos Críticos:** Aumento de Custo por Resultado (> 20%) ou Queda de Volume (> 20%) em relação ao histórico disparam a prioridade.
   - **Saúde Técnica:** Avaliação de CTR, CPC, CPM e Frequência.
2. **Investimento Financeiro (10% do peso) - Fator Secundário:**
   - Usado para desempate. Contas com problemas técnicos semelhantes são priorizadas pelo volume de investimento. Contas saudáveis com alto investimento **não** recebem alta prioridade.
3. **Importância Estratégica (5% do peso):**
   - Ajuste fino para clientes VIP (+3 a +10 pontos no score base).

### Níveis de Prioridade
- **Alta (70-100):** Problemas críticos, custo disparando, volume caindo. Ação imediata necessária.
- **Média (40-69):** Sinais de fadiga, oscilações leves. Requer monitoramento ou testes.
- **Baixa (0-39):** Conta saudável, métricas dentro do esperado.

---

## ⚙️ 4. Fluxos Principais (Workflows)

### A. Sincronização de Dados (Sync Flow)
O sistema possui duas formas de buscar dados do Meta Ads:
1. **Sync Individual:** O usuário clica em "Sincronizar" no card do cliente. O backend busca os dados na Meta API e salva um novo `meta_account_snapshots`.
2. **Auto-Sync (Batch):** O frontend verifica periodicamente a rota `/api/check-auto-sync`. Se estiver dentro de uma janela permitida (08:50-11:00, 13:00-15:30, 17:30-20:00) e não houver sync rodando, ele dispara o `/api/sync-all-clients`. O backend processa todos os clientes com `meta_ad_account_id` válido em background.

### B. Geração de Análise (AI Flow)
*Nota Arquitetural: A geração de IA ocorre no lado do Cliente (Frontend) por questões de arquitetura serverless/timeout, chamando a API do Gemini diretamente.*
1. Após um Sync bem-sucedido, o frontend detecta que há um snapshot sem análise.
2. Chama `generatePriorityAnalysis` (Gemini) passando os dados.
3. Salva o resultado no backend (`/api/clients/:id/save-analysis`).
4. Opcionalmente, o usuário pode gerar um Plano de Ação profundo (`generateActionPlan`).

### C. Exclusão em Cascata (Safety Flow)
Ao deletar um cliente, o backend executa uma **transação atômica** que limpa todas as tabelas dependentes (`action_plans`, `alignment_messages`, `ai_priority_analyses`, `ai_analyses`, `status_updates`, `meta_account_snapshots`, `sync_logs`) antes de remover o cliente, evitando erros de `FOREIGN KEY constraint`.

---

## 🖥️ 5. Estrutura do Frontend (React)

O frontend é construído como uma SPA (Single Page Application) robusta.

- **`App.tsx`:** O componente principal que atua como Controller. Gerencia o estado global (clientes, modais, formulários).
- **Dashboard (Radar):** Divide os clientes em 4 colunas visuais: Alta, Média, Baixa e Aguardando Análise.
- **Cards de Cliente:** Exibem o status atual, métricas principais (Custo, Volume, CTR), tendência (setas up/down) e botões de ação (Sync, Analisar, Detalhes).
- **Modais:** Utilizados para formulários de criação/edição de clientes e para exibir os detalhes profundos da análise da IA e planos de ação.

---

## 🔌 6. Estrutura do Backend (Express API)

O arquivo `server.ts` expõe uma API RESTful:

- `GET /api/clients`: Retorna todos os clientes com seus snapshots e análises mais recentes via `LEFT JOIN`.
- `POST /api/clients` & `PUT /api/clients/:id`: Criação e atualização de clientes.
- `DELETE /api/clients/:id`: Exclusão segura em cascata.
- `POST /api/clients/:id/sync`: Busca dados na Meta API para um cliente específico.
- `POST /api/sync-all-clients`: Inicia o job de sincronização em lote.
- `GET /api/check-auto-sync`: Verifica se o sistema deve rodar o auto-sync baseado no horário.
- `POST /api/clients/:id/save-analysis`: Salva o resultado gerado pelo Gemini.

---

## 🔐 7. Variáveis de Ambiente Necessárias (`.env`)

Para que o sistema funcione corretamente, as seguintes variáveis devem estar configuradas:

```env
# Chave da API do Google Gemini (Obrigatória para as análises de IA)
GEMINI_API_KEY=sua_chave_aqui

# Token de Acesso do Meta Ads (Pode ser global ou por cliente no DB)
META_ACCESS_TOKEN=seu_token_aqui

# Segredo para proteger a rota de Auto-Sync de chamadas externas indevidas
AUTO_SYNC_SECRET=radar-secret-123
```

---

## 🚀 8. Como Executar o Projeto

1. Instale as dependências: `npm install`
2. Configure o `.env` com as chaves necessárias.
3. Inicie o servidor de desenvolvimento: `npm run dev`
   *(Isso iniciará o servidor Express na porta 3000, que servirá tanto a API quanto o frontend via Vite Middleware).*
4. Para build de produção: `npm run build` seguido de `npm start`.

---
*Documentação gerada e mantida para garantir a escalabilidade e manutenibilidade do Radar de Prioridade.*

---

## 📝 9. Histórico de Alterações (Changelog)

Todas as modificações, correções e evoluções do sistema devem ser registradas aqui para manter o histórico de desenvolvimento transparente.

### [16/03/2026] - Evolução do Motor de Análise e Escalabilidade da UI
- **Regra Restrita de Campanhas:** O sistema agora filtra e analisa exclusivamente campanhas ativas que contenham a nomenclatura `[MENSAGEM]` no nome. A string `[MENSAGEM]` foi ocultada da interface do usuário para manter o visual limpo.
- **Detector de Mudança Relevante:** Implementado no backend a comparação automática entre o período atual e o período anterior equivalente. O sistema identifica variações superiores a 20% em métricas-chave (Custo, Volume, CTR, Frequência, CPM) e determina a causa provável da mudança.
- **Score Técnico Automático (0-100):** Novo algoritmo de pontuação técnica calculado no backend com pesos definidos: CTR (30%), Custo (30%), Frequência (20%) e Tendência de Performance (20%).
- **Detecção de Saturação e Escala:** Adicionadas regras de negócio para sinalizar "Criativo Saturado" (Frequência > 3 e queda de CTR > 20%) e "Oportunidade de Escala" (Custo abaixo da média, CTR > 1%, Frequência < 2 e volume crescente).
- **Índice de Confiabilidade de Dados:** O sistema agora classifica a confiabilidade da análise como `LOW` (sem campanhas de mensagem), `MEDIUM` (pouco histórico/volume) ou `HIGH` (histórico consistente).
- **Sistema de Logs Avançado:** Criação das tabelas `sync_errors` (para rastreamento detalhado de falhas na API da Meta) e `ai_logs` (para auditoria de prompts e consumo de tokens do Gemini).
- **Dashboard Escalável (Tabela Compacta):** A interface principal foi totalmente redesenhada. Os cards grandes foram substituídos por uma tabela de alta densidade, permitindo a visualização eficiente de dezenas de clientes simultaneamente.
- **Ordenação Inteligente:** A lista de clientes agora é ordenada automaticamente por: Prioridade (Alta > Média > Baixa) > Score Técnico (Maior > Menor) > Ordem Alfabética.
- **Busca Global Aprimorada:** A barra de pesquisa agora filtra clientes por Nome, ID da Conta Meta, Analista Responsável, Operador e Segmento.

### [13/03/2026] - Ajustes de Métricas e Nomenclaturas
- **Substituição de "Resultados" por "Conversas Iniciadas":** A métrica de resultados foi renomeada para "Conversas Iniciadas" em toda a plataforma. A API agora busca especificamente as métricas de mensagens (`messaging_conversation_started_7d`, `message`, etc.) para o período selecionado (Hoje, Últimos 3 dias, etc.).
- **Cálculo Preciso do Custo por Mensagem:** O custo por mensagem agora é calculado **exclusivamente** com base nas campanhas que possuem objetivo de mensagens (`MESSAGES`, `OUTCOME_ENGAGEMENT`, `OUTCOME_LEADS`). Campanhas de tráfego, conversão ou outros objetivos não distorcem mais esse cálculo.
- **Atualização do CTR:** A métrica "CTR Todos" foi removida e substituída pelo **CTR (Taxa de Cliques no Link)** (`inline_link_click_ctr`), garantindo uma análise mais precisa da performance dos anúncios.

### [13/03/2026] - Correções de Estabilidade e Refinamento da IA
- **Correção de Banco de Dados Corrompido:** Resolvido o erro `SqliteError: database disk image is malformed` que impedia o aplicativo de iniciar (ficando travado na tela de "reload now"). O arquivo `radar.db` foi recriado para restaurar a integridade do banco de dados.
- **Correção de UI (Frontend):** Resolvido o erro `Cannot read properties of null (reading 'toLocaleString')` ao lidar com clientes antigos ou sem dados financeiros preenchidos. Adicionado *optional chaining* (`?.`) nos formulários e verificações de nulidade no Dashboard.
- **Correção de Banco de Dados (Backend):** Resolvido o erro `SqliteError: FOREIGN KEY constraint failed` ao excluir clientes. Ativado o suporte a chaves estrangeiras no SQLite (`db.pragma('foreign_keys = ON')`) e implementada uma transação atômica na rota `DELETE /api/clients/:id` para limpar todas as tabelas dependentes (planos de ação, mensagens, snapshots, logs) antes de deletar o cliente.
- **Refinamento do Motor de Prioridade (IA):** Atualizado o prompt do Gemini em `src/services/geminiService.ts` para focar estritamente na performance técnica. Nova distribuição de pesos: 85% Performance (Custo, Volume, CTR, Tendência), 10% Investimento (apenas como contexto secundário) e 5% Importância Estratégica.
- **Correção do Auto-Sync (Backend):** Resolvido o problema de sincronizações "fantasmas" (`Success: 0, Errors: 0`). Adicionada validação nas rotas `/api/check-auto-sync` e `/api/sync-all-clients` para abortar o processo e retornar erro `400` caso não existam clientes com `meta_ad_account_id` configurado no banco de dados.