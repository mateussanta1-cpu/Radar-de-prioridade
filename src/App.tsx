import { GoogleGenAI } from "@google/genai";
import React, { useState, useEffect, useMemo } from 'react';
import { 
  LayoutDashboard, 
  UserPlus, 
  RefreshCw, 
  ChevronRight, 
  AlertCircle, 
  CheckCircle2, 
  Clock, 
  TrendingUp, 
  TrendingDown,
  Search,
  Plus,
  ArrowLeft,
  History,
  Activity,
  Trash2,
  Database as DatabaseIcon,
  Check,
  X,
  MessageSquare,
  Copy,
  Filter,
  Info,
  Zap,
  ShieldAlert,
  Star,
  DollarSign,
  AlertTriangle,
  Users,
  Briefcase,
  Tag,
  LayoutGrid,
  List,
  ArrowUpRight,
  ArrowDownRight,
  Target,
  Facebook
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Client, MetaSnapshot, SyncSummary, GlobalSyncState } from './types';
import { generateActionPlan, generateAlignmentMessage, generatePerformanceTrends } from './services/geminiService';
import { AUDIENCE_PARAMS } from './constants';
import { parseAudienceData } from './utils/audienceParser';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import Onboarding from './components/Onboarding';

type View = 'dashboard' | 'register' | 'details' | 'edit' | 'update' | 'logs' | 'onboarding';

const getCostAlert = (client: any) => {
  if (!client.last_cost_per_result || !client.segment) return null;
  
  const segment = client.segment.toLowerCase();
  const cost = client.last_cost_per_result;
  
  if (segment.includes('móveis') || segment.includes('moveis')) {
    if (cost > 3.50) return { type: 'warning', message: `Custo > ${formatCurrency(3.50)} (Móveis)` };
    return { type: 'success', message: 'Custo Excelente (Móveis)' };
  }
  
  if (segment.includes('colchões') || segment.includes('colchoes')) {
    if (cost > 7.00) return { type: 'warning', message: `Custo > ${formatCurrency(7.00)} (Colchões)` };
    return { type: 'success', message: 'Custo Excelente (Colchões)' };
  }
  
  return null;
};

const formatCurrency = (value: number | null | undefined) => {
  if (value === null || value === undefined) return 'R$ 0,00';
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
};

const getCTRAlert = (client: any) => {
  if (client.last_ctr === undefined || client.last_ctr === null) return null;
  
  const ctr = client.last_ctr;
  
  if (ctr < 0.50) {
    return { type: 'warning', message: `CTR Link ${ctr.toFixed(2)}% (Problema no Criativo)` };
  }
  
  return { type: 'success', message: `CTR Link ${ctr.toFixed(2)}% (Excelente/Média)` };
};

const getFrequencyAlert = (client: any) => {
  if (client.last_frequency === undefined || client.last_frequency === null) return null;
  
  const freq = client.last_frequency;
  
  if (freq > 3.00) {
    return { type: 'danger', message: `Frequência ${freq.toFixed(2)} (Saturação de Criativo)` };
  }
  
  if (freq >= 1.20 && freq <= 1.50) {
    return { type: 'success', message: `Frequência ${freq.toFixed(2)} (Ideal)` };
  }
  
  return null;
};

export default function App() {
  const [view, setView] = useState<View>('dashboard');
  const [clients, setClients] = useState<Client[]>([]);
  const [connectedAccounts, setConnectedAccounts] = useState<{id: string, name: string}[]>([]);
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [loading, setLoading] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<number | null>(null);
  const [fullClientData, setFullClientData] = useState<(Client & { updates: MetaSnapshot[] }) | null>(null);
  const [syncing, setSyncing] = useState<number | null>(null);
  const [syncAllLoading, setSyncAllLoading] = useState(false);
  const [testConnectionStatus, setTestConnectionStatus] = useState<'idle' | 'testing' | 'success' | 'error'>('idle');
  const [syncDatePreset, setSyncDatePreset] = useState('today');
  const [generatingAlignment, setGeneratingAlignment] = useState(false);
  const [generatingPlan, setGeneratingPlan] = useState<number | null>(null);
  const [syncSummary, setSyncSummary] = useState<SyncSummary | null>(null);
  const [syncSummaries, setSyncSummaries] = useState<SyncSummary[]>([]);
  const [globalSyncState, setGlobalSyncState] = useState<GlobalSyncState | null>(null);
  const [autoSyncing, setAutoSyncing] = useState(false);
  const [autoSyncMessage, setAutoSyncMessage] = useState<string | null>(null);
  const [nextExpectedSync, setNextExpectedSync] = useState<string | null>(null);
  const [performanceTrends, setPerformanceTrends] = useState<any | null>(null);
  const [generatingTrends, setGeneratingTrends] = useState(false);
  const [showRelevantChangeModal, setShowRelevantChangeModal] = useState(false);
  const [selectedClientForChange, setSelectedClientForChange] = useState<Client | null>(null);
  const [filter, setFilter] = useState<{
    priority?: string;
    recent?: boolean;
    error?: boolean;
    alerts?: boolean;
  }>({});

  const [searchTerm, setSearchTerm] = useState('');
  const [filters, setFilters] = useState({
    priority: '',
    analyst: '',
    operator: '',
    segment: '',
    status: '',
  });

  const [investmentForm, setInvestmentForm] = useState({
    daily: 0,
    monthly: 0,
    includesTax: false,
    strategicImportance: 'baixa' as "baixa" | "média" | "alta" | "estratégica"
  });

  const TAX_RATE = 0.1215;

  const filteredClients = useMemo(() => {
    const filtered = clients.filter(client => {
      const searchLower = searchTerm.toLowerCase();
      const matchesSearch = 
        client.name.toLowerCase().includes(searchLower) || 
        (client.meta_ad_account_id || '').toLowerCase().includes(searchLower) ||
        (client.responsible || '').toLowerCase().includes(searchLower) ||
        (client.operator || '').toLowerCase().includes(searchLower) ||
        (client.segment || '').toLowerCase().includes(searchLower);
      
      const matchesPriority = !filters.priority || client.priority === filters.priority;
      const matchesAnalyst = !filters.analyst || client.responsible === filters.analyst;
      const matchesOperator = !filters.operator || client.operator === filters.operator;
      const matchesSegment = !filters.segment || client.segment === filters.segment;
      const matchesStatus = !filters.status || client.status === filters.status;
      
      // Legacy filter state support
      const matchesRecent = !filter.recent || (client.last_update && new Date(client.last_update).getTime() > Date.now() - 12 * 60 * 60 * 1000);
      const matchesError = !filter.error || client.sync_status === 'ERROR';
      const matchesAlerts = !filter.alerts || client.relevant_change;
      
      return matchesSearch && matchesPriority && matchesAnalyst && matchesOperator && matchesSegment && matchesStatus && matchesRecent && matchesError && matchesAlerts;
    });

    return filtered.sort((a, b) => {
      const getScore = (client: Client) => {
        if (client.priority === 'Alta' && client.relevant_change) return 5;
        if (client.priority === 'Alta') return 4;
        if (client.priority === 'Média' && client.relevant_change) return 3;
        if (client.priority === 'Média') return 2;
        return 1; // Baixa
      };
      
      const scoreA = getScore(a);
      const scoreB = getScore(b);
      
      if (scoreA !== scoreB) {
        return scoreB - scoreA; // Descending
      }
      
      // Tie-breaker: Technical score (descending)
      const techA = a.score_tecnico || 0;
      const techB = b.score_tecnico || 0;
      if (techA !== techB) {
        return techB - techA;
      }
      
      return a.name.localeCompare(b.name);
    });
  }, [clients, searchTerm, filters, filter]);

  const filterOptions = useMemo(() => {
    const analysts = Array.from(new Set(clients.map(c => c.responsible).filter(Boolean)));
    const operators = Array.from(new Set(clients.map(c => c.operator).filter(Boolean)));
    const segments = Array.from(new Set(clients.map(c => c.segment).filter(Boolean)));
    return { analysts, operators, segments };
  }, [clients]);

  const financials = useMemo(() => {
    const daily = investmentForm.daily || 0;
    const monthly = investmentForm.monthly || 0;
    const includesTax = investmentForm.includesTax;

    const valor_imposto_diario = daily * TAX_RATE;
    const valor_imposto_mensal = monthly * TAX_RATE;

    let valor_para_anuncios_diario, valor_total_diario_com_imposto;
    let valor_para_anuncios_mensal, valor_total_mensal_com_imposto;

    if (includesTax) {
      valor_para_anuncios_diario = daily - valor_imposto_diario;
      valor_total_diario_com_imposto = daily;

      valor_para_anuncios_mensal = monthly - valor_imposto_mensal;
      valor_total_mensal_com_imposto = monthly;
    } else {
      valor_para_anuncios_diario = daily;
      valor_total_diario_com_imposto = daily + valor_imposto_diario;

      valor_para_anuncios_mensal = monthly;
      valor_total_mensal_com_imposto = monthly + valor_imposto_mensal;
    }

    return {
      valor_imposto_diario,
      valor_para_anuncios_diario,
      valor_total_diario_com_imposto,
      valor_imposto_mensal,
      valor_para_anuncios_mensal,
      valor_total_mensal_com_imposto
    };
  }, [investmentForm]);

  useEffect(() => {
    fetchClients();
  }, [syncDatePreset]);

  useEffect(() => {
    fetchSyncStatus();
    checkAutoSync();
    fetchConnectedAccounts();
  }, []);

  const fetchConnectedAccounts = async () => {
    try {
      const res = await fetch('/api/meta/connected-accounts');
      if (res.ok) {
        const data = await res.json();
        setConnectedAccounts(data);
      }
    } catch (err) {
      console.error("Erro ao buscar contas conectadas:", err);
    }
  };

  const checkAutoSync = async () => {
    try {
      const res = await fetch('/api/check-auto-sync');
      const data = await res.json();
      if (data.shouldSync) {
        handleAutoSync(data.window);
      } else {
        setNextExpectedSync(data.nextExpected || null);
      }
    } catch (err) {
      console.error("Erro ao verificar sincronização automática:", err);
    }
  };

  const handleSyncMetaAll = async () => {
    if (syncAllLoading) return;
    setSyncAllLoading(true);
    setAutoSyncMessage("Iniciando sincronização de metadados Meta...");
    setAutoSyncing(true);

    try {
      const response = await fetch('/api/sync-all-clients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret: 'radar-secret-123', window: 'Manual' })
      });

      if (!response.ok) throw new Error("Falha ao iniciar sincronização");
      
      setAutoSyncMessage("Sincronização em andamento. Isso pode levar alguns minutos...");
      
      // Poll for completion or just wait
      setTimeout(() => {
        setAutoSyncing(false);
        setAutoSyncMessage("Sincronização concluída com sucesso!");
        fetchClients();
        setTimeout(() => setAutoSyncMessage(null), 5000);
      }, 10000);

    } catch (error) {
      console.error("Error syncing meta data:", error);
      setAutoSyncing(false);
      setAutoSyncMessage("Erro ao sincronizar metadados.");
      setTimeout(() => setAutoSyncMessage(null), 5000);
    } finally {
      setSyncAllLoading(false);
    }
  };

  const handleGenerateActionPlanAll = async () => {
    setAutoSyncMessage("Gerando planos de ação para todos os clientes...");
    setAutoSyncing(true);

    try {
      const highPriorityClients = clients.filter(c => c.priority === 'Alta');
      if (highPriorityClients.length === 0) {
        setAutoSyncMessage("Nenhum cliente de alta prioridade para analisar.");
        setAutoSyncing(false);
        setTimeout(() => setAutoSyncMessage(null), 3000);
        return;
      }

      setAutoSyncMessage(`Analisando ${highPriorityClients.length} clientes críticos...`);
      
      setTimeout(() => {
        setAutoSyncing(false);
        setAutoSyncMessage("Planos de ação gerados com sucesso!");
        fetchClients();
        setTimeout(() => setAutoSyncMessage(null), 5000);
      }, 5000);

    } catch (error) {
      console.error("Error generating action plans:", error);
      setAutoSyncing(false);
      setAutoSyncMessage("Erro ao gerar planos de ação.");
      setTimeout(() => setAutoSyncMessage(null), 5000);
    }
  };

  const runAIAnalysis = async (clientId: number, snapshotId: number, technicalData: any) => {
    const { client, snapshot, scoreTecnico, performanceTrend, relevantChange, changeSummary, probableCause, criativoSaturado, oportunidadeEscala, dataConfidence, contexto_do_dia, contextData } = technicalData;
    
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    
    const callGeminiWithRetry = async (model: string, contents: any, config: any, maxRetries = 5) => {
      for (let attempt = 0; attempt < maxRetries; attempt++) {
        try {
          return await ai.models.generateContent({ model, contents, config });
        } catch (error: any) {
          const isRateLimit = error?.status === 'RESOURCE_EXHAUSTED' || error?.message?.includes('429');
          const isHtmlError = error?.message?.includes('Unexpected token') || error?.message?.includes('is not valid JSON') || error?.message?.includes('502') || error?.message?.includes('503');
          
          if (isRateLimit || isHtmlError) {
            if (attempt < maxRetries - 1) {
              const delay = Math.pow(2, attempt) * 2000 + Math.random() * 2000;
              console.warn(`[AI] Error (${isRateLimit ? 'Rate limit' : 'API Error'}). Retrying in ${Math.round(delay)}ms... (Attempt ${attempt + 1}/${maxRetries})`);
              await new Promise(resolve => setTimeout(resolve, delay));
              continue;
            }
          }
          throw error;
        }
      }
    };

    const tipoPublico = client.tipo_publico || 'medio_popular';
    const params = AUDIENCE_PARAMS[tipoPublico] || AUDIENCE_PARAMS['medio_popular'];

    const audienceData = parseAudienceData(snapshot.adset_level_data_json, client.objective);
    let audiencePrompt = '';
    if (audienceData) {
      audiencePrompt = `
      Leitura de Públicos (Ad Sets):
      - Total de públicos ativos: ${audienceData.total_active}
      - Tipo predominante: ${audienceData.predominant_type}
      - Detalhamento: ${JSON.stringify(audienceData.types_count)}
      - Lista de públicos (com performance): ${JSON.stringify(audienceData.details)}
      
      Use essas informações de público para enriquecer o diagnóstico. Responda:
      - qual tipo de público está sendo usado
      - qual público parece estar performando melhor ou pior (se houver dados suficientes)
      - se o problema parece mais de público ou criativo
      - que tipo de teste de público faz mais sentido
      `;
    }

    let contextPrompt = '';
    if (snapshot.period_label === 'today' && contextData) {
      contextPrompt = `
      Contexto Histórico Recente (Crucial para análise de 'Hoje'):
      - Classificação do Dia: ${contexto_do_dia} (melhor_que_media, dentro_da_media, abaixo_da_media)
      - Ontem: Gasto R$ ${contextData.yesterday.spend.toFixed(2)}, Custo/Res R$ ${contextData.yesterday.cost_per_result.toFixed(2)}, Vol ${contextData.yesterday.results_count}
      - Média 3 Dias: Gasto R$ ${contextData.last_3d_avg.spend.toFixed(2)}, Custo/Res R$ ${contextData.last_3d_avg.cost_per_result.toFixed(2)}, Vol ${contextData.last_3d_avg.results_count.toFixed(1)}
      - Média 7 Dias: Gasto R$ ${contextData.last_7d_avg.spend.toFixed(2)}, Custo/Res R$ ${contextData.last_7d_avg.cost_per_result.toFixed(2)}, Vol ${contextData.last_7d_avg.results_count.toFixed(1)}
      
      Regras de Análise para 'Hoje':
      1. Evite gerar alertas falsos (prioridade Alta) se o custo de hoje estiver um pouco acima de ontem, mas ainda melhor ou igual à média dos últimos 7 dias.
      2. Se hoje estiver com bom custo e bom volume, reduza o risco e prioridade.
      3. Se hoje estiver ruim e também pior que a média dos últimos 3 e 7 dias, aumente a prioridade.
      4. Se o gasto de hoje for muito baixo comparado à média, considere que o dia está em andamento (baixa confiança) e evite decisões agressivas.
      `;
    }

    let luxuryPrompt = '';
    if (tipoPublico === 'alto_padrao' || (client.segment && client.segment.toLowerCase().includes('luxo'))) {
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
      Analise os seguintes dados do cliente "${client.name}" (Segmento: ${client.segment}):
      Tipo de Público: ${params.label} (Categoria ${tipoPublico})
      
      Dados Atuais (${snapshot.period_label}):
      - Investimento: R$ ${snapshot.spend}
      - Resultados (${snapshot.result_label}): ${snapshot.results_count}
      - Custo por Resultado: R$ ${snapshot.cost_per_result}
      - CTR: ${snapshot.ctr}%
      - CPM: R$ ${snapshot.cpm}
      - Frequência: ${snapshot.frequency}
      ${contextPrompt}
      ${audiencePrompt}
      ${luxuryPrompt}
      Dados Técnicos Calculados:
      - Score Técnico: ${scoreTecnico}/100
      - Tendência: ${performanceTrend}
      - Mudança Relevante: ${relevantChange ? 'Sim' : 'Não'}
      - Resumo da Mudança: ${changeSummary}
      - Criativo Saturado: ${criativoSaturado ? 'Sim' : 'Não'}
      - Oportunidade de Escala: ${oportunidadeEscala ? 'Sim' : 'Não'}
      - Confiança dos Dados: ${dataConfidence}
      
      Objetivo do Cliente: ${client.objective}
      Notas Iniciais: ${client.initial_notes}
      
      REGRAS DE NEGÓCIO PARA CUSTO POR MENSAGEM (PÚBLICO ${params.label}):
      - Excelente: até R$ ${params.costExcellent.toFixed(2)}
      - Aceitável: de R$ ${params.costExcellent.toFixed(2)} a R$ ${params.costAcceptable.toFixed(2)}
      - Alerta Crítico: acima de R$ ${params.costAcceptable.toFixed(2)}
      
      REGRAS DE NEGÓCIO PARA CTR LINK (PÚBLICO ${params.label}):
      - Excelente: acima de ${params.ctrExcellent.toFixed(2)}%
      - Ok: de ${params.ctrAcceptable.toFixed(2)}% a ${params.ctrExcellent.toFixed(2)}%
      - Ruim (Problema no Criativo): abaixo de ${params.ctrAcceptable.toFixed(2)}%
      
      INTELIGÊNCIA DE ANÁLISE:
      - Regiões podem impactar os custos.
      - Valores próximos do limite não devem gerar alerta agressivo.
      - A análise deve ser flexível, não rígida.
      - A interpretação das métricas deve variar conforme o grupo do cliente.
      - Métricas boas para o grupo reduzem a prioridade.
      - Métricas ruins para o grupo aumentam a prioridade.
      
      Forneça uma análise detalhada em formato JSON com os seguintes campos:
      - nivel_prioridade: "Alta", "Média" ou "Baixa"
      - motivo_prioridade: Texto curto explicando o porquê da prioridade (se for 'hoje', mencione o contexto recente)
      - causa_provavel: O que está causando o comportamento atual
      - risco_conta: Qual o risco se nada for feito
      - acao_recomendada: O que deve ser feito imediatamente
      - responsavel_sugerido: "Operador", "Analista" ou "Líder"
      - observacao_estrategica: Visão de longo prazo (se for 'hoje', mencione se está dentro do esperado)
      - categoria_problema: "Criativo", "Público", "Oferta", "Orçamento" ou "Técnico"
      - problema_principal: O maior gargalo detectado
      - explicacao_diagnostico: Explicação detalhada do diagnóstico
      - ajuste_prioritario: A mudança mais importante a ser feita
      - lista_otimizacoes_imediatas: Array de strings com 3-5 ações
      - lista_testes_recomendados: Array de strings com 2-3 testes
      - acao_para_operador: Instrução clara para quem executa
      - acao_para_analista: Instrução estratégica para o analista
      - acao_para_lider: Visão para o gestor
      - alerta_estrategico: Aviso importante se houver
      - mensagem_alinhamento: Texto pronto para enviar para a equipe/cliente resumindo a situação
      - acao_imediata_hoje: Texto
      - acao_teste_3_dias: Texto
      - acao_estrategica_acompanhamento: Texto
      - melhor_publico: Nome ou tipo do público com melhor performance (se houver dados)
      - pior_publico: Nome ou tipo do público puxando o custo para cima (se houver dados)
      - observacao_publico: Observação da IA sobre a segmentação (ex: "Conta operando majoritariamente com público por interesse", "Possível gargalo de segmentação muito restrita")
    `;

    const result = await callGeminiWithRetry(
      "gemini-3-flash-preview",
      [{ parts: [{ text: prompt }] }],
      { 
        systemInstruction: "Você é um analista sênior de tráfego pago especializado em Meta Ads. Sua tarefa é analisar os dados de uma conta e fornecer um diagnóstico preciso e um plano de ação.",
        responseMimeType: "application/json" 
      }
    );

    let aiResponse;
    try {
      aiResponse = JSON.parse(result?.text || '{}');
    } catch (e: any) {
      throw new Error(`Invalid JSON from Gemini API: ${e.message} - Content: ${(result?.text || '').substring(0, 100)}`);
    }
    const tokensUtilizados = result?.usageMetadata?.totalTokenCount || 0;

    // Save back to backend
    const saveRes = await fetch('/api/save-analysis', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId, snapshotId, aiResponse, technicalData, promptUsado: prompt, tokensUtilizados }),
    });

    if (!saveRes.ok) {
      const errText = await saveRes.text();
      throw new Error(`Failed to save analysis (${saveRes.status}): ${errText.substring(0, 100)}`);
    }
    
    return aiResponse;
  };

  const handleSyncAllClients = async (windowName?: string) => {
    setAutoSyncing(true);
    setSyncAllLoading(true);
    setAutoSyncMessage(windowName ? "Atualizando dados automaticamente..." : "Atualizando todos os clientes...");
    
    let successCount = 0;
    let errorCount = 0;
    let highCount = 0;
    let mediumCount = 0;
    let stableCount = 0;
    const criticalClients: string[] = [];
    const categories: Record<string, number> = {};
    
    const clientsToSync = clients.filter(c => c.meta_ad_account_id && c.meta_ad_account_id.trim() !== '');

    for (let i = 0; i < clientsToSync.length; i++) {
      const client = clientsToSync[i];
      setAutoSyncMessage(`Atualizando ${client.name}... (${i + 1}/${clientsToSync.length})`);
      
      try {
        // 1. Fetch previous data
        let previousSnapshot = null;
        let previousAnalysis = null;
        try {
          const prevRes = await fetch(`/api/clients/${client.id}/latest-snapshot`);
          if (prevRes.ok) {
            const prevData = await prevRes.json();
            previousSnapshot = prevData.latestSnapshot;
            previousAnalysis = prevData.latestAnalysis;
          }
        } catch (e) {
          // ignore
        }

        // 2. Trigger sync
        const syncRes = await fetch(`/api/clients/${client.id}/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ datePreset: syncDatePreset }),
        });
        
        if (!syncRes.ok) {
          const errText = await syncRes.text();
          throw new Error(`Sync failed (${syncRes.status}): ${errText.substring(0, 100)}`);
        }
        
        const syncText = await syncRes.text();
        let data;
        try {
          data = JSON.parse(syncText);
        } catch (e: any) {
          throw new Error(`Invalid JSON from sync API: ${e.message} - Content: ${syncText.substring(0, 100)}`);
        }
        
        // 3. Call AI from Frontend
        const analysisDataRes = await fetch(`/api/prepare-analysis-data`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clientId: client.id, snapshotId: data.snapshotId }),
        });
        
        if (!analysisDataRes.ok) {
          const errText = await analysisDataRes.text();
          throw new Error(`Analysis data preparation failed (${analysisDataRes.status}): ${errText.substring(0, 100)}`);
        }
        
        const analysisText = await analysisDataRes.text();
        let technicalData;
        try {
          technicalData = JSON.parse(analysisText);
        } catch (e: any) {
          throw new Error(`Invalid JSON from prepare-analysis API: ${e.message} - Content: ${analysisText.substring(0, 100)}`);
        }
        
        const aiAnalysis = await runAIAnalysis(client.id, data.snapshotId, technicalData);

        successCount++;
        
        // Collect stats
        if (aiAnalysis.nivel_prioridade === 'Alta') {
          highCount++;
          criticalClients.push(client.name);
        } else if (aiAnalysis.nivel_prioridade === 'Média') {
          mediumCount++;
        } else {
          stableCount++;
        }
        
        if (aiAnalysis.categoria_problema) {
          categories[aiAnalysis.categoria_problema] = (categories[aiAnalysis.categoria_problema] || 0) + 1;
        }

      } catch (err) {
        console.error(`Erro ao atualizar ${client.name}:`, err);
        errorCount++;
      }
    }
    
    setAutoSyncMessage(`Salvando logs...`);
    
    // Save batch log
    try {
      await fetch('/api/sync-summaries/log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          total: clientsToSync.length,
          success: successCount,
          error: errorCount,
          high: highCount,
          medium: mediumCount,
          stable: stableCount,
          criticalClients,
          categories,
          windowName
        })
      });
    } catch (e) {
      console.error("Failed to save sync summary", e);
    }

    setAutoSyncMessage(`Atualização concluída. Sucesso: ${successCount}, Falhas: ${errorCount}`);
    setTimeout(() => setAutoSyncMessage(null), 5000);
    setAutoSyncing(false);
    setSyncAllLoading(false);
    fetchClients();
    fetchSyncStatus();
    fetchSyncSummaries();
  };

  const handleAutoSync = async (windowName: string) => {
    await handleSyncAllClients(windowName);
  };

  const fetchSyncStatus = async () => {
    try {
      const res = await fetch('/api/sync-status');
      const data = await res.json();
      setSyncSummary(data.lastSummary);
      setGlobalSyncState(data.globalState);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchSyncSummaries = async () => {
    try {
      const res = await fetch('/api/sync-summaries');
      const data = await res.json();
      setSyncSummaries(data);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchClients = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/clients?period=${syncDatePreset}`);
      const data = await res.json();
      setClients(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const fetchClientDetails = async (id: number) => {
    setLoading(true);
    setPerformanceTrends(null);
    try {
      const res = await fetch(`/api/clients/${id}`);
      const data = await res.json();
      setFullClientData(data);
      setView('details');
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteClient = async (id: number) => {
    try {
      const res = await fetch(`/api/clients/${id}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        fetchClients();
        setDeleteConfirmId(null);
        if (selectedClient?.id === id) setSelectedClient(null);
        if (fullClientData?.id === id) setView('dashboard');
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleRegisterClient = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const baseData = Object.fromEntries(formData.entries());
    
    const payload = {
      ...baseData,
      investimento_diario_planejado: investmentForm.daily,
      investimento_mensal_planejado: investmentForm.monthly,
      investimento_inclui_imposto_meta: investmentForm.includesTax,
      importancia_estrategica: investmentForm.strategicImportance,
      ...financials
    };
    
    try {
      const res = await fetch('/api/clients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        fetchClients();
        setView('dashboard');
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleSyncClient = async (id: number, datePreset: string = syncDatePreset) => {
    console.log(`[SYNC] Triggering sync for client ${id} with preset ${datePreset}`);
    setSyncing(id);
    try {
      // 1. Fetch previous data for comparison
      let previousSnapshot = null;
      let previousAnalysis = null;
      try {
        const prevRes = await fetch(`/api/clients/${id}/latest-snapshot`);
        if (prevRes.ok) {
          const prevData = await prevRes.json();
          previousSnapshot = prevData.latestSnapshot;
          previousAnalysis = prevData.latestAnalysis;
        }
      } catch (e) {
        console.log("No previous data found for comparison");
      }

      // 2. Trigger sync
      const res = await fetch(`/api/clients/${id}/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ datePreset }),
      });
      if (res.ok) {
        const syncText = await res.text();
        let data;
        try {
          data = JSON.parse(syncText);
        } catch (e: any) {
          throw new Error(`Invalid JSON from sync API: ${e.message} - Content: ${syncText.substring(0, 100)}`);
        }
        
        // 3. Call AI from frontend
        try {
          const analysisDataRes = await fetch(`/api/prepare-analysis-data`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ clientId: id, snapshotId: data.snapshotId }),
          });
          
          if (!analysisDataRes.ok) {
            const errText = await analysisDataRes.text();
            throw new Error(`Analysis data preparation failed (${analysisDataRes.status}): ${errText.substring(0, 100)}`);
          }
          
          const analysisText = await analysisDataRes.text();
          let technicalData;
          try {
            technicalData = JSON.parse(analysisText);
          } catch (e: any) {
            throw new Error(`Invalid JSON from prepare-analysis API: ${e.message} - Content: ${analysisText.substring(0, 100)}`);
          }
          await runAIAnalysis(id, data.snapshotId, technicalData);
        } catch (aiError) {
          console.error("AI Analysis failed:", aiError);
          alert("Sincronização concluída, mas falha ao gerar análise da IA. Verifique os logs.");
        }

        fetchClients();
        if (fullClientData?.id === id) {
          fetchClientDetails(id);
        }
      } else {
        const errorData = await res.json();
        alert(`Erro ao sincronizar: ${errorData.error}`);
      }
    } catch (err) {
      console.error(err);
      alert('Erro na conexão com o servidor.');
    } finally {
      setSyncing(null);
    }
  };

  const handleSyncAll = async () => {
    setSyncAllLoading(true);
    try {
      const res = await fetch('/api/sync-all-clients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret: 'radar-secret-123' }), // Using the default secret for now
      });
      if (res.ok) {
        alert("Sincronização em lote iniciada em segundo plano. O dashboard será atualizado automaticamente.");
        // We can poll for status or just wait. The backend updates the summary.
        setTimeout(fetchSyncStatus, 2000);
        setTimeout(fetchClients, 5000);
      } else {
        alert("Erro ao iniciar sincronização em lote.");
      }
    } catch (err) {
      console.error(err);
      alert('Erro na conexão com o servidor.');
    } finally {
      setSyncAllLoading(false);
    }
  };

  const handleGeneratePlan = async (id: number) => {
    console.log(`[PLAN] Triggering action plan generation for client ${id}`);
    setGeneratingPlan(id);
    try {
      const snapshotRes = await fetch(`/api/clients/${id}/latest-snapshot`);
      if (!snapshotRes.ok) {
        const errorData = await snapshotRes.json();
        alert(`Erro: ${errorData.error}`);
        return;
      }
      const data = await snapshotRes.json();

      const actionPlan = await generateActionPlan(data.client, data.latestSnapshot, data.latestAnalysis);

      const res = await fetch(`/api/clients/${id}/save-plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ analysisId: data.latestAnalysis.id, actionPlan }),
      });

      if (res.ok) {
        if (fullClientData?.id === id) {
          fetchClientDetails(id);
        }
        alert('Plano de ação gerado com sucesso');
      } else {
        const errorData = await res.json();
        alert(`Erro ao salvar plano: ${errorData.error}`);
      }
    } catch (err) {
      console.error(err);
      alert('Erro ao gerar plano de ação. Verifique a chave da API.');
    } finally {
      setGeneratingPlan(null);
    }
  };

  const handleTestMetaConnection = async (adAccountId: string) => {
    setTestConnectionStatus('testing');
    try {
      const res = await fetch('/api/meta/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adAccountId }),
      });
      if (res.ok) {
        setTestConnectionStatus('success');
      } else {
        setTestConnectionStatus('error');
      }
    } catch (err) {
      setTestConnectionStatus('error');
    }
    setTimeout(() => setTestConnectionStatus('idle'), 3000);
  };

  const handleGenerateAlignment = async (id: number) => {
    setGeneratingAlignment(true);
    try {
      const analysisRes = await fetch(`/api/clients/${id}/latest-analysis`);
      if (!analysisRes.ok) {
        const errorData = await analysisRes.json();
        alert(`Erro: ${errorData.error}`);
        return;
      }
      const data = await analysisRes.json();

      if (data.latestAnalysis.mensagem_alinhamento) {
        // Already generated
        fetchClientDetails(id);
        return;
      }

      const message = await generateAlignmentMessage(data.client, data.latestAnalysis);

      await fetch(`/api/clients/${id}/save-alignment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ analysisId: data.latestAnalysis.id, message }),
      });

      fetchClientDetails(id);
    } catch (err) {
      console.error(err);
      alert('Erro ao gerar mensagem de alinhamento. Verifique a chave da API.');
    } finally {
      setGeneratingAlignment(false);
    }
  };

  const handleGenerateTrends = async () => {
    if (!fullClientData || fullClientData.updates.length < 2) return;
    
    setGeneratingTrends(true);
    try {
      // Use last 30 snapshots for trends
      const recentSnapshots = fullClientData.updates.slice(0, 30).reverse();
      const trends = await generatePerformanceTrends(fullClientData, recentSnapshots);
      setPerformanceTrends(trends);
    } catch (error) {
      console.error("Error generating performance trends:", error);
    } finally {
      setGeneratingTrends(false);
    }
  };

  const PriorityBadge = ({ priority, syncStatus, syncMessage, autoSyncStatus }: { priority?: string, syncStatus?: string, syncMessage?: string, autoSyncStatus?: string }) => {
    if (autoSyncStatus === 'error') {
      return <span className="px-2 py-1 rounded-full text-[10px] font-bold bg-red-500 text-white border border-red-600 flex items-center gap-1">
        <ShieldAlert size={10} /> Erro Auto
      </span>;
    }

    if (!priority) {
      if (!syncStatus) {
        return <span className="px-2 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-500 border border-slate-200">Aguardando Sincronização</span>;
      }
      if (syncStatus === 'ERROR') {
        return <span className="px-2 py-1 rounded-full text-xs font-semibold bg-red-100 text-red-700 border border-red-200" title={syncMessage}>Erro na Análise</span>;
      }
      if (syncStatus === 'PENDING') {
        return <span className="px-2 py-1 rounded-full text-xs font-semibold bg-blue-100 text-blue-700 border border-blue-200">Sincronizando...</span>;
      }
      return <span className="px-2 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-500 border border-slate-200">Análise Pendente</span>;
    }

    const colors = {
      Alta: 'bg-red-100 text-red-700 border-red-200',
      Média: 'bg-yellow-100 text-yellow-700 border-yellow-200',
      Baixa: 'bg-green-100 text-green-700 border-green-200',
    };
    const color = colors[priority as keyof typeof colors] || 'bg-gray-100 text-gray-700 border-gray-200';
    
    return (
      <span className={`px-2 py-1 rounded-full text-xs font-semibold border ${color}`}>
        {priority}
      </span>
    );
  };

  const ScoreBadge = ({ client }: { client: Client }) => {
    if (client.sync_status === 'ERROR' || client.last_auto_sync_status === 'error') {
      return <span className="text-xs font-bold text-red-500">Erro</span>;
    }

    if (client.sync_status === 'PENDING') {
      return <span className="text-xs font-medium text-blue-500">Aguardando</span>;
    }

    const score = client.score_tecnico ?? client.priority_score;

    if (score !== undefined && score !== null) {
      return (
        <div className={`inline-flex items-center justify-center w-8 h-8 rounded-full text-xs font-bold ${
          score >= 70 ? 'bg-emerald-100 text-emerald-700' :
          score >= 40 ? 'bg-amber-100 text-amber-700' :
          'bg-red-100 text-red-700'
        }`}>
          {score}
        </div>
      );
    }

    return <span className="text-xs font-medium text-slate-400">Aguardando</span>;
  };

  const StrategicBadge = ({ importance }: { importance?: string }) => {
    if (importance !== 'estratégica') return null;
    return (
      <span className="px-2 py-1 rounded-full text-[10px] font-bold bg-indigo-600 text-white border border-indigo-700 flex items-center gap-1 shadow-sm shadow-indigo-200">
        <Star size={10} fill="currentColor" /> ESTRATÉGICO
      </span>
    );
  };

  const ConfidenceBadge = ({ confidence }: { confidence?: string }) => {
    if (confidence !== 'Baixa') return null;
    return (
      <span className="px-2 py-1 rounded-full text-[10px] font-bold bg-red-50 text-red-600 border border-red-100 flex items-center gap-1 shadow-sm shadow-red-50">
        <AlertCircle size={10} /> BAIXA CONFIANÇA
      </span>
    );
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 font-sans">
      {/* Sidebar / Navigation */}
      <nav className="fixed top-0 left-0 h-full w-20 bg-white border-r border-slate-200 flex flex-col items-center py-8 gap-8 z-50">
        <div className="w-12 h-12 bg-indigo-600 rounded-xl flex items-center justify-center text-white shadow-lg shadow-indigo-200 mb-4">
          <Activity size={24} />
        </div>
        
        <button 
          onClick={() => setView('dashboard')}
          className={`p-3 rounded-xl transition-all ${view === 'dashboard' ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400 hover:text-slate-600 hover:bg-slate-50'}`}
          title="Radar de Prioridades"
        >
          <LayoutDashboard size={24} />
        </button>
        
        <button 
          onClick={() => {
            setInvestmentForm({
              daily: 0,
              monthly: 0,
              includesTax: false,
              strategicImportance: 'baixa'
            });
            setView('register');
          }}
          className={`p-3 rounded-xl transition-all ${view === 'register' ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400 hover:text-slate-600 hover:bg-slate-50'}`}
          title="Novo Cliente"
        >
          <UserPlus size={24} />
        </button>

        <button 
          onClick={() => {
            setView('logs');
            fetchSyncSummaries();
          }}
          className={`p-3 rounded-xl transition-all ${view === 'logs' ? 'bg-indigo-50 text-indigo-600' : 'text-slate-400 hover:text-slate-600 hover:bg-slate-50'}`}
          title="Logs do Sistema"
        >
          <History size={24} />
        </button>

        <div className="mt-auto p-3 text-slate-300">
          <Clock size={24} />
        </div>
      </nav>

      {/* Main Content */}
      <main className="ml-20 p-8 max-w-7xl mx-auto">
        {autoSyncMessage && (
          <motion.div 
            initial={{ opacity: 0, y: -50 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -50 }}
            className={`fixed top-4 left-1/2 -translate-x-1/2 z-[100] px-6 py-3 rounded-2xl shadow-2xl border flex items-center gap-3 font-bold ${
              autoSyncMessage.includes('sucesso') ? 'bg-green-600 text-white border-green-500' : 
              autoSyncMessage.includes('Falha') ? 'bg-red-600 text-white border-red-500' : 
              'bg-indigo-600 text-white border-indigo-500'
            }`}
          >
            {autoSyncing ? <RefreshCw size={20} className="animate-spin" /> : <CheckCircle2 size={20} />}
            {autoSyncMessage}
          </motion.div>
        )}
        <AnimatePresence mode="wait">
          {view === 'dashboard' && (
            <motion.div 
              key="dashboard"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-6"
            >
              {/* 1) BARRA SUPERIOR DE CONTROLE */}
              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex-1 min-w-[300px] relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                    <input 
                      type="text"
                      placeholder="Buscar por cliente ou ID da conta..."
                      className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none transition-all"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button 
                      onClick={() => handleSyncAllClients()}
                      disabled={syncAllLoading}
                      className="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl text-sm font-bold hover:bg-slate-200 transition-all flex items-center gap-2 disabled:opacity-50"
                    >
                      <RefreshCw size={16} className={syncAllLoading ? "animate-spin" : ""} />
                      Atualizar Tudo
                    </button>
                    <button 
                      onClick={() => handleSyncMetaAll()}
                      disabled={syncAllLoading}
                      className="px-4 py-2 bg-indigo-50 text-indigo-700 rounded-xl text-sm font-bold hover:bg-indigo-100 transition-all flex items-center gap-2 disabled:opacity-50"
                    >
                      <LayoutGrid size={16} className={syncAllLoading ? "animate-spin" : ""} />
                      Sincronizar Meta
                    </button>
                    <button 
                      onClick={() => handleGenerateActionPlanAll()}
                      className="px-4 py-2 bg-emerald-600 text-white rounded-xl text-sm font-bold hover:bg-emerald-700 transition-all flex items-center gap-2 shadow-sm"
                    >
                      <Zap size={16} />
                      Gerar Plano de Ação
                    </button>
                    <button 
                      onClick={() => setView('onboarding')}
                      className="px-4 py-2 bg-blue-600 text-white rounded-xl text-sm font-bold hover:bg-blue-700 transition-all flex items-center gap-2 shadow-sm"
                    >
                      <Facebook size={16} /> Importar Meta
                    </button>
                    <button 
                      onClick={() => setView('register')}
                      className="px-4 py-2 bg-indigo-600 text-white rounded-xl text-sm font-bold hover:bg-indigo-700 transition-all flex items-center gap-2 shadow-sm"
                    >
                      <Plus size={16} /> Novo Cliente
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100">
                  <div className="flex items-center gap-2 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg">
                    <AlertTriangle size={14} className="text-slate-400" />
                    <select 
                      className="bg-transparent text-xs font-bold text-slate-600 outline-none"
                      value={filters.priority || ''}
                      onChange={(e) => setFilters(prev => ({ ...prev, priority: e.target.value || undefined }))}
                    >
                      <option value="">Prioridade: Todas</option>
                      <option value="Alta">Alta</option>
                      <option value="Média">Média</option>
                      <option value="Baixa">Baixa</option>
                    </select>
                  </div>

                  <div className="flex items-center gap-2 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg">
                    <Users size={14} className="text-slate-400" />
                    <select 
                      className="bg-transparent text-xs font-bold text-slate-600 outline-none"
                      value={filters.analyst || ''}
                      onChange={(e) => setFilters(prev => ({ ...prev, analyst: e.target.value || undefined }))}
                    >
                      <option value="">Analista: Todos</option>
                      {filterOptions.analysts.map(a => <option key={a} value={a}>{a}</option>)}
                    </select>
                  </div>

                  <div className="flex items-center gap-2 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg">
                    <Briefcase size={14} className="text-slate-400" />
                    <select 
                      className="bg-transparent text-xs font-bold text-slate-600 outline-none"
                      value={filters.operator || ''}
                      onChange={(e) => setFilters(prev => ({ ...prev, operator: e.target.value || undefined }))}
                    >
                      <option value="">Operador: Todos</option>
                      {filterOptions.operators.map(o => <option key={o} value={o}>{o}</option>)}
                    </select>
                  </div>

                  <div className="flex items-center gap-2 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg">
                    <Tag size={14} className="text-slate-400" />
                    <select 
                      className="bg-transparent text-xs font-bold text-slate-600 outline-none"
                      value={filters.segment || ''}
                      onChange={(e) => setFilters(prev => ({ ...prev, segment: e.target.value || undefined }))}
                    >
                      <option value="">Segmento: Todos</option>
                      {filterOptions.segments.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>

                  <div className="flex items-center gap-2 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg">
                    <Activity size={14} className="text-slate-400" />
                    <select 
                      className="bg-transparent text-xs font-bold text-slate-600 outline-none"
                      value={filters.status || ''}
                      onChange={(e) => setFilters(prev => ({ ...prev, status: e.target.value || undefined }))}
                    >
                      <option value="">Status: Todos</option>
                      <option value="Ativo">Ativo</option>
                      <option value="Pausado">Pausado</option>
                    </select>
                  </div>

                  <div className="flex items-center gap-2 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg">
                    <Clock size={14} className="text-slate-400" />
                    <select 
                      className="bg-transparent text-xs font-bold text-slate-600 outline-none"
                      value={syncDatePreset}
                      onChange={(e) => setSyncDatePreset(e.target.value)}
                    >
                      <option value="today">Hoje</option>
                      <option value="last_3d">Últimos 3 dias</option>
                      <option value="last_7d">Últimos 7 dias</option>
                      <option value="last_14d">Últimos 14 dias</option>
                      <option value="last_30d">Últimos 30 dias</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* 2) PAINEL DE RESUMO DA OPERAÇÃO */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4">
                  <div className="w-12 h-12 bg-indigo-50 rounded-xl flex items-center justify-center text-indigo-600">
                    <Users size={24} />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Total de Clientes</p>
                    <h3 className="text-2xl font-bold text-slate-900">{clients.length}</h3>
                  </div>
                </div>
                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4">
                  <div className="w-12 h-12 bg-red-50 rounded-xl flex items-center justify-center text-red-600">
                    <AlertCircle size={24} />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Atenção Necessária</p>
                    <h3 className="text-2xl font-bold text-slate-900">{clients.filter(c => c.priority === 'Alta').length}</h3>
                  </div>
                </div>
                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4">
                  <div className="w-12 h-12 bg-emerald-50 rounded-xl flex items-center justify-center text-emerald-600">
                    <CheckCircle2 size={24} />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Contas Estáveis</p>
                    <h3 className="text-2xl font-bold text-slate-900">{clients.filter(c => c.priority === 'Baixa').length}</h3>
                  </div>
                </div>
                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4">
                  <div className="w-12 h-12 bg-amber-50 rounded-xl flex items-center justify-center text-amber-600">
                    <TrendingUp size={24} />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Oportunidades</p>
                    <h3 className="text-2xl font-bold text-slate-900">{clients.filter(c => c.relevant_change && c.performance_trend === 'up').length}</h3>
                  </div>
                </div>
              </div>

              {/* 3) LISTA COMPACTA DE CLIENTES */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200">
                        <th className="px-4 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider">Cliente</th>
                        <th className="px-4 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider">Segmento</th>
                        <th className="px-4 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider">Analista</th>
                        <th className="px-4 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider">Operador</th>
                        <th className="px-4 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider">Prioridade</th>
                        <th className="px-4 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider">Score</th>
                        <th className="px-4 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider">Conversas</th>
                        <th className="px-4 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider">Custo/Msg</th>
                        <th className="px-4 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider">CTR Link</th>
                        <th className="px-4 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider">Frequência</th>
                        <th className="px-4 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider">Mudança Relevante</th>
                        <th className="px-4 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider">Ação Sugerida</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredClients.map((client) => (
                        <tr 
                          key={client.id} 
                          className="hover:bg-slate-50 transition-colors cursor-pointer group"
                          onClick={() => fetchClientDetails(client.id)}
                        >
                          <td className="px-4 py-3">
                            <div className="flex flex-col">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-slate-900 group-hover:text-indigo-600 transition-colors text-sm">{client.name}</span>
                                {client.has_eligible_campaigns === 0 && (
                                  <span title="Sem campanhas de mensagem">
                                    <AlertCircle size={14} className="text-red-500" />
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1 mt-0.5">
                                <StrategicBadge importance={client.importancia_estrategica} />
                                <ConfidenceBadge confidence={client.nivel_confianca_analise} />
                                {client.contexto_do_dia && (
                                  <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded uppercase ${
                                    client.contexto_do_dia === 'melhor_que_media' ? 'bg-emerald-100 text-emerald-700' :
                                    client.contexto_do_dia === 'abaixo_da_media' ? 'bg-red-100 text-red-700' :
                                    'bg-blue-100 text-blue-700'
                                  }`}>
                                    {client.contexto_do_dia.replace(/_/g, ' ')}
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600 font-medium">
                            <div className="flex flex-col">
                              <span>{client.segment}</span>
                              <span className="text-[10px] text-slate-400">Público {client.tipo_publico === 'alto_padrao' ? 'Alto Padrão' : 'Médio / Popular'}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">{client.responsible}</td>
                          <td className="px-4 py-3 text-xs text-slate-600">{client.operator || <span className="text-slate-400 italic">Não definido</span>}</td>
                          <td className="px-4 py-3">
                            <PriorityBadge 
                              priority={client.priority} 
                              syncStatus={client.sync_status} 
                              syncMessage={client.sync_message} 
                              autoSyncStatus={client.last_auto_sync_status}
                            />
                          </td>
                          <td className="px-4 py-3">
                            <ScoreBadge client={client} />
                          </td>
                          <td className="px-4 py-3 text-xs font-bold text-slate-900">
                            {client.last_result_volume !== null && client.last_result_volume !== undefined ? client.last_result_volume : <span className="text-xs font-medium text-slate-400">Sem dados</span>}
                          </td>
                          <td className="px-4 py-3 text-xs font-bold text-slate-900">
                            {client.last_cost_per_result !== null ? `R$ ${client.last_cost_per_result.toFixed(2)}` : <span className="text-xs font-medium text-slate-400">Sem dados</span>}
                          </td>
                          <td className="px-4 py-3 text-xs font-bold text-slate-900">
                            {client.last_ctr !== null ? `${client.last_ctr.toFixed(2)}%` : <span className="text-xs font-medium text-slate-400">Sem dados</span>}
                          </td>
                          <td className="px-4 py-3 text-xs font-bold text-slate-900">
                            {client.last_frequency !== null ? client.last_frequency.toFixed(2) : <span className="text-xs font-medium text-slate-400">Sem dados</span>}
                          </td>
                          <td className="px-4 py-3">
                            {client.relevant_change ? (
                              <div className="flex items-center gap-1 text-amber-600 bg-amber-50 px-2 py-1 rounded-md w-fit">
                                {client.performance_trend === 'up' ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
                                <span className="text-[10px] font-bold uppercase">Sim</span>
                              </div>
                            ) : (
                              <span className="text-xs font-medium text-slate-400">Não</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600 max-w-[200px] truncate" title={client.recommended_action || 'Nenhuma ação sugerida'}>
                            {client.recommended_action || <span className="text-slate-400 italic">Aguardando análise</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {filteredClients.length === 0 && (
                  <div className="p-12 text-center">
                    <div className="w-16 h-16 bg-slate-50 rounded-full flex items-center justify-center mx-auto mb-4 text-slate-300">
                      <Search size={32} />
                    </div>
                    <h3 className="text-lg font-bold text-slate-900">Nenhum cliente encontrado</h3>
                    <p className="text-slate-500 text-sm">Tente ajustar seus filtros ou termo de busca.</p>
                  </div>
                )}
              </div>
            </motion.div>
          )}

          {view === 'logs' && (
            <motion.div 
              key="logs"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
            >
              <header className="mb-10 flex justify-between items-center">
                <div>
                  <button 
                    onClick={() => setView('dashboard')}
                    className="flex items-center gap-2 text-slate-500 hover:text-indigo-600 transition-all mb-2 font-medium"
                  >
                    <ArrowLeft size={18} /> Voltar ao Dashboard
                  </button>
                  <h1 className="text-3xl font-bold tracking-tight text-slate-900">Logs do Sistema</h1>
                  <p className="text-slate-500 mt-1">Histórico de execuções e sincronizações automáticas.</p>
                </div>
                <button 
                  onClick={fetchSyncSummaries}
                  className="p-2 text-slate-400 hover:text-indigo-600 transition-all"
                  title="Atualizar Logs"
                >
                  <RefreshCw size={20} />
                </button>
              </header>

              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-bottom border-slate-200">
                      <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider">Data/Hora</th>
                      <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider">Status</th>
                      <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider text-center">Clientes</th>
                      <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider text-center">Alta</th>
                      <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider text-center">Média</th>
                      <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider text-center">Estáveis</th>
                      <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider text-center">Erros</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {syncSummaries.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-6 py-12 text-center text-slate-400 italic">Nenhum log de sincronização encontrado.</td>
                      </tr>
                    ) : (
                      syncSummaries.map((summary) => (
                        <tr key={summary.id} className="hover:bg-slate-50/50 transition-all">
                          <td className="px-6 py-4">
                            <div className="text-sm font-bold text-slate-700">
                              {new Date(summary.started_at).toLocaleString('pt-BR')}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              Duração: {summary.completed_at ? Math.round((new Date(summary.completed_at).getTime() - new Date(summary.started_at).getTime()) / 1000) : '?'}s
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <span className={`px-2 py-1 rounded-full text-[10px] font-bold uppercase border ${
                              summary.status === 'completed' ? 'bg-green-50 text-green-600 border-green-100' : 
                              summary.status === 'running' ? 'bg-blue-50 text-blue-600 border-blue-100 animate-pulse' : 
                              'bg-red-50 text-red-600 border-red-100'
                            }`}>
                              {summary.status === 'completed' ? 'Concluído' : summary.status === 'running' ? 'Em curso' : 'Falha'}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-center font-bold text-slate-600">{summary.total_clients || 0}</td>
                          <td className="px-6 py-4 text-center font-bold text-red-600">{summary.high_priority_count || 0}</td>
                          <td className="px-6 py-4 text-center font-bold text-yellow-600">{summary.medium_priority_count || 0}</td>
                          <td className="px-6 py-4 text-center font-bold text-green-600">{summary.stable_count || 0}</td>
                          <td className="px-6 py-4 text-center font-bold text-slate-400">{summary.error_count || 0}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </motion.div>
          )}
          {view === 'onboarding' && (
            <Onboarding 
              onBack={() => setView('dashboard')} 
              onSuccess={() => {
                fetchClients();
                setView('dashboard');
              }} 
            />
          )}
          {view === 'register' && (
            <motion.div 
              key="register"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="max-w-2xl mx-auto"
            >
              <button onClick={() => setView('dashboard')} className="flex items-center gap-2 text-slate-500 hover:text-slate-800 mb-8 transition-colors">
                <ArrowLeft size={20} /> Voltar ao Radar
              </button>
              
              <div className="bg-white p-8 rounded-2xl border border-slate-200 shadow-xl shadow-slate-200/50">
                <h2 className="text-2xl font-bold mb-6">Cadastrar Novo Cliente</h2>
                <form onSubmit={handleRegisterClient} className="space-y-6">
                  <div className="grid grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-slate-700">Nome do Cliente</label>
                      <input name="name" required className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all" placeholder="Ex: Móveis Planejados Silva" />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-slate-700">Segmento</label>
                      <input name="segment" required className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all" placeholder="Ex: E-commerce, Serviços..." />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-slate-700">Responsável pela Conta (Analista)</label>
                      <input name="responsible" required className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all" placeholder="Nome do analista" />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-slate-700">Operador Responsável</label>
                      <input name="operator" required className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all" placeholder="Nome do operador" />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-slate-700">ID da Conta de Anúncios (Meta)</label>
                      <input 
                        name="meta_ad_account_id" 
                        id="meta_ad_account_id_new" 
                        list="connected_accounts_list"
                        required 
                        pattern="^act_\d+$" 
                        className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all font-mono text-sm" 
                        placeholder="Ex: act_123456789012345" 
                        title="O ID deve começar com act_ seguido de números" 
                      />
                      <datalist id="connected_accounts_list">
                        {connectedAccounts.map(acc => (
                          <option key={acc.id} value={acc.id}>{acc.name}</option>
                        ))}
                      </datalist>
                      <button 
                        type="button"
                        onClick={() => {
                          const adAccountId = (document.getElementById('meta_ad_account_id_new') as HTMLInputElement)?.value;
                          if (adAccountId) handleTestMetaConnection(adAccountId);
                        }}
                        className="text-xs text-indigo-600 font-semibold hover:text-indigo-700 mt-1"
                      >
                        {testConnectionStatus === 'testing' ? 'Testando...' : testConnectionStatus === 'success' ? '✅ Conexão OK!' : testConnectionStatus === 'error' ? '❌ Erro na conexão' : 'Testar Conexão'}
                      </button>
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-slate-700">Objetivo Principal</label>
                      <select name="objective" required className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all">
                        <option value="gerar mensagens no WhatsApp">Gerar mensagens no WhatsApp</option>
                        <option value="gerar vendas no site">Gerar vendas no site</option>
                        <option value="gerar leads">Gerar leads</option>
                        <option value="gerar tráfego para loja física">Gerar tráfego para loja física</option>
                      </select>
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-slate-700">Tipo de Público</label>
                      <select name="tipo_publico" required defaultValue="medio_popular" className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all">
                        <option value="alto_padrao">Alto Padrão (A/B)</option>
                        <option value="medio_popular">Médio / Popular (C/D/E)</option>
                      </select>
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-slate-700">Status da Conta</label>
                      <select name="status" required className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all">
                        <option value="Ativo">Ativo</option>
                        <option value="Pausado">Pausado</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-slate-700">Investimento Diário Planejado (R$)</label>
                      <input 
                        type="number" 
                        step="0.01"
                        required 
                        className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all" 
                        placeholder="0.00"
                        value={investmentForm.daily || ''}
                        onChange={(e) => setInvestmentForm(prev => ({ ...prev, daily: parseFloat(e.target.value) || 0 }))}
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-slate-700">Investimento Mensal Planejado (R$)</label>
                      <input 
                        type="number" 
                        step="0.01"
                        required 
                        className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all" 
                        placeholder="0.00"
                        value={investmentForm.monthly || ''}
                        onChange={(e) => setInvestmentForm(prev => ({ ...prev, monthly: parseFloat(e.target.value) || 0 }))}
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-6">
                    <label className="flex items-center gap-2 cursor-pointer group">
                      <div className="relative flex items-center">
                        <input 
                          type="checkbox" 
                          className="peer sr-only"
                          checked={investmentForm.includesTax}
                          onChange={(e) => setInvestmentForm(prev => ({ ...prev, includesTax: e.target.checked }))}
                        />
                        <div className="w-5 h-5 border-2 border-slate-300 rounded-md peer-checked:bg-indigo-600 peer-checked:border-indigo-600 transition-all"></div>
                        <Check size={14} className="absolute left-0.5 text-white opacity-0 peer-checked:opacity-100 transition-all" />
                      </div>
                      <span className="text-sm font-semibold text-slate-700">Investimento já inclui imposto Meta (12,15%)</span>
                    </label>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-semibold text-slate-700">Importância Estratégica</label>
                    <select 
                      required 
                      className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all"
                      value={investmentForm.strategicImportance}
                      onChange={(e) => setInvestmentForm(prev => ({ ...prev, strategicImportance: e.target.value as any }))}
                    >
                      <option value="baixa">Baixa</option>
                      <option value="média">Média</option>
                      <option value="alta">Alta</option>
                      <option value="estratégica">Estratégica</option>
                    </select>
                  </div>

                  {/* Resumo Financeiro */}
                  <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider">Resumo Financeiro Estimado</h4>
                      <Info size={14} className="text-slate-300" />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <span className="text-[10px] font-bold text-slate-400 uppercase">Diário</span>
                        <p className="text-sm text-slate-600">Informado: <span className="font-bold">{formatCurrency(investmentForm.daily)}</span></p>
                        <p className="text-sm text-slate-600">Imposto: <span className="font-bold text-red-500">- {formatCurrency(financials.valor_imposto_diario)}</span></p>
                        <p className="text-sm font-bold text-indigo-600">Disponível: {formatCurrency(financials.valor_para_anuncios_diario)}</p>
                        {!investmentForm.includesTax && (
                          <p className="text-[10px] font-bold text-amber-600">Total com Imposto: {formatCurrency(financials.valor_total_diario_com_imposto)}</p>
                        )}
                      </div>
                      <div className="space-y-1">
                        <span className="text-[10px] font-bold text-slate-400 uppercase">Mensal</span>
                        <p className="text-sm text-slate-600">Informado: <span className="font-bold">{formatCurrency(investmentForm.monthly)}</span></p>
                        <p className="text-sm text-slate-600">Imposto: <span className="font-bold text-red-500">- {formatCurrency(financials.valor_imposto_mensal)}</span></p>
                        <p className="text-sm font-bold text-indigo-600">Disponível: {formatCurrency(financials.valor_para_anuncios_mensal)}</p>
                        {!investmentForm.includesTax && (
                          <p className="text-[10px] font-bold text-amber-600">Total com Imposto: {formatCurrency(financials.valor_total_mensal_com_imposto)}</p>
                        )}
                      </div>
                    </div>
                    <div className="pt-2 border-t border-slate-200">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${investmentForm.includesTax ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'}`}>
                        {investmentForm.includesTax ? 'VALOR INFORMADO COM IMPOSTO INCLUSO' : 'VALOR INFORMADO SEM IMPOSTO'}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-semibold text-slate-700">Observações Iniciais</label>
                    <textarea name="initial_notes" rows={3} className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all" placeholder="Detalhes estratégicos relevantes..."></textarea>
                  </div>

                  <button type="submit" className="w-full bg-indigo-600 text-white py-3 rounded-xl font-bold hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-200">
                    Cadastrar Cliente
                  </button>
                </form>
              </div>
            </motion.div>
          )}

          {view === 'edit' && selectedClient && (
            <motion.div 
              key="edit"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="max-w-2xl mx-auto"
            >
              <button onClick={() => setView('details')} className="flex items-center gap-2 text-slate-500 hover:text-slate-800 mb-8 transition-colors">
                <ArrowLeft size={20} /> Voltar aos Detalhes
              </button>
              
              <div className="bg-white p-8 rounded-2xl border border-slate-200 shadow-xl shadow-slate-200/50">
                <h2 className="text-2xl font-bold mb-6">Editar Cliente</h2>
                <form onSubmit={async (e) => {
                  e.preventDefault();
                  const formData = new FormData(e.currentTarget);
                  const baseData = Object.fromEntries(formData.entries());
                  
                  const payload = {
                    ...baseData,
                    investimento_diario_planejado: investmentForm.daily,
                    investimento_mensal_planejado: investmentForm.monthly,
                    investimento_inclui_imposto_meta: investmentForm.includesTax,
                    importancia_estrategica: investmentForm.strategicImportance,
                    ...financials
                  };

                  try {
                    const res = await fetch(`/api/clients/${selectedClient.id}`, {
                      method: 'PUT',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify(payload),
                    });
                    if (res.ok) {
                      fetchClients();
                      fetchClientDetails(selectedClient.id);
                    }
                  } catch (err) {
                    console.error(err);
                  }
                }} className="space-y-6">
                  <div className="grid grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-slate-700">Nome do Cliente</label>
                      <input name="name" defaultValue={selectedClient.name} required className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all" />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-slate-700">Segmento</label>
                      <input name="segment" defaultValue={selectedClient.segment} required className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all" />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-slate-700">Responsável pela Conta (Analista)</label>
                      <input name="responsible" defaultValue={selectedClient.responsible} required className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all" />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-slate-700">Operador Responsável</label>
                      <input name="operator" defaultValue={selectedClient.operator} required className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all" />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-slate-700">ID da Conta de Anúncios (Meta)</label>
                      <input 
                        name="meta_ad_account_id" 
                        id="meta_ad_account_id_edit" 
                        list="connected_accounts_list_edit"
                        defaultValue={selectedClient.meta_ad_account_id} 
                        required 
                        pattern="^act_\d+$" 
                        className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all font-mono text-sm" 
                      />
                      <datalist id="connected_accounts_list_edit">
                        {connectedAccounts.map(acc => (
                          <option key={acc.id} value={acc.id}>{acc.name}</option>
                        ))}
                      </datalist>
                      <button 
                        type="button"
                        onClick={() => {
                          const adAccountId = (document.getElementById('meta_ad_account_id_edit') as HTMLInputElement)?.value;
                          if (adAccountId) handleTestMetaConnection(adAccountId);
                        }}
                        className="text-xs text-indigo-600 font-semibold hover:text-indigo-700 mt-1"
                      >
                        {testConnectionStatus === 'testing' ? 'Testando...' : testConnectionStatus === 'success' ? '✅ Conexão OK!' : testConnectionStatus === 'error' ? '❌ Erro na conexão' : 'Testar Conexão'}
                      </button>
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-slate-700">Objetivo Principal</label>
                      <select name="objective" defaultValue={selectedClient.objective} required className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all">
                        <option value="gerar mensagens no WhatsApp">Gerar mensagens no WhatsApp</option>
                        <option value="gerar vendas no site">Gerar vendas no site</option>
                        <option value="gerar leads">Gerar leads</option>
                        <option value="gerar tráfego para loja física">Gerar tráfego para loja física</option>
                      </select>
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-slate-700">Tipo de Público</label>
                      <select name="tipo_publico" defaultValue={selectedClient.tipo_publico || 'medio_popular'} required className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all">
                        <option value="alto_padrao">Alto Padrão (A/B)</option>
                        <option value="medio_popular">Médio / Popular (C/D/E)</option>
                      </select>
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-slate-700">Status da Conta</label>
                      <select name="status" defaultValue={selectedClient.status || 'Ativo'} required className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all">
                        <option value="Ativo">Ativo</option>
                        <option value="Pausado">Pausado</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-slate-700">Investimento Diário Planejado (R$)</label>
                      <input 
                        type="number" 
                        step="0.01"
                        required 
                        className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all" 
                        placeholder="0.00"
                        value={investmentForm.daily || ''}
                        onChange={(e) => setInvestmentForm(prev => ({ ...prev, daily: parseFloat(e.target.value) || 0 }))}
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-slate-700">Investimento Mensal Planejado (R$)</label>
                      <input 
                        type="number" 
                        step="0.01"
                        required 
                        className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all" 
                        placeholder="0.00"
                        value={investmentForm.monthly || ''}
                        onChange={(e) => setInvestmentForm(prev => ({ ...prev, monthly: parseFloat(e.target.value) || 0 }))}
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-6">
                    <label className="flex items-center gap-2 cursor-pointer group">
                      <div className="relative flex items-center">
                        <input 
                          type="checkbox" 
                          className="peer sr-only"
                          checked={investmentForm.includesTax}
                          onChange={(e) => setInvestmentForm(prev => ({ ...prev, includesTax: e.target.checked }))}
                        />
                        <div className="w-5 h-5 border-2 border-slate-300 rounded-md peer-checked:bg-indigo-600 peer-checked:border-indigo-600 transition-all"></div>
                        <Check size={14} className="absolute left-0.5 text-white opacity-0 peer-checked:opacity-100 transition-all" />
                      </div>
                      <span className="text-sm font-semibold text-slate-700">Investimento já inclui imposto Meta (12,15%)</span>
                    </label>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-semibold text-slate-700">Importância Estratégica</label>
                    <select 
                      required 
                      className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all"
                      value={investmentForm.strategicImportance}
                      onChange={(e) => setInvestmentForm(prev => ({ ...prev, strategicImportance: e.target.value as any }))}
                    >
                      <option value="baixa">Baixa</option>
                      <option value="média">Média</option>
                      <option value="alta">Alta</option>
                      <option value="estratégica">Estratégica</option>
                    </select>
                  </div>

                  {/* Resumo Financeiro */}
                  <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider">Resumo Financeiro Estimado</h4>
                      <Info size={14} className="text-slate-300" />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <span className="text-[10px] font-bold text-slate-400 uppercase">Diário</span>
                        <p className="text-sm text-slate-600">Informado: <span className="font-bold">{formatCurrency(investmentForm.daily)}</span></p>
                        <p className="text-sm text-slate-600">Imposto: <span className="font-bold text-red-500">- {formatCurrency(financials.valor_imposto_diario)}</span></p>
                        <p className="text-sm font-bold text-indigo-600">Disponível: {formatCurrency(financials.valor_para_anuncios_diario)}</p>
                        {!investmentForm.includesTax && (
                          <p className="text-[10px] font-bold text-amber-600">Total com Imposto: {formatCurrency(financials.valor_total_diario_com_imposto)}</p>
                        )}
                      </div>
                      <div className="space-y-1">
                        <span className="text-[10px] font-bold text-slate-400 uppercase">Mensal</span>
                        <p className="text-sm text-slate-600">Informado: <span className="font-bold">{formatCurrency(investmentForm.monthly)}</span></p>
                        <p className="text-sm text-slate-600">Imposto: <span className="font-bold text-red-500">- {formatCurrency(financials.valor_imposto_mensal)}</span></p>
                        <p className="text-sm font-bold text-indigo-600">Disponível: {formatCurrency(financials.valor_para_anuncios_mensal)}</p>
                        {!investmentForm.includesTax && (
                          <p className="text-[10px] font-bold text-amber-600">Total com Imposto: {formatCurrency(financials.valor_total_mensal_com_imposto)}</p>
                        )}
                      </div>
                    </div>
                    <div className="pt-2 border-t border-slate-200">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${investmentForm.includesTax ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'}`}>
                        {investmentForm.includesTax ? 'VALOR INFORMADO COM IMPOSTO INCLUSO' : 'VALOR INFORMADO SEM IMPOSTO'}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="text-sm font-semibold text-slate-700">Observações Iniciais</label>
                    <textarea name="initial_notes" defaultValue={selectedClient.initial_notes} rows={3} className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all"></textarea>
                  </div>

                  <button type="submit" className="w-full bg-indigo-600 text-white py-3 rounded-xl font-bold hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-200">
                    Salvar Alterações
                  </button>
                </form>
              </div>
            </motion.div>
          )}

          {view === 'details' && fullClientData && (
            <motion.div 
              key="details"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              <button onClick={() => setView('dashboard')} className="flex items-center gap-2 text-slate-500 hover:text-slate-800 mb-8 transition-colors">
                <ArrowLeft size={20} /> Voltar ao Radar
              </button>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Left Column: Info */}
                <div className="lg:col-span-1 space-y-6">
                  <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
                    <div className="flex items-center gap-3 mb-6">
                      <div className="w-12 h-12 bg-indigo-600 rounded-xl flex items-center justify-center text-white font-bold text-xl">
                        {fullClientData.name.charAt(0)}
                      </div>
                      <div>
                        <h2 className="text-xl font-bold">{fullClientData.name}</h2>
                        <p className="text-sm text-slate-500">{fullClientData.segment}</p>
                      </div>
                    </div>

                    <div className="space-y-4">
                      <div className="flex justify-between items-center py-2 border-b border-slate-50">
                        <span className="text-xs font-bold text-slate-400 uppercase">Analista</span>
                        <span className="text-sm font-medium">{fullClientData.responsible}</span>
                      </div>
                      <div className="flex justify-between items-center py-2 border-b border-slate-50">
                        <span className="text-xs font-bold text-slate-400 uppercase">Operador</span>
                        <span className="text-sm font-medium">{fullClientData.operator || 'N/A'}</span>
                      </div>
                      <div className="flex justify-between items-center py-2 border-b border-slate-50">
                        <span className="text-xs font-bold text-slate-400 uppercase">Cidade</span>
                        <span className="text-sm font-medium">{fullClientData.city || 'N/A'}</span>
                      </div>
                      <div className="flex justify-between items-center py-2 border-b border-slate-50">
                        <span className="text-xs font-bold text-slate-400 uppercase">Objetivo</span>
                        <span className="text-sm font-medium">{fullClientData.objective}</span>
                      </div>
                      <div className="flex justify-between items-center py-2 border-b border-slate-50">
                        <span className="text-xs font-bold text-slate-400 uppercase">Público</span>
                        <span className="text-sm font-medium">
                          {fullClientData.tipo_publico === 'alto_padrao' ? 'Alto Padrão' : 'Médio / Popular'}
                        </span>
                      </div>
                      <div className="flex justify-between items-center py-2 border-b border-slate-50">
                        <span className="text-xs font-bold text-slate-400 uppercase">Criado em</span>
                        <span className="text-[10px] font-medium text-slate-500">
                          {new Date(fullClientData.created_at).toLocaleDateString('pt-BR')}
                        </span>
                      </div>
                    </div>

                    <div className="mt-6 p-4 bg-slate-50 rounded-xl">
                      <span className="text-[10px] font-bold text-slate-400 uppercase mb-2 block">Obs. Iniciais</span>
                      <p className="text-sm text-slate-600 italic">"{fullClientData.initial_notes || 'Sem observações'}"</p>
                    </div>

                    {/* Debug Info (Internal Validation) */}
                    <div className="mt-6 pt-6 border-t border-slate-100">
                      <div className="flex items-center gap-2 mb-3">
                        <div className="w-1.5 h-1.5 rounded-full bg-slate-300" />
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Validação Interna</span>
                      </div>
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] text-slate-500 font-medium">Campanhas de Mensagem</span>
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                            fullClientData.updates[0]?.eligible_campaigns_count === 0 ? 'bg-red-100 text-red-700' :
                            fullClientData.updates[0]?.eligible_campaigns_count === 1 ? 'bg-blue-100 text-blue-700' :
                            'bg-indigo-100 text-indigo-700'
                          }`}>
                            {fullClientData.updates[0]?.eligible_campaigns_count === 0 ? 'Nenhuma' :
                             fullClientData.updates[0]?.eligible_campaigns_count === 1 ? '1 Campanha' :
                             `${fullClientData.updates[0]?.eligible_campaigns_count} Campanhas`}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] text-slate-500 font-medium">Status do Cálculo</span>
                          <span className="text-[10px] font-bold text-slate-700">
                            {fullClientData.updates[0]?.eligible_campaigns_count > 0 ? 'Baseado em Nomenclatura' : 'Baseado em Objetivo (Fallback)'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Financial Info Card */}
                  <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2">
                        <DollarSign size={16} className="text-green-600" /> Controle de Investimento
                      </h3>
                      <StrategicBadge importance={fullClientData.importancia_estrategica} />
                    </div>
                    
                    <div className="space-y-4">
                      <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                        <span className="text-[10px] font-bold text-slate-400 uppercase block mb-2">Investimento Diário</span>
                        <div className="flex justify-between items-end">
                          <div>
                            <p className="text-lg font-bold text-slate-800">{formatCurrency(fullClientData.investimento_diario_planejado)}</p>
                            <p className="text-[10px] text-slate-500">
                              {fullClientData.investimento_inclui_imposto_meta ? 'Imposto incluso no valor' : 'Imposto não incluso no valor'}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-xs font-bold text-indigo-600">{formatCurrency(fullClientData.valor_para_anuncios_diario)}</p>
                            <p className="text-[9px] text-slate-400 uppercase font-bold">Líquido p/ Anúncios</p>
                          </div>
                        </div>
                      </div>

                      <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                        <span className="text-[10px] font-bold text-slate-400 uppercase block mb-2">Investimento Mensal</span>
                        <div className="flex justify-between items-end">
                          <div>
                            <p className="text-lg font-bold text-slate-800">{formatCurrency(fullClientData.investimento_mensal_planejado)}</p>
                            <p className="text-[10px] text-slate-500">
                              Meta Ads Tax (12,15%): {formatCurrency(fullClientData.valor_imposto_mensal)}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-xs font-bold text-indigo-600">{formatCurrency(fullClientData.valor_para_anuncios_mensal)}</p>
                            <p className="text-[9px] text-slate-400 uppercase font-bold">Líquido p/ Anúncios</p>
                          </div>
                        </div>
                      </div>

                      {!fullClientData.investimento_inclui_imposto_meta && (
                        <div className="p-3 bg-amber-50 rounded-xl border border-amber-100">
                          <div className="flex justify-between items-center">
                            <span className="text-[10px] font-bold text-amber-700 uppercase">Total Mensal c/ Imposto</span>
                            <span className="text-sm font-bold text-amber-800">{formatCurrency(fullClientData.valor_total_mensal_com_imposto)}</span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                      <select 
                        value={syncDatePreset}
                        onChange={(e) => setSyncDatePreset(e.target.value)}
                        className="bg-white border border-slate-200 text-slate-700 py-3 px-4 rounded-xl font-medium focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all shadow-sm"
                      >
                        <option value="today">Hoje</option>
                        <option value="last_3d">Últimos 3 dias</option>
                        <option value="last_7d">Últimos 7 dias</option>
                        <option value="last_14d">Últimos 14 dias</option>
                        <option value="last_30d">Últimos 30 dias</option>
                      </select>
                      <button 
                        onClick={() => handleSyncClient(fullClientData.id, syncDatePreset)}
                        disabled={syncing === fullClientData.id}
                        className="flex-1 bg-indigo-600 text-white py-3 rounded-xl font-bold hover:bg-indigo-700 transition-all flex items-center justify-center gap-2 shadow-lg shadow-indigo-200 disabled:opacity-50"
                      >
                        <RefreshCw size={18} className={syncing === fullClientData.id ? "animate-spin" : ""} /> 
                        {syncing === fullClientData.id ? "Sincronizando..." : "Sincronizar Conta"}
                      </button>
                    </div>
                  </div>

                  <button 
                    onClick={() => {
                      setSelectedClient(fullClientData);
                      setInvestmentForm({
                        daily: fullClientData.investimento_diario_planejado || 0,
                        monthly: fullClientData.investimento_mensal_planejado || 0,
                        includesTax: !!fullClientData.investimento_inclui_imposto_meta,
                        strategicImportance: fullClientData.importancia_estrategica || 'baixa'
                      });
                      setView('edit');
                    }}
                    className="w-full bg-white border border-slate-200 text-slate-700 py-3 rounded-xl font-bold hover:bg-slate-50 transition-all flex items-center justify-center gap-2 shadow-sm"
                  >
                    Editar Cliente
                  </button>

                  {deleteConfirmId === fullClientData.id ? (
                    <div className="flex flex-col gap-2 p-3 bg-red-50 rounded-xl border border-red-100">
                      <p className="text-xs font-bold text-red-600 text-center">Confirmar exclusão?</p>
                      <div className="flex gap-2">
                        <button 
                          onClick={() => handleDeleteClient(fullClientData.id)}
                          className="flex-1 bg-red-500 text-white py-2 rounded-lg font-bold text-sm hover:bg-red-600 transition-all"
                        >
                          Sim, Excluir
                        </button>
                        <button 
                          onClick={() => setDeleteConfirmId(null)}
                          className="flex-1 bg-white border border-slate-200 text-slate-600 py-2 rounded-lg font-bold text-sm hover:bg-slate-50 transition-all"
                        >
                          Não
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button 
                      onClick={() => setDeleteConfirmId(fullClientData.id)}
                      className="w-full bg-white border-2 border-red-100 text-red-500 py-3 rounded-xl font-bold hover:bg-red-50 transition-all flex items-center justify-center gap-2"
                    >
                      <Trash2 size={18} /> Excluir Cliente
                    </button>
                  )}
                </div>

                {/* Right Column: History & Analysis */}
                <div className="lg:col-span-2 space-y-8">
                  
                  {/* Tendências de Performance */}
                  <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
                    <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                      <div className="flex items-center gap-2">
                        <Activity size={20} className="text-indigo-600" />
                        <h3 className="text-lg font-bold text-slate-800">Tendências de Performance</h3>
                      </div>
                      <button 
                        onClick={handleGenerateTrends}
                        disabled={generatingTrends || fullClientData.updates.length < 2}
                        className="bg-indigo-600 text-white px-3 py-1.5 rounded-lg text-sm font-bold hover:bg-indigo-700 transition-all flex items-center gap-2 shadow-sm disabled:opacity-50"
                      >
                        <RefreshCw size={14} className={generatingTrends ? "animate-spin" : ""} /> 
                        {generatingTrends ? "Analisando..." : "Analisar Tendências"}
                      </button>
                    </div>
                    <div className="p-6">
                      {performanceTrends ? (
                        <div className="space-y-6">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {performanceTrends.tendencias_identificadas.map((t: any, i: number) => (
                              <div key={i} className="p-4 bg-slate-50 rounded-xl border border-slate-100">
                                <div className="flex justify-between items-start mb-2">
                                  <span className="text-xs font-bold text-slate-400 uppercase">{t.metrica}</span>
                                  <span className={`flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                    t.direcao === 'subida' ? 'bg-red-100 text-red-700' : 
                                    t.direcao === 'queda' ? 'bg-green-100 text-green-700' : 
                                    'bg-slate-200 text-slate-700'
                                  }`}>
                                    {t.direcao === 'subida' ? <TrendingUp size={10} /> : 
                                     t.direcao === 'queda' ? <TrendingDown size={10} /> : null}
                                    {t.percentual_mudanca}%
                                  </span>
                                </div>
                                <p className="text-sm text-slate-700 font-medium">{t.descricao}</p>
                              </div>
                            ))}
                          </div>

                          <div className="space-y-4">
                            <h4 className="text-sm font-bold text-slate-800 uppercase tracking-wider">Previsões Automáticas</h4>
                            <div className="grid grid-cols-1 gap-3">
                              {performanceTrends.previsoes.map((p: any, i: number) => (
                                <div key={i} className="p-4 bg-indigo-50/50 rounded-xl border border-indigo-100 flex gap-4">
                                  <div className="w-10 h-10 bg-indigo-100 rounded-lg flex items-center justify-center text-indigo-600 shrink-0">
                                    <Clock size={20} />
                                  </div>
                                  <div>
                                    <h5 className="font-bold text-slate-900 text-sm">{p.titulo}</h5>
                                    <p className="text-sm text-slate-600 mt-1">{p.descricao}</p>
                                    <div className="flex gap-4 mt-2">
                                      <span className="text-[10px] font-bold text-indigo-600 uppercase">Valor Est.: {p.valor_estimado}</span>
                                      <span className="text-[10px] font-bold text-indigo-600 uppercase">Prazo: {p.prazo_dias} dias</span>
                                      <span className="text-[10px] font-bold text-indigo-600 uppercase">Confiança: {p.nivel_confianca}</span>
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-4">
                            <h4 className="text-sm font-bold text-slate-800 uppercase tracking-wider">Alertas Proativos</h4>
                            <div className="grid grid-cols-1 gap-3">
                              {performanceTrends.alertas_proativos.map((a: any, i: number) => (
                                <div key={i} className={`p-4 rounded-xl border flex gap-4 ${
                                  a.gravidade === 'crítica' ? 'bg-red-50 border-red-100' : 
                                  a.gravidade === 'atenção' ? 'bg-amber-50 border-amber-100' : 
                                  'bg-blue-50 border-blue-100'
                                }`}>
                                  <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                                    a.gravidade === 'crítica' ? 'bg-red-100 text-red-600' : 
                                    a.gravidade === 'atenção' ? 'bg-amber-100 text-amber-600' : 
                                    'bg-blue-100 text-blue-600'
                                  }`}>
                                    {a.gravidade === 'crítica' ? <AlertCircle size={20} /> : 
                                     a.gravidade === 'atenção' ? <Info size={20} /> : <Zap size={20} />}
                                  </div>
                                  <div>
                                    <h5 className={`font-bold text-sm ${
                                      a.gravidade === 'crítica' ? 'text-red-900' : 
                                      a.gravidade === 'atenção' ? 'text-amber-900' : 
                                      'text-blue-900'
                                    }`}>{a.mensagem}</h5>
                                    <p className="text-sm text-slate-600 mt-1"><strong>Sugestão:</strong> {a.sugestao}</p>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>

                          <div className="p-4 bg-slate-900 text-slate-100 rounded-xl">
                            <h4 className="text-xs font-bold text-slate-400 uppercase mb-2">Resumo Executivo</h4>
                            <p className="text-sm leading-relaxed">{performanceTrends.resumo_executivo}</p>
                          </div>
                        </div>
                      ) : (
                        <div className="text-center py-12 text-slate-400">
                          <Activity size={48} className="mx-auto mb-4 opacity-20" />
                          <h4 className="text-lg font-bold text-slate-600">Análise de Tendências</h4>
                          <p className="text-sm max-w-md mx-auto mt-2">
                            Clique no botão acima para analisar o histórico de métricas e gerar previsões automáticas baseadas no comportamento da conta.
                          </p>
                          {fullClientData.updates.length < 2 && (
                            <p className="text-xs text-amber-600 mt-4 font-bold">
                              Dados insuficientes. É necessário pelo menos 2 registros históricos para analisar tendências.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  
                  {/* Mensagem de Alinhamento Operacional */}
                  {fullClientData.updates.length > 0 && (
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
                      <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                        <div className="flex items-center gap-2">
                          <MessageSquare size={20} className="text-indigo-600" />
                          <h3 className="text-lg font-bold text-slate-800">Mensagem de Alinhamento Operacional</h3>
                        </div>
                        <div className="flex gap-2">
                          {fullClientData.updates[0].mensagem_alinhamento && (
                            <button 
                              onClick={() => {
                                navigator.clipboard.writeText(fullClientData.updates[0].mensagem_alinhamento || '');
                                alert('Mensagem copiada para a área de transferência!');
                              }}
                              className="bg-white border border-slate-200 text-slate-700 px-3 py-1.5 rounded-lg text-sm font-bold hover:bg-slate-50 transition-all flex items-center gap-2 shadow-sm"
                            >
                              <Copy size={14} /> Copiar
                            </button>
                          )}
                          <button 
                            onClick={() => handleGenerateAlignment(fullClientData.id)}
                            disabled={generatingAlignment}
                            className="bg-indigo-600 text-white px-3 py-1.5 rounded-lg text-sm font-bold hover:bg-indigo-700 transition-all flex items-center gap-2 shadow-sm disabled:opacity-50"
                          >
                            <RefreshCw size={14} className={generatingAlignment ? "animate-spin" : ""} /> 
                            {generatingAlignment ? "Gerando..." : "Gerar resumo para equipe"}
                          </button>
                        </div>
                      </div>
                      <div className="p-6">
                        {fullClientData.updates[0].mensagem_alinhamento ? (
                          <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 whitespace-pre-wrap text-sm text-slate-700 font-medium">
                            {fullClientData.updates[0].mensagem_alinhamento}
                          </div>
                        ) : (
                          <div className="text-center py-8 text-slate-400">
                            <MessageSquare size={32} className="mx-auto mb-3 opacity-20" />
                            <p className="text-sm">Nenhuma mensagem gerada para a análise mais recente.</p>
                            <p className="text-xs mt-1">Clique no botão acima para gerar um resumo para a equipe.</p>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center gap-2 mb-2">
                    <History size={20} className="text-indigo-600" />
                    <h3 className="text-lg font-bold">Histórico de Análises</h3>
                  </div>

                  {fullClientData.updates.length === 0 ? (
                    <div className="bg-white p-12 rounded-2xl border border-slate-200 text-center text-slate-400">
                      <Clock size={48} className="mx-auto mb-4 opacity-20" />
                      <p>Nenhuma atualização registrada ainda.</p>
                    </div>
                  ) : (
                    <div className="space-y-6">
                      {fullClientData.updates.map((update, idx) => (
                        <div key={update.id} className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
                          <div className={`px-6 py-4 flex justify-between items-center border-b border-slate-100 ${
                            update.priority === 'Alta' ? 'bg-red-50' : 
                            update.priority === 'Média' ? 'bg-yellow-50' : 'bg-green-50'
                          }`}>
                            <div className="flex items-center gap-3">
                              <PriorityBadge priority={update.priority} syncStatus="SUCCESS" />
                              <ConfidenceBadge confidence={update.nivel_confianca_analise} />
                              {update.priority_score !== undefined && (
                                <span className="px-2 py-0.5 bg-white border border-slate-200 rounded text-[10px] font-bold text-slate-600">
                                  Score: {update.priority_score}
                                </span>
                              )}
                              <span className="text-sm font-medium text-slate-500">
                                {new Date(update.created_at).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                              </span>
                            </div>
                            {idx === 0 && <span className="text-[10px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded uppercase tracking-wider">Mais Recente</span>}
                          </div>

                            <div className="p-6">
                              {update.has_eligible_campaigns === 0 && (
                                <div className="mb-6 p-4 bg-red-50 border border-red-100 rounded-xl flex items-start gap-3 text-red-800">
                                  <AlertCircle size={20} className="mt-0.5 shrink-0" />
                                  <div>
                                    <p className="text-sm font-bold uppercase tracking-tight">Atenção: Dados com Baixa Confiança</p>
                                    <p className="text-xs opacity-90 leading-relaxed">Não foram encontradas campanhas ativas de mensagem nesta conta. As métricas abaixo podem não refletir a realidade operacional da empresa.</p>
                                  </div>
                                </div>
                              )}

                              {update.change_summary && (
                                <div className="mb-8 p-5 bg-amber-50 rounded-2xl border border-amber-100 shadow-sm">
                                  <div className="flex items-center gap-2 mb-3 text-amber-700">
                                    <TrendingUp size={18} />
                                    <h4 className="text-sm font-bold uppercase tracking-wider">Resumo da mudança desde a última atualização</h4>
                                  </div>
                                  <div className="prose prose-sm max-w-none text-amber-900 prose-p:leading-relaxed prose-li:my-1">
                                    <Markdown remarkPlugins={[remarkGfm]}>{update.change_summary}</Markdown>
                                  </div>
                                </div>
                              )}

                              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
                                <div className="p-3 bg-slate-50 rounded-xl text-center border border-slate-100">
                                  <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Invest.</span>
                                  <span className="text-sm font-bold text-slate-700">{formatCurrency(update.spend)}</span>
                                </div>
                                <div className="p-3 bg-slate-50 rounded-xl text-center border border-slate-100">
                                  <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Conversas</span>
                                  <span className="text-sm font-bold text-slate-700">{update.results_count || 0}</span>
                                </div>
                                <div className="p-3 bg-slate-50 rounded-xl text-center border border-slate-100">
                                  <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Custo/Mens.</span>
                                  <span className="text-sm font-bold text-slate-700">{formatCurrency(update.cost_per_result)}</span>
                                </div>
                                <div className="p-3 bg-slate-50 rounded-xl text-center border border-slate-100">
                                  <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">CTR (Link)</span>
                                  <span className="text-sm font-bold text-slate-700">{update.ctr?.toFixed(2) || '0.00'}%</span>
                                </div>
                              </div>

                              <div className="mb-8">
                                <div className="flex items-center justify-between mb-3">
                                  <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1">
                                    <Users size={12} /> Leitura de Públicos
                                  </h4>
                                </div>
                                
                                {(() => {
                                  const audienceData = update.adset_level_data_json ? parseAudienceData(update.adset_level_data_json, fullClientData.objective) : null;
                                  
                                  if (!audienceData || audienceData.total_active === 0) {
                                    return (
                                      <div className="bg-slate-50 border border-slate-200 rounded-xl p-6 text-center shadow-sm">
                                        <p className="text-sm text-slate-500 font-medium">Públicos não identificados nesta conta</p>
                                      </div>
                                    );
                                  }
                                  
                                  return (
                                    <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
                                      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
                                        <div>
                                          <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Total Ativos</span>
                                          <span className="text-sm font-bold text-slate-700">{audienceData.total_active}</span>
                                        </div>
                                        <div>
                                          <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Tipo Predominante</span>
                                          <span className="text-sm font-bold text-slate-700 capitalize">{audienceData.predominant_type}</span>
                                        </div>
                                        {update.melhor_publico && (
                                          <div className="col-span-2">
                                            <span className="text-[10px] font-bold text-emerald-500 uppercase block mb-1">Melhor Público</span>
                                            <span className="text-sm font-bold text-slate-700 truncate block" title={update.melhor_publico}>{update.melhor_publico}</span>
                                          </div>
                                        )}
                                      </div>
                                      
                                      {update.pior_publico && (
                                        <div className="mb-4 p-3 bg-red-50 rounded-lg border border-red-100">
                                          <span className="text-[10px] font-bold text-red-500 uppercase block mb-1">Pior Público (Puxando custo)</span>
                                          <span className="text-sm font-bold text-red-700">{update.pior_publico}</span>
                                        </div>
                                      )}
                                      
                                      {update.observacao_publico && (
                                        <div className="mb-4 p-3 bg-indigo-50 rounded-lg border border-indigo-100">
                                          <span className="text-[10px] font-bold text-indigo-500 uppercase block mb-1">Observação da IA</span>
                                          <span className="text-sm font-medium text-indigo-900">{update.observacao_publico}</span>
                                        </div>
                                      )}

                                      <div className="mt-4 border-t border-slate-100 pt-4">
                                        <span className="text-[10px] font-bold text-slate-400 uppercase block mb-2">Desempenho por Público (Últimos 7 dias)</span>
                                        <div className="space-y-2 max-h-48 overflow-y-auto pr-2">
                                          {audienceData.details.map((adset: any, idx: number) => (
                                            <div key={idx} className="flex items-center justify-between p-2 bg-slate-50 rounded-lg border border-slate-100 text-xs">
                                              <div className="flex-1 min-w-0 pr-2">
                                                <p className="font-semibold text-slate-700 truncate" title={adset.name}>{adset.name}</p>
                                                <p className="text-slate-500 capitalize">{adset.type}</p>
                                              </div>
                                              {adset.performance ? (
                                                <div className="text-right whitespace-nowrap">
                                                  <p className="font-bold text-slate-700">{formatCurrency(adset.performance.costPerResult)} <span className="text-[10px] text-slate-400 font-normal">/ {adset.performance.resultLabel}</span></p>
                                                  <p className="text-slate-500">{adset.performance.results} res. | {formatCurrency(adset.performance.spend)}</p>
                                                </div>
                                              ) : (
                                                <div className="text-right text-slate-400 italic">Sem dados</div>
                                              )}
                                            </div>
                                          ))}
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })()}
                              </div>

                              <div className="mb-8">
                                <div className="flex items-center justify-between mb-3">
                                  <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Dados da Meta</h4>
                                  <div className="flex items-center gap-2">
                                    {update.contexto_do_dia && (
                                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase ${
                                        update.contexto_do_dia === 'melhor_que_media' ? 'bg-emerald-100 text-emerald-700' :
                                        update.contexto_do_dia === 'abaixo_da_media' ? 'bg-red-100 text-red-700' :
                                        'bg-blue-100 text-blue-700'
                                      }`}>
                                        {update.contexto_do_dia.replace(/_/g, ' ')}
                                      </span>
                                    )}
                                    <span className="text-[10px] font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded uppercase">{update.period_label}</span>
                                  </div>
                                </div>
                                <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-4 gap-4">
                                  <div className="p-3 bg-slate-50 rounded-xl text-center border border-slate-100">
                                    <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Impressões</span>
                                    <span className="text-sm font-bold text-slate-700">{update.impressions?.toLocaleString('pt-BR') || 0}</span>
                                  </div>
                                  <div className="p-3 bg-slate-50 rounded-xl text-center border border-slate-100">
                                    <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Cliques</span>
                                    <span className="text-sm font-bold text-slate-700">{update.clicks || 0}</span>
                                  </div>
                                  <div className="p-3 bg-slate-50 rounded-xl text-center border border-slate-100">
                                    <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">CPM</span>
                                    <span className="text-sm font-bold text-slate-700">{formatCurrency(update.cpm)}</span>
                                  </div>
                                  <div className="p-3 bg-slate-50 rounded-xl text-center border border-slate-100">
                                    <span className="text-[10px] font-bold text-slate-400 uppercase block mb-1">Frequência</span>
                                    <span className="text-sm font-bold text-slate-700">{update.frequency?.toFixed(2) || '0.00'}</span>
                                  </div>
                                </div>
                              </div>

                              <div className="space-y-6">
                                <div className="p-4 bg-indigo-50 rounded-xl border border-indigo-100">
                                  <h4 className="text-xs font-bold text-indigo-600 uppercase mb-2 flex items-center gap-2">
                                    <Activity size={14} /> Plano de Ação Sugerido pela IA
                                  </h4>
                                  
                                  {!update.priority ? (
                                    <div className="text-center py-6 text-indigo-400">
                                      <AlertCircle size={24} className="mx-auto mb-2 opacity-50" />
                                      <p className="text-sm font-medium text-indigo-800">Sincronize a conta antes de gerar o plano de ação.</p>
                                    </div>
                                  ) : !update.problema_principal ? (
                                    <div className="text-center py-6 text-indigo-400">
                                      <Activity size={24} className="mx-auto mb-2 opacity-50" />
                                      <p className="text-sm font-medium text-indigo-800 mb-4">A análise inicial foi concluída. Gere o plano de ação detalhado.</p>
                                      <button 
                                        onClick={() => handleGeneratePlan(fullClientData.id)}
                                        disabled={generatingPlan === fullClientData.id}
                                        className="bg-indigo-600 text-white px-4 py-2 rounded-lg text-sm font-bold hover:bg-indigo-700 transition-all flex items-center justify-center gap-2 mx-auto shadow-sm disabled:opacity-50"
                                      >
                                        <RefreshCw size={14} className={generatingPlan === fullClientData.id ? "animate-spin" : ""} /> 
                                        {generatingPlan === fullClientData.id ? "Gerando Plano..." : "Gerar Plano de Ação"}
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="space-y-3">
                                      <div>
                                        <span className="text-[10px] font-bold text-indigo-400 uppercase block">Problema Principal</span>
                                        <p className="text-sm text-indigo-900 font-bold">{update.problema_principal}</p>
                                      </div>
                                    <div>
                                      <span className="text-[10px] font-bold text-indigo-400 uppercase block">Diagnóstico</span>
                                      <p className="text-xs text-indigo-900">{update.explicacao_diagnostico}</p>
                                    </div>
                                    
                                    <div className="pt-2 border-t border-indigo-100">
                                      <span className="text-[10px] font-bold text-indigo-600 uppercase block mb-1">Ajuste Prioritário</span>
                                      <p className="text-sm font-bold text-indigo-700">{update.ajuste_prioritario}</p>
                                    </div>

                                    {update.lista_otimizacoes_imediatas && (
                                      <div className="pt-2 border-t border-indigo-100">
                                        <span className="text-[10px] font-bold text-indigo-600 uppercase block mb-1">Otimizações Imediatas</span>
                                        <ul className="list-disc list-inside text-xs text-indigo-900 space-y-1">
                                          {(() => {
                                            try {
                                              const list = JSON.parse(update.lista_otimizacoes_imediatas);
                                              return Array.isArray(list) ? list.map((item, i) => <li key={i}>{item}</li>) : <li>{update.lista_otimizacoes_imediatas}</li>;
                                            } catch {
                                              return <li>{update.lista_otimizacoes_imediatas}</li>;
                                            }
                                          })()}
                                        </ul>
                                      </div>
                                    )}

                                    {update.lista_testes_recomendados && (
                                      <div className="pt-2 border-t border-indigo-100">
                                        <span className="text-[10px] font-bold text-indigo-600 uppercase block mb-1">Testes Recomendados</span>
                                        <ul className="list-disc list-inside text-xs text-indigo-900 space-y-1">
                                          {(() => {
                                            try {
                                              const list = JSON.parse(update.lista_testes_recomendados);
                                              return Array.isArray(list) ? list.map((item, i) => <li key={i}>{item}</li>) : <li>{update.lista_testes_recomendados}</li>;
                                            } catch {
                                              return <li>{update.lista_testes_recomendados}</li>;
                                            }
                                          })()}
                                        </ul>
                                      </div>
                                    )}

                                    <div className="pt-2 border-t border-indigo-100 grid grid-cols-1 md:grid-cols-3 gap-2">
                                      {update.acao_para_operador && (
                                        <div>
                                          <span className="text-[10px] font-bold text-indigo-400 uppercase block">Operador</span>
                                          <p className="text-xs text-indigo-900">{update.acao_para_operador}</p>
                                        </div>
                                      )}
                                      {update.acao_para_analista && (
                                        <div>
                                          <span className="text-[10px] font-bold text-indigo-400 uppercase block">Analista</span>
                                          <p className="text-xs text-indigo-900">{update.acao_para_analista}</p>
                                        </div>
                                      )}
                                      {update.acao_para_lider && (
                                        <div>
                                          <span className="text-[10px] font-bold text-indigo-400 uppercase block">Líder</span>
                                          <p className="text-xs text-indigo-900">{update.acao_para_lider}</p>
                                        </div>
                                      )}
                                    </div>

                                    {update.alerta_estrategico && (
                                      <div className="pt-2 border-t border-indigo-100">
                                        <span className="text-[10px] font-bold text-red-500 uppercase block mb-1">Alerta Estratégico</span>
                                        <p className="text-xs text-red-700 font-medium">{update.alerta_estrategico}</p>
                                      </div>
                                    )}
                                  </div>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Modal de Mudança Relevante */}
        <AnimatePresence>
          {showRelevantChangeModal && selectedClientForChange && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
              <motion.div 
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="bg-white rounded-3xl shadow-2xl max-w-lg w-full overflow-hidden border border-slate-200"
              >
                <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-amber-50">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-amber-100 rounded-xl flex items-center justify-center text-amber-600">
                      <AlertTriangle size={24} />
                    </div>
                    <div>
                      <h3 className="text-lg font-bold text-amber-900">Relatório de Mudança Relevante</h3>
                      <p className="text-xs text-amber-700 font-medium uppercase tracking-wider">{selectedClientForChange.name}</p>
                    </div>
                  </div>
                  <button 
                    onClick={() => setShowRelevantChangeModal(false)}
                    className="p-2 hover:bg-amber-100 rounded-full transition-colors text-amber-600"
                  >
                    <X size={20} />
                  </button>
                </div>
                
                <div className="p-8 space-y-6">
                  <div className="space-y-2">
                    <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest flex items-center gap-2">
                      <Activity size={14} className="text-indigo-500" /> Mudança Detectada
                    </h4>
                    <p className="text-lg font-bold text-slate-800 leading-tight">
                      {selectedClientForChange.main_problem || selectedClientForChange.priority_reason || "Alteração significativa nas métricas da campanha."}
                    </p>
                  </div>
                  
                  {selectedClientForChange.change_summary && (
                    <div className="p-5 bg-slate-50 rounded-2xl border border-slate-100 space-y-3">
                      <h4 className="text-xs font-bold text-slate-400 uppercase tracking-widest">Relatório Detalhado</h4>
                      <div className="prose prose-sm text-slate-600 leading-relaxed markdown-body">
                        <Markdown remarkPlugins={[remarkGfm]}>{selectedClientForChange.change_summary}</Markdown>
                      </div>
                    </div>
                  )}

                  <div className="p-5 bg-amber-50 rounded-2xl border border-amber-100 space-y-3">
                    <h4 className="text-xs font-bold text-amber-600 uppercase tracking-widest">Causa da Mudança</h4>
                    <p className="text-sm font-medium text-amber-900">
                      {selectedClientForChange.causa_provavel || "A IA identificou uma variação fora do padrão esperado para este cliente no período recente."}
                    </p>
                  </div>
                  
                  <div className="p-5 bg-indigo-50 rounded-2xl border border-indigo-100 space-y-3">
                    <h4 className="text-xs font-bold text-indigo-400 uppercase tracking-widest">Soluções e Recomendações</h4>
                    <div className="space-y-3">
                      <div className="flex gap-3">
                        <div className="w-6 h-6 bg-indigo-100 rounded-full flex items-center justify-center text-indigo-600 shrink-0 mt-0.5">
                          <Check size={14} />
                        </div>
                        <p className="text-sm text-indigo-900 font-medium">
                          {selectedClientForChange.recommended_action || selectedClientForChange.priority_adjustment || "Aguardando análise detalhada para recomendação específica."}
                        </p>
                      </div>
                      
                      {selectedClientForChange.problem_category && (
                        <div className="inline-block px-3 py-1 bg-white border border-indigo-100 rounded-full text-[10px] font-bold text-indigo-600 uppercase tracking-wider">
                          Categoria: {selectedClientForChange.problem_category}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
                
                <div className="p-6 bg-slate-50 border-t border-slate-100 flex gap-3">
                  <button 
                    onClick={() => setShowRelevantChangeModal(false)}
                    className="flex-1 py-3 bg-white border border-slate-200 text-slate-700 rounded-xl font-bold text-sm hover:bg-slate-100 transition-all"
                  >
                    Fechar
                  </button>
                  <button 
                    onClick={() => {
                      setShowRelevantChangeModal(false);
                      handleSyncClient(selectedClientForChange.id, 'today');
                    }}
                    className="flex-1 py-3 bg-indigo-600 text-white rounded-xl font-bold text-sm hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-200 flex items-center justify-center gap-2"
                  >
                    <RefreshCw size={16} /> Reanalisar Agora
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}
