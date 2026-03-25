import { GoogleGenAI, Type } from "@google/genai";
import { AUDIENCE_PARAMS } from '../constants';

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

async function callGeminiWithRetry(model: string, contents: any, config: any, maxRetries = 5) {
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return await ai.models.generateContent({ model, contents, config });
    } catch (error: any) {
      if (error?.status === 'RESOURCE_EXHAUSTED' || error?.message?.includes('429')) {
        if (attempt < maxRetries - 1) {
          const delay = Math.pow(2, attempt) * 2000 + Math.random() * 2000;
          console.warn(`[AI] Rate limit hit. Retrying in ${Math.round(delay)}ms... (Attempt ${attempt + 1}/${maxRetries})`);
          await new Promise(resolve => setTimeout(resolve, delay));
          continue;
        }
      }
      throw error;
    }
  }
}

export async function generatePriorityAnalysis(clientData: any, snapshotData: any, datePreset: string = 'last_7d', previousSnapshot?: any, previousAnalysis?: any) {
  console.log(`[AI] Generating priority analysis for client ${clientData.id} (${clientData.name})`);
  const model = "gemini-3-flash-preview";
  // The API key is exposed via Vite's define in vite.config.ts
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  
  const tipoPublico = clientData.tipo_publico || 'medio_popular';
  const params = AUDIENCE_PARAMS[tipoPublico] || AUDIENCE_PARAMS['medio_popular'];

  let luxuryPrompt = '';
  if (tipoPublico === 'alto_padrao' || (clientData.segment && clientData.segment.toLowerCase().includes('luxo'))) {
    luxuryPrompt = `
    REGRAS DE SEGMENTAÇÃO PARA ALTO PADRÃO / LUXO:
    - EVITE sugerir públicos amplos de topo de funil (Broad/Aberto). Isso gera tráfego irrelevante e diminui a conversão para produtos de ticket alto.
    - PRIORIZE sugerir públicos Lookalike (semelhantes a compradores de alto valor) e públicos de Remarketing.
    - SUGIRA públicos com interesses qualificados (ex: "Design de interiores", "Móveis de luxo", "Arquitetura de interiores").
    - SUGIRA segmentações baseadas em comportamento de compra premium ou alta renda, se aplicável.
    - Nas ações recomendadas, seja explícito sobre a necessidade de qualificar o público para evitar cliques curiosos sem poder de compra.
    
    INSTRUÇÕES DE PREENCHIMENTO DOS CAMPOS DE PÚBLICO:
    - Se houver público aberto/amplo rodando, classifique-o como "Pior Público" (pior_publico) se o custo estiver alto.
    - Se houver públicos de interesse qualificado ou lookalike, destaque-os como "Melhor Público" (melhor_publico) se a performance permitir.
    - Em "observacao_publico", destaque a necessidade de focar em Lookalike e remarketing para qualificar os leads.
    `;
  }

  const prompt = `
    Analise os seguintes dados de uma campanha de tráfego pago e calcule um score de prioridade operacional de 0 a 100.
    
    DADOS ESTRATÉGICOS DO CLIENTE:
    Nome: ${clientData.name}
    Segmento: ${clientData.segment}
    Objetivo Principal: ${clientData.objective}
    Tipo de Público: ${params.label} (Categoria ${tipoPublico})
    Importância Estratégica: ${clientData.importancia_estrategica || 'baixa'}
    Observações Iniciais: ${clientData.initial_notes}
    
    PLANEJAMENTO FINANCEIRO:
    Investimento Diário Planejado: R$ ${clientData.investimento_diario_planejado || 0}
    Investimento Mensal Planejado: R$ ${clientData.investimento_mensal_planejado || 0}
    Valor Líquido p/ Anúncios (Diário): R$ ${clientData.valor_para_anuncios_diario || 0}
    Valor Líquido p/ Anúncios (Mensal): R$ ${clientData.valor_para_anuncios_mensal || 0}
    Imposto Meta Ads (12,15%): R$ ${clientData.valor_imposto_diario || 0} (diário) / R$ ${clientData.valor_imposto_mensal || 0} (mensal)
    
    DADOS DA CONTA DE ANÚNCIOS (META ADS) - Período: ${datePreset}:
    Investimento Real (Spend): R$ ${snapshotData.spend}
    Conversas Iniciadas (${snapshotData.period_label}): ${snapshotData.results_count}
    Custo por Mensagem: R$ ${snapshotData.cost_per_result}
    Impressões: ${snapshotData.impressions}
    Alcance: ${snapshotData.reach}
    Cliques no Link: ${snapshotData.clicks}
    CTR (Link): ${snapshotData.ctr}%
    CPM: R$ ${snapshotData.cpm}
    Frequência: ${snapshotData.frequency}
    Confiança nos Dados: ${snapshotData.has_eligible_campaigns ? 'Alta (Campanhas [MENSAGEM] encontradas)' : 'Baixa (Nenhuma campanha [MENSAGEM] ativa encontrada)'}
    
    ${luxuryPrompt}

    ATENÇÃO: Se a Confiança nos Dados for 'Baixa', você DEVE:
    1. Mencionar explicitamente no 'motivo_prioridade' ou 'observacao_estrategica' que não foram encontradas campanhas ativas com a nomenclatura padrão [MENSAGEM], o que afeta a precisão dos cálculos principais.
    
    REGRAS DE CÁLCULO DO SCORE (0-100) - DISTRIBUIÇÃO DE PESOS:
    O cálculo do score final deve seguir rigorosamente esta distribuição de pesos:
    
    1. PERFORMANCE E MÉTRICAS (85% do peso):
       Este é o fator dominante. Analise a saúde técnica da conta:
       - Custo por Mensagem vs. Histórico/Expectativa: Aumentos súbitos devem elevar drasticamente a prioridade.
       - Volume de Conversas: Quedas no volume são sinais críticos.
       - CTR (Link), CPC, CPM e Frequência: Use para diagnosticar a saúde dos criativos e públicos.
       - Tendência: Se a performance está em queda livre, o score deve subir rápido, independente do investimento.
       - Gatilhos de Alerta: Custo por mensagem subindo > 20% ou Volume caindo > 20% em relação ao período anterior (se houver dados) deve adicionar pelo menos 40 pontos ao score base de performance.
    
    2. INVESTIMENTO (10% do peso):
       O investimento serve APENAS como contexto de impacto financeiro e ajuste fino.
       - Use para diferenciar contas com problemas técnicos semelhantes.
       - Uma conta com investimento alto mas métricas excelentes NÃO deve ter prioridade alta.
       - Uma conta com investimento baixo mas métricas péssimas DEVE ter prioridade elevada.
       - Impacto máximo no score: +10 pontos para investimentos muito altos, +5 para médios.
    
    3. IMPORTÂNCIA ESTRATÉGICA (5% do peso):
       - Ajuste final de prioridade para clientes VIP/Estratégicos.
       - Impacto máximo no score: +5 pontos.
    
    CLASSIFICAÇÃO FINAL DO SCORE:
    - 0 a 39 = Baixa prioridade (Conta saudável, métricas dentro do esperado)
    - 40 a 69 = Média prioridade (Sinais de fadiga, oscilação leve nas métricas)
    - 70 a 100 = Alta prioridade (Problemas críticos de performance, custo disparando ou volume parando)
    
    O seu objetivo é garantir que a plataforma priorize contas com base na PERFORMANCE REAL. O investimento é apenas um multiplicador de urgência secundário.
    
    ALERTAS DE CUSTO POR MENSAGEM (BASEADO NO TIPO DE PÚBLICO - ${params.label}):
    - Custo por mensagem <= R$ ${params.costExcellent.toFixed(2)}: Bom / Excelente.
    - Custo por mensagem entre R$ ${params.costExcellent.toFixed(2)} e R$ ${params.costAcceptable.toFixed(2)}: Aceitável.
    - Custo por mensagem > R$ ${params.costAcceptable.toFixed(2)}: Ruim / Necessita de atenção (Gere alerta de análise, sugira avaliação de gargalos e indique ajustes).
    
    ALERTAS DE CTR LINK (TAXA DE CLIQUES NO LINK) (BASEADO NO TIPO DE PÚBLICO - ${params.label}):
    - CTR Link < ${params.ctrAcceptable.toFixed(2)}%: Problema provável no criativo. Gere alerta de análise e sugira otimização imediata dos criativos.
    - CTR Link >= ${params.ctrExcellent.toFixed(2)}%: Campanha dentro da média ou excelente.
    
    ALERTAS DE FREQUÊNCIA:
    - Frequência ideal: Entre 1,20 e 1,50.
    - Frequência > 3,00: Possível saturação de criativo. Gere alerta crítico, sugira mudança de criativo ou diversificação de anúncios.
    
    Se o custo estiver acima do limite "Aceitável" para o tipo de público, se o CTR Link estiver abaixo do limite mínimo para o tipo de público, ou se a frequência estiver acima de 3,00, o score de prioridade deve refletir essa necessidade de atenção (mínimo 60 pontos).
  `;

  try {
    const response = await callGeminiWithRetry(
      model,
      prompt,
      {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            score_prioridade: { type: Type.NUMBER, description: "Score de 0 a 100" },
            nivel_prioridade: { type: Type.STRING, enum: ["Alta", "Média", "Baixa"] },
            motivo_prioridade: { type: Type.STRING },
            causa_provavel: { type: Type.STRING },
            risco_conta: { type: Type.STRING },
            acao_recomendada: { type: Type.STRING },
            responsavel_sugerido: { type: Type.STRING },
            observacao_estrategica: { type: Type.STRING },
            categoria_problema: { type: Type.STRING, enum: ["criativo", "público", "oferta", "orçamento", "atendimento/comercial", "operação", "rastreamento", "funil", "indefinido"] },
          },
          required: ["score_prioridade", "nivel_prioridade", "motivo_prioridade", "causa_provavel", "risco_conta", "acao_recomendada", "responsavel_sugerido", "observacao_estrategica", "categoria_problema"],
        },
      }
    );

    console.log(`[AI] Analysis generated successfully for client ${clientData.id}`);
    const result = JSON.parse(response.text || "{}");

    // Calculate trend and change summary if previous data is available
    let performanceTrend = 'stable';
    let relevantChange = false;
    let changeSummary = "";

    if (previousSnapshot) {
      const costDiff = ((snapshotData.cost_per_result - previousSnapshot.cost_per_result) / previousSnapshot.cost_per_result) * 100;
      const volumeDiff = ((snapshotData.results_count - previousSnapshot.results_count) / previousSnapshot.results_count) * 100;

      if (costDiff > 20 || volumeDiff < -20) {
        performanceTrend = 'down';
        relevantChange = true;
      } else if (costDiff < -20 || volumeDiff > 20) {
        performanceTrend = 'up';
        relevantChange = true;
      }

      if (previousAnalysis) {
        try {
          changeSummary = await generateChangeSummary(
            clientData,
            snapshotData,
            previousSnapshot,
            result.nivel_prioridade,
            previousAnalysis.nivel_prioridade
          );
        } catch (err) {
          console.error("Error generating change summary:", err);
        }
      }
    }

    return {
      ...result,
      performance_trend: performanceTrend,
      relevant_change: relevantChange,
      change_summary: changeSummary
    };
  } catch (error) {
    console.error(`[AI] Error generating analysis for client ${clientData.id}:`, error);
    throw error;
  }
}

export async function generateActionPlan(clientData: any, snapshotData: any, analysisData: any) {
  console.log(`[AI] Generating action plan for client ${clientData.id} (${clientData.name})`);
  const model = "gemini-3-flash-preview";
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  
  const tipoPublico = clientData.tipo_publico || 'medio_popular';
  const params = AUDIENCE_PARAMS[tipoPublico] || AUDIENCE_PARAMS['medio_popular'];

  let luxuryPrompt = '';
  if (tipoPublico === 'alto_padrao' || (clientData.segment && clientData.segment.toLowerCase().includes('luxo'))) {
    luxuryPrompt = `
    REGRAS DE SEGMENTAÇÃO PARA ALTO PADRÃO / LUXO:
    - EVITE sugerir públicos amplos de topo de funil (Broad/Aberto). Isso gera tráfego irrelevante e diminui a conversão para produtos de ticket alto.
    - PRIORIZE sugerir públicos Lookalike (semelhantes a compradores de alto valor) e públicos de Remarketing.
    - SUGIRA públicos com interesses qualificados (ex: "Design de interiores", "Móveis de luxo", "Arquitetura de interiores").
    - SUGIRA segmentações baseadas em comportamento de compra premium ou alta renda, se aplicável.
    - Nas ações recomendadas, seja explícito sobre a necessidade de qualificar o público para evitar cliques curiosos sem poder de compra.
    
    INSTRUÇÕES DE PREENCHIMENTO DOS CAMPOS DE PÚBLICO:
    - Se houver público aberto/amplo rodando, classifique-o como "Pior Público" (pior_publico) se o custo estiver alto.
    - Se houver públicos de interesse qualificado ou lookalike, destaque-os como "Melhor Público" (melhor_publico) se a performance permitir.
    - Em "observacao_publico", destaque a necessidade de focar em Lookalike e remarketing para qualificar os leads.
    `;
  }

  const prompt = `
    Você é um estrategista de tráfego pago sênior.
    Com base na análise de prioridade gerada anteriormente e nos dados da conta, crie um plano de ação detalhado.
    
    Cliente: ${clientData.name}
    Objetivo Principal: ${clientData.objective}
    Tipo de Público: ${params.label} (Categoria ${tipoPublico})
    Importância Estratégica: ${clientData.importancia_estrategica || 'baixa'}
    
    Planejamento Financeiro:
    - Investimento Diário Planejado: R$ ${clientData.investimento_diario_planejado || 0}
    - Valor Líquido p/ Anúncios (Diário): R$ ${clientData.valor_para_anuncios_diario || 0}
    
    Métricas Atuais Reais:
    - Investimento Real (Spend): R$ ${snapshotData.spend}
    - Conversas Iniciadas (${snapshotData.period_label}): ${snapshotData.results_count}
    - Custo por Mensagem: R$ ${snapshotData.cost_per_result}
    - CTR (Link): ${snapshotData.ctr}% | CPM: R$ ${snapshotData.cpm}
    - Confiança nos Dados: ${snapshotData.has_eligible_campaigns ? 'Alta' : 'Baixa (Sem campanhas [MENSAGEM] ativas)'}
    
    Análise Prévia:
    - Nível de Prioridade: ${analysisData.nivel_prioridade}
    - Motivo: ${analysisData.motivo_prioridade}
    - Causa Provável: ${analysisData.causa_provavel}
    - Categoria do Problema: ${analysisData.categoria_problema}
    
    REGRAS DE NEGÓCIO PARA CUSTO POR MENSAGEM (PÚBLICO ${params.label}):
    - Excelente: até R$ ${params.costExcellent.toFixed(2)}
    - Aceitável: de R$ ${params.costExcellent.toFixed(2)} a R$ ${params.costAcceptable.toFixed(2)}
    - Alerta Crítico: acima de R$ ${params.costAcceptable.toFixed(2)}
    
    REGRAS DE NEGÓCIO PARA CTR LINK (PÚBLICO ${params.label}):
    - Excelente: acima de ${params.ctrExcellent.toFixed(2)}%
    - Ok: de ${params.ctrAcceptable.toFixed(2)}% a ${params.ctrExcellent.toFixed(2)}%
    - Ruim (Problema no Criativo): abaixo de ${params.ctrAcceptable.toFixed(2)}%
    
    REGRAS DE NEGÓCIO PARA FREQUÊNCIA:
    - Faixa Ideal: 1,20 - 1,50.
    - Limite de Saturação: > 3,00. Acima disso indica saturação de criativo.
    
    ${luxuryPrompt}

    Se a Confiança nos Dados for 'Baixa', você DEVE:
    1. Definir o 'nivel_confianca_analise' como 'Baixa'.
    2. Explicar no diagnóstico que a falta de campanhas com a nomenclatura [MENSAGEM] impede uma análise precisa dos leads.
    
    Se o custo estiver acima do limite aceitável para o público, se o CTR Link estiver abaixo do limite mínimo, ou se a frequência estiver acima de 3,00, o plano de ação DEVE focar na redução imediata desse custo, na otimização de criativos, na mudança de criativos/diversificação de anúncios (se frequência alta) e na identificação de gargalos.
    
    Gere um plano de ação estruturado.
  `;

  try {
    const response = await callGeminiWithRetry(
      model,
      prompt,
      {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            problema_principal: { type: Type.STRING, description: "Texto curto e direto explicando o gargalo principal." },
            explicacao_diagnostico: { type: Type.STRING, description: "Explicar com base nas métricas e no histórico por que a conta entrou em atenção." },
            ajuste_prioritario: { type: Type.STRING, description: "Mostrar a ação mais importante que deve ser feita primeiro." },
            lista_otimizacoes_imediatas: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Lista prática de ações que podem ser executadas agora." },
            lista_testes_recomendados: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Lista de hipóteses e experimentos que podem ser validados nos próximos dias." },
            acao_para_operador: { type: Type.STRING, description: "Ação para o operador" },
            acao_para_analista: { type: Type.STRING, description: "Ação para o analista" },
            acao_para_lider: { type: Type.STRING, description: "Ação para o líder" },
            alerta_estrategico: { type: Type.STRING, description: "Informar riscos ou pontos que exigem acompanhamento próximo." },
            nivel_confianca_analise: { type: Type.STRING, description: "Nível de confiança na análise (ex: Alta, Média, Baixa)" },
          },
          required: ["problema_principal", "explicacao_diagnostico", "ajuste_prioritario", "lista_otimizacoes_imediatas", "lista_testes_recomendados", "acao_para_operador", "acao_para_analista", "acao_para_lider", "alerta_estrategico", "nivel_confianca_analise"],
        },
      }
    );

    console.log(`[AI] Action plan generated successfully for client ${clientData.id}`);
    return JSON.parse(response.text || "{}");
  } catch (error) {
    console.error(`[AI] Error generating action plan for client ${clientData.id}:`, error);
    throw error;
  }
}

export async function generateAlignmentMessage(clientData: any, analysisData: any) {
  const model = "gemini-3-flash-preview";
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  
  const tipoPublico = clientData.tipo_publico || 'medio_popular';
  const params = AUDIENCE_PARAMS[tipoPublico] || AUDIENCE_PARAMS['medio_popular'];

  const prompt = `
    Você é um líder de performance orientando a equipe operacional.
    Com base na análise de prioridade, gere uma mensagem curta e direta (estilo WhatsApp/Slack) para alinhar a equipe sobre o que precisa ser feito na conta deste cliente.
    
    Cliente: ${clientData.name}
    Tipo de Público: ${params.label} (Categoria ${tipoPublico})
    Nível de Prioridade: ${analysisData.nivel_prioridade}
    Problema Principal: ${analysisData.problema_principal || analysisData.motivo_prioridade}
    Ação Recomendada: ${analysisData.acao_recomendada}
    Responsável Sugerido: ${analysisData.responsavel_sugerido}
    
    A mensagem deve ser profissional, empática, mas focada em resolução rápida. Máximo de 3 parágrafos curtos.
    Considere o tipo de público (${params.label}) ao orientar a equipe sobre a urgência e a abordagem.
  `;

  try {
    const response = await callGeminiWithRetry(
      model,
      prompt,
      {}
    );
    return response.text || "";
  } catch (error) {
    console.error(`[AI] Error generating alignment message for client ${clientData.id}:`, error);
    throw error;
  }
}

export async function generateChangeSummary(clientData: any, currentSnapshot: any, previousSnapshot: any, currentPriority: string, previousPriority: string) {
  console.log(`[AI] Generating change summary for client ${clientData.id} (${clientData.name})`);
  const model = "gemini-3-flash-preview";
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

  const tipoPublico = clientData.tipo_publico || 'medio_popular';
  const params = AUDIENCE_PARAMS[tipoPublico] || AUDIENCE_PARAMS['medio_popular'];

  const prompt = `
    Como um analista sênior de performance, gere um resumo curto e claro das mudanças de desempenho deste cliente desde a última atualização.

    CLIENTE: ${clientData.name}
    OBJETIVO: ${clientData.objective}
    TIPO DE PÚBLICO: ${params.label} (Categoria ${tipoPublico})

    DADOS ATUAIS (Snapshot Recente):
    - Custo por Mensagem: R$ ${currentSnapshot.cost_per_result}
    - Volume de Conversas: ${currentSnapshot.results_count}
    - CTR (Link): ${currentSnapshot.ctr}%
    - Frequência: ${currentSnapshot.frequency}
    - Prioridade: ${currentPriority}

    DADOS ANTERIORES (Snapshot Anterior):
    - Custo por Mensagem: R$ ${previousSnapshot.cost_per_result}
    - Volume de Conversas: ${previousSnapshot.results_count}
    - CTR (Link): ${previousSnapshot.ctr}%
    - Frequência: ${previousSnapshot.frequency}
    - Prioridade: ${previousPriority}

    VOCÊ DEVE IDENTIFICAR:
    1. O que piorou (se houver).
    2. O que melhorou (se houver).
    3. Tendências específicas:
       - Aumento do custo por resultado?
       - Queda no volume?
       - Queda no CTR?
       - Aumento de frequência?
    4. Mudança de prioridade (subiu, caiu ou permaneceu igual).

    REGRAS DO TEXTO:
    - O título deve ser: "Resumo da mudança desde a última atualização"
    - O texto deve ser curto, claro e orientado à decisão.
    - Use bullet points se necessário.
    - Máximo de 150 palavras.
    - Considere os limites do tipo de público (${params.label}) ao avaliar se as mudanças de custo e CTR são críticas.
  `;

  try {
    const response = await callGeminiWithRetry(
      model,
      prompt,
      {}
    );
    return response.text || "";
  } catch (error) {
    console.error(`[AI] Error generating change summary for client ${clientData.id}:`, error);
    throw error;
  }
}

export async function generatePerformanceTrends(clientData: any, snapshots: any[]) {
  console.log(`[AI] Generating performance trends for client ${clientData.id} (${clientData.name})`);
  const model = "gemini-3-flash-preview";
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

  const tipoPublico = clientData.tipo_publico || 'medio_popular';
  const params = AUDIENCE_PARAMS[tipoPublico] || AUDIENCE_PARAMS['medio_popular'];

  const snapshotsData = snapshots.map(s => ({
    date: s.data_coleta,
    spend: s.spend,
    results: s.results_count,
    cost_per_result: s.cost_per_result,
    ctr: s.ctr,
    frequency: s.frequency,
    impressions: s.impressions,
    clicks: s.clicks
  }));

  const prompt = `
    Você é um cientista de dados especializado em tráfego pago.
    Analise o histórico de métricas diárias deste cliente e identifique tendências e gere previsões automáticas.

    CLIENTE: ${clientData.name}
    SEGMENTO: ${clientData.segment}
    OBJETIVO: ${clientData.objective}
    TIPO DE PÚBLICO: ${params.label} (Categoria ${tipoPublico})

    HISTÓRICO DE MÉTRICAS (Últimos dias):
    ${JSON.stringify(snapshotsData, null, 2)}

    SUA TAREFA:
    1. Identificar tendências de crescimento ou queda em métricas chave (Custo por Mensagem, CTR, Frequência, Volume).
    2. Gerar previsões matemáticas simples baseadas na tendência atual (ex: "Se continuar subindo X% ao dia, chegará em Y em Z dias").
    3. Fornecer alertas proativos sobre saturação ou perda de eficiência.

    REGRAS DE NEGÓCIO PARA CUSTO POR MENSAGEM (PÚBLICO ${params.label}):
    - Excelente: até R$ ${params.costExcellent.toFixed(2)}
    - Aceitável: de R$ ${params.costExcellent.toFixed(2)} a R$ ${params.costAcceptable.toFixed(2)}
    - Alerta Crítico: acima de R$ ${params.costAcceptable.toFixed(2)}
    
    REGRAS DE NEGÓCIO PARA CTR LINK (PÚBLICO ${params.label}):
    - Excelente: acima de ${params.ctrExcellent.toFixed(2)}%
    - Ok: de ${params.ctrAcceptable.toFixed(2)}% a ${params.ctrExcellent.toFixed(2)}%
    - Ruim (Problema no Criativo): abaixo de ${params.ctrAcceptable.toFixed(2)}%
    
    REGRAS DE NEGÓCIO PARA FREQUÊNCIA:
    - Faixa Ideal: 1,20 - 1,50.
    - Limite de Saturação: > 3,00. Acima disso indica saturação de criativo.

    Gere um relatório estruturado em JSON.
  `;

  try {
    const response = await callGeminiWithRetry(
      model,
      prompt,
      {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            tendencias_identificadas: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  metrica: { type: Type.STRING },
                  direcao: { type: Type.STRING, enum: ["subida", "queda", "estável"] },
                  percentual_mudanca: { type: Type.NUMBER },
                  periodo_analisado: { type: Type.STRING },
                  descricao: { type: Type.STRING }
                },
                required: ["metrica", "direcao", "percentual_mudanca", "descricao"]
              }
            },
            previsoes: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  titulo: { type: Type.STRING },
                  descricao: { type: Type.STRING },
                  valor_estimado: { type: Type.STRING },
                  prazo_dias: { type: Type.NUMBER },
                  nivel_confianca: { type: Type.STRING, enum: ["Alta", "Média", "Baixa"] }
                },
                required: ["titulo", "descricao", "valor_estimado", "prazo_dias"]
              }
            },
            alertas_proativos: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  tipo: { type: Type.STRING, enum: ["saturação", "eficiência", "custo", "volume"] },
                  gravidade: { type: Type.STRING, enum: ["crítica", "atenção", "informativa"] },
                  mensagem: { type: Type.STRING },
                  sugestao: { type: Type.STRING }
                },
                required: ["tipo", "gravidade", "mensagem", "sugestao"]
              }
            },
            resumo_executivo: { type: Type.STRING }
          },
          required: ["tendencias_identificadas", "previsoes", "alertas_proativos", "resumo_executivo"]
        }
      }
    );

    console.log(`[AI] Performance trends generated successfully for client ${clientData.id}`);
    return JSON.parse(response.text || "{}");
  } catch (error) {
    console.error(`[AI] Error generating performance trends for client ${clientData.id}:`, error);
    throw error;
  }
}
