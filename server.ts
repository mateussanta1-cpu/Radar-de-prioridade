import express from "express";
import cookieParser from "cookie-parser";
import { createServer as createViteServer } from "vite";
import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";
import { fetchAccountInsights, extractMainResult, fetchAdSetsTargeting, exchangeCodeForToken, fetchUserAdAccounts } from "./server/metaService.js";
import dotenv from "dotenv";
import { GoogleGenAI, Type } from "@google/genai";
import { randomUUID } from "crypto";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const db = new Database("radar.db");
db.pragma('foreign_keys = ON');

// Initialize database
db.exec(`
  CREATE TABLE IF NOT EXISTS meta_sessions (
    id TEXT PRIMARY KEY,
    access_token TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS meta_tokens (
    ad_account_id TEXT PRIMARY KEY,
    access_token TEXT NOT NULL,
    name TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS clients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    segment TEXT NOT NULL,
    city TEXT,
    responsible TEXT NOT NULL,
    operator TEXT,
    meta_ad_account_id TEXT,
    meta_access_token TEXT,
    objective TEXT NOT NULL,
    status TEXT DEFAULT 'Ativo',
    initial_notes TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS status_updates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER NOT NULL,
    daily_investment REAL,
    main_result TEXT,
    cost_per_result REAL,
    result_volume INTEGER,
    ctr REAL,
    operator_obs TEXT,
    analyst_obs TEXT,
    perceived_situation TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (client_id) REFERENCES clients (id)
  );

  CREATE TABLE IF NOT EXISTS ai_analyses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER NOT NULL,
    status_update_id INTEGER NOT NULL,
    priority TEXT NOT NULL, -- Alta, Média, Baixa
    priority_score INTEGER DEFAULT 0,
    priority_reason TEXT,
    probable_cause TEXT,
    account_risk TEXT,
    recommended_action TEXT,
    suggested_responsible TEXT,
    strategic_obs TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (client_id) REFERENCES clients (id),
    FOREIGN KEY (status_update_id) REFERENCES status_updates (id)
  );
  CREATE TABLE IF NOT EXISTS meta_account_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER NOT NULL,
    meta_ad_account_id TEXT NOT NULL,
    data_coleta DATETIME DEFAULT CURRENT_TIMESTAMP,
    period_label TEXT NOT NULL,
    result_label TEXT,
    spend REAL,
    impressions INTEGER,
    reach INTEGER,
    clicks INTEGER,
    ctr REAL,
    cpc REAL,
    cpm REAL,
    frequency REAL,
    results_count INTEGER,
    cost_per_result REAL,
    has_eligible_campaigns INTEGER DEFAULT 1,
    eligible_campaigns_count INTEGER DEFAULT 0,
    campaign_level_data_json TEXT,
    adset_level_data_json TEXT,
    ad_level_data_json TEXT,
    raw_response_json TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (client_id) REFERENCES clients (id)
  );

  CREATE TABLE IF NOT EXISTS ai_priority_analyses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER NOT NULL,
    snapshot_id INTEGER NOT NULL,
    score_prioridade INTEGER,
    nivel_prioridade TEXT,
    motivo_prioridade TEXT,
    causa_provavel TEXT,
    risco_conta TEXT,
    acao_recomendada TEXT,
    responsavel_sugerido TEXT,
    observacao_estrategica TEXT,
    categoria_problema TEXT,
    performance_trend TEXT,
    relevant_change BOOLEAN DEFAULT 0,
    change_summary TEXT,
    problema_principal TEXT,
    explicacao_diagnostico TEXT,
    ajuste_prioritario TEXT,
    lista_otimizacoes_imediatas TEXT,
    lista_testes_recomendados TEXT,
    acao_para_operador TEXT,
    acao_para_analista TEXT,
    acao_para_lider TEXT,
    alerta_estrategico TEXT,
    nivel_confianca_analise TEXT,
    acao_imediata_hoje TEXT,
    acao_teste_3_dias TEXT,
    acao_estrategica_acompanhamento TEXT,
    mensagem_alinhamento TEXT,
    score_tecnico INTEGER DEFAULT 0,
    criativo_saturado BOOLEAN DEFAULT 0,
    oportunidade_escala BOOLEAN DEFAULT 0,
    data_confidence TEXT DEFAULT 'MEDIUM',
    contexto_do_dia TEXT,
    melhor_publico TEXT,
    pior_publico TEXT,
    observacao_publico TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (client_id) REFERENCES clients (id),
    FOREIGN KEY (snapshot_id) REFERENCES meta_account_snapshots (id)
  );

  CREATE TABLE IF NOT EXISTS sync_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER,
    meta_ad_account_id TEXT,
    status TEXT,
    mensagem TEXT,
    requested_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    completed_at DATETIME,
    FOREIGN KEY (client_id) REFERENCES clients (id)
  );

  CREATE TABLE IF NOT EXISTS action_plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER NOT NULL,
    snapshot_id INTEGER NOT NULL,
    analysis_id INTEGER NOT NULL,
    problema_principal TEXT,
    explicacao_diagnostico TEXT,
    ajuste_prioritario TEXT,
    lista_otimizacoes_imediatas TEXT, -- JSON array
    lista_testes_recomendados TEXT, -- JSON array
    acao_para_operador TEXT,
    acao_para_analista TEXT,
    acao_para_lider TEXT,
    alerta_estrategico TEXT,
    nivel_confianca_analise TEXT,
    generated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    source TEXT DEFAULT 'manual', -- manual ou automatic
    FOREIGN KEY (client_id) REFERENCES clients (id),
    FOREIGN KEY (snapshot_id) REFERENCES meta_account_snapshots (id),
    FOREIGN KEY (analysis_id) REFERENCES ai_priority_analyses (id)
  );

  CREATE TABLE IF NOT EXISTS alignment_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER NOT NULL,
    snapshot_id INTEGER NOT NULL,
    analysis_id INTEGER NOT NULL,
    message_text TEXT,
    generated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    source TEXT DEFAULT 'manual', -- manual ou automatic
    FOREIGN KEY (client_id) REFERENCES clients (id),
    FOREIGN KEY (snapshot_id) REFERENCES meta_account_snapshots (id),
    FOREIGN KEY (analysis_id) REFERENCES ai_priority_analyses (id)
  );

  CREATE TABLE IF NOT EXISTS sync_summaries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    completed_at DATETIME,
    total_clients INTEGER DEFAULT 0,
    success_count INTEGER DEFAULT 0,
    error_count INTEGER DEFAULT 0,
    high_priority_count INTEGER DEFAULT 0,
    medium_priority_count INTEGER DEFAULT 0,
    stable_count INTEGER DEFAULT 0,
    critical_clients_json TEXT, -- JSON array of client names
    problem_categories_json TEXT, -- JSON object { category: count }
    status TEXT, -- running, completed, error
    next_expected_sync_at DATETIME
  );

  CREATE TABLE IF NOT EXISTS sync_errors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    erro TEXT,
    mensagem TEXT,
    contexto TEXT,
    FOREIGN KEY (client_id) REFERENCES clients (id)
  );

  CREATE TABLE IF NOT EXISTS ai_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER,
    prompt_usado TEXT,
    resposta_ia TEXT,
    tokens_utilizados INTEGER,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (client_id) REFERENCES clients (id)
  );

  CREATE TABLE IF NOT EXISTS global_sync_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    last_global_sync_at DATETIME,
    last_global_sync_window TEXT,
    last_global_sync_date TEXT,
    last_global_sync_status TEXT
  );

  INSERT OR IGNORE INTO global_sync_state (id, last_global_sync_status) VALUES (1, 'never');
`);

try {
  db.exec("ALTER TABLE clients ADD COLUMN last_auto_sync_at DATETIME");
  db.exec("ALTER TABLE clients ADD COLUMN last_auto_sync_status TEXT");
  db.exec("ALTER TABLE clients ADD COLUMN last_auto_sync_message TEXT");
} catch (e) {}

try {
  db.exec("ALTER TABLE clients ADD COLUMN meta_ad_account_id TEXT");
  db.exec("ALTER TABLE clients ADD COLUMN updated_at DATETIME DEFAULT CURRENT_TIMESTAMP");
} catch (e) {
  // Columns already exist
}

try {
  db.exec("ALTER TABLE clients ADD COLUMN meta_access_token TEXT");
} catch (e) {
  // Column already exists
}

try {
  db.exec("ALTER TABLE ai_priority_analyses ADD COLUMN contexto_do_dia TEXT");
} catch (e) {
  // Column already exists
}

try {
  db.exec("ALTER TABLE ai_priority_analyses ADD COLUMN melhor_publico TEXT");
  db.exec("ALTER TABLE ai_priority_analyses ADD COLUMN pior_publico TEXT");
  db.exec("ALTER TABLE ai_priority_analyses ADD COLUMN observacao_publico TEXT");
} catch (e) {
  // Columns already exist
}

try {
  db.exec("ALTER TABLE clients ADD COLUMN operator TEXT");
} catch (e) {
  // Column already exists
}

try {
  db.exec("ALTER TABLE clients ADD COLUMN meta_access_token TEXT");
} catch (e) {
  // Column already exists
}

try {
  db.exec("ALTER TABLE clients ADD COLUMN tipo_publico TEXT DEFAULT 'medio_popular'");
} catch (e) {
  // Column already exists
}

try {
  db.exec("ALTER TABLE ai_analyses ADD COLUMN priority_score INTEGER DEFAULT 0");
} catch (e) {
  // Column already exists or table doesn't exist yet
}

try {
  db.exec("ALTER TABLE ai_priority_analyses ADD COLUMN problema_principal TEXT");
  db.exec("ALTER TABLE ai_priority_analyses ADD COLUMN explicacao_diagnostico TEXT");
  db.exec("ALTER TABLE ai_priority_analyses ADD COLUMN ajuste_prioritario TEXT");
  db.exec("ALTER TABLE ai_priority_analyses ADD COLUMN lista_otimizacoes_imediatas TEXT");
  db.exec("ALTER TABLE ai_priority_analyses ADD COLUMN lista_testes_recomendados TEXT");
  db.exec("ALTER TABLE ai_priority_analyses ADD COLUMN acao_para_operador TEXT");
  db.exec("ALTER TABLE ai_priority_analyses ADD COLUMN acao_para_analista TEXT");
  db.exec("ALTER TABLE ai_priority_analyses ADD COLUMN acao_para_lider TEXT");
  db.exec("ALTER TABLE ai_priority_analyses ADD COLUMN alerta_estrategico TEXT");
  db.exec("ALTER TABLE ai_priority_analyses ADD COLUMN nivel_confianca_analise TEXT");
} catch (e) {
  // Columns already exist
}

try {
  db.exec("ALTER TABLE meta_account_snapshots ADD COLUMN result_label TEXT");
} catch (e) {}

try {
  db.exec("ALTER TABLE meta_account_snapshots ADD COLUMN has_eligible_campaigns INTEGER DEFAULT 1");
} catch (e) {}

try {
  db.exec("ALTER TABLE meta_account_snapshots ADD COLUMN eligible_campaigns_count INTEGER DEFAULT 0");
} catch (e) {}

try {
  db.exec("ALTER TABLE ai_priority_analyses ADD COLUMN performance_trend TEXT");
  db.exec("ALTER TABLE ai_priority_analyses ADD COLUMN relevant_change BOOLEAN DEFAULT 0");
  db.exec("ALTER TABLE ai_priority_analyses ADD COLUMN change_summary TEXT");
} catch (e) {
  // Columns already exist
}

try {
  db.exec("ALTER TABLE clients ADD COLUMN status TEXT DEFAULT 'Ativo'");
  db.exec("ALTER TABLE clients ADD COLUMN investimento_diario_planejado REAL");
  db.exec("ALTER TABLE clients ADD COLUMN investimento_mensal_planejado REAL");
  db.exec("ALTER TABLE clients ADD COLUMN investimento_inclui_imposto_meta INTEGER DEFAULT 0");
  db.exec("ALTER TABLE clients ADD COLUMN importancia_estrategica TEXT DEFAULT 'média'");
} catch (e) {}

try {
  db.exec("ALTER TABLE ai_priority_analyses ADD COLUMN acao_imediata_hoje TEXT");
  db.exec("ALTER TABLE ai_priority_analyses ADD COLUMN acao_teste_3_dias TEXT");
  db.exec("ALTER TABLE ai_priority_analyses ADD COLUMN acao_estrategica_acompanhamento TEXT");
} catch (e) {
  // Columns already exist
}

try {
  db.exec("ALTER TABLE ai_priority_analyses ADD COLUMN score_tecnico INTEGER DEFAULT 0");
  db.exec("ALTER TABLE ai_priority_analyses ADD COLUMN criativo_saturado BOOLEAN DEFAULT 0");
  db.exec("ALTER TABLE ai_priority_analyses ADD COLUMN oportunidade_escala BOOLEAN DEFAULT 0");
  db.exec("ALTER TABLE ai_priority_analyses ADD COLUMN data_confidence TEXT DEFAULT 'MEDIUM'");
} catch (e) {}

try {
  db.exec("ALTER TABLE ai_priority_analyses ADD COLUMN mensagem_alinhamento TEXT");
} catch (e) {
  // Column already exists
}

try {
  db.exec("ALTER TABLE clients ADD COLUMN investimento_diario_planejado REAL");
  db.exec("ALTER TABLE clients ADD COLUMN investimento_mensal_planejado REAL");
  db.exec("ALTER TABLE clients ADD COLUMN investimento_inclui_imposto_meta INTEGER DEFAULT 0");
  db.exec("ALTER TABLE clients ADD COLUMN importancia_estrategica TEXT");
  db.exec("ALTER TABLE clients ADD COLUMN valor_imposto_diario REAL");
  db.exec("ALTER TABLE clients ADD COLUMN valor_para_anuncios_diario REAL");
  db.exec("ALTER TABLE clients ADD COLUMN valor_total_diario_com_imposto REAL");
  db.exec("ALTER TABLE clients ADD COLUMN valor_imposto_mensal REAL");
  db.exec("ALTER TABLE clients ADD COLUMN valor_para_anuncios_mensal REAL");
  db.exec("ALTER TABLE clients ADD COLUMN valor_total_mensal_com_imposto REAL");
} catch (e) {
  // Columns already exist
}

import { AUDIENCE_PARAMS } from './src/constants';

async function startServer() {
const app = express();
  const PORT = 3000;

  app.use(express.json());
  app.use(cookieParser());

  // API Routes
  app.get("/api/auth/url", (req, res) => {
    const redirectUri = (req.query.redirect_uri as string) || `${process.env.APP_URL}/api/auth/callback`;
    
    const params = new URLSearchParams({
      client_id: process.env.META_APP_ID || "",
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "ads_management,ads_read",
      state: redirectUri // Pass redirectUri in state so we can use it in callback
    });
    
    const authUrl = `https://www.facebook.com/v19.0/dialog/oauth?${params}`;
    res.json({ url: authUrl });
  });

  app.get(["/api/auth/callback", "/api/auth/callback/"], async (req, res) => {
    const { code, state } = req.query;
    
    if (!code) {
      return res.status(400).send("No code provided");
    }

    try {
      // The redirect URI must exactly match what was sent in the auth request
      const redirectUri = (state as string) || `${process.env.APP_URL}/api/auth/callback`;
      
      const tokenData = await exchangeCodeForToken(code as string, redirectUri);
      
      const sessionId = randomUUID();
      db.prepare("INSERT INTO meta_sessions (id, access_token) VALUES (?, ?)").run(sessionId, tokenData.access_token);

      // Fetch user ad accounts and store the mapping
      try {
        const accounts = await fetchUserAdAccounts(tokenData.access_token);
        const insertStmt = db.prepare("INSERT OR REPLACE INTO meta_tokens (ad_account_id, access_token, name, updated_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP)");
        const insertMany = db.transaction((accounts) => {
          for (const account of accounts) {
            insertStmt.run(account.id, tokenData.access_token, account.name);
          }
        });
        insertMany(accounts);
      } catch (e) {
        console.error("Failed to fetch and store ad accounts:", e);
      }

      res.cookie("meta_session_id", sessionId, {
        httpOnly: true,
        secure: true,
        sameSite: "none",
        maxAge: 60 * 60 * 24 * 30 * 1000 // 30 days
      });

      // Send success message to parent window and close popup
      res.send(`
        <html>
          <body>
            <script>
              if (window.opener) {
                window.opener.postMessage({ type: 'OAUTH_AUTH_SUCCESS' }, '*');
                window.close();
              } else {
                window.location.href = '/';
              }
            </script>
            <p>Autenticação concluída com sucesso. Esta janela será fechada automaticamente.</p>
          </body>
        </html>
      `);
    } catch (error) {
      console.error("OAuth callback error:", error);
      res.status(500).send("Authentication failed");
    }
  });

  app.get("/api/meta/connected-accounts", (req, res) => {
    try {
      const accounts = db.prepare("SELECT ad_account_id as id, name FROM meta_tokens ORDER BY name").all();
      res.json(accounts);
    } catch (error) {
      console.error("Error fetching connected accounts:", error);
      res.status(500).json({ error: "Failed to fetch connected accounts" });
    }
  });

  app.get("/api/meta/adaccounts", async (req, res) => {
    const sessionId = req.cookies.meta_session_id;
    if (!sessionId) {
      return res.status(401).json({ error: "No active session" });
    }

    const session = db.prepare("SELECT access_token FROM meta_sessions WHERE id = ?").get(sessionId) as { access_token: string } | undefined;
    if (!session) {
      return res.status(401).json({ error: "Invalid session" });
    }

    try {
      const accounts = await fetchUserAdAccounts(session.access_token);
      res.json(accounts);
    } catch (error) {
      console.error("Error fetching ad accounts:", error);
      res.status(500).json({ error: "Failed to fetch ad accounts" });
    }
  });

  app.get("/api/sync-summaries", (req, res) => {
    const summaries = db.prepare("SELECT * FROM sync_summaries ORDER BY started_at DESC LIMIT 50").all();
    res.json(summaries);
  });

  app.get("/api/sync-status", (req, res) => {
    const lastSummary = db.prepare("SELECT * FROM sync_summaries ORDER BY started_at DESC LIMIT 1").get();
    const globalState = db.prepare("SELECT * FROM global_sync_state WHERE id = 1").get();
    res.json({ lastSummary, globalState });
  });

  app.get("/api/check-auto-sync", (req, res) => {
    const now = new Date();
    // Adjust to local time if needed, but usually server time is UTC. 
    // The user provided current local time: 2026-03-11T19:36:18-07:00
    // I'll use the hour and minute from the current date object.
    const hours = now.getHours();
    const minutes = now.getMinutes();
    const currentTimeStr = `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
    const currentDateStr = now.toISOString().split('T')[0];

    const windows = [
      { name: 'Manhã', start: '08:50', end: '11:00' },
      { name: 'Tarde', start: '13:00', end: '15:30' },
      { name: 'Final do dia', start: '17:30', end: '20:00' }
    ];

    const currentWindow = windows.find(w => currentTimeStr >= w.start && currentTimeStr <= w.end);

    if (!currentWindow) {
      return res.json({ shouldSync: false, reason: 'Fora das janelas de sincronização', currentTime: currentTimeStr });
    }

    const globalState: any = db.prepare("SELECT * FROM global_sync_state WHERE id = 1").get();

    if (globalState.last_global_sync_date === currentDateStr && globalState.last_global_sync_window === currentWindow.name) {
      return res.json({ shouldSync: false, reason: `Janela ${currentWindow.name} já sincronizada hoje`, window: currentWindow.name });
    }

    // Check if a sync is already running
    const runningSync = db.prepare("SELECT * FROM sync_summaries WHERE status = 'running'").get();
    if (runningSync) {
      return res.json({ shouldSync: false, reason: 'Uma sincronização já está em andamento' });
    }

    // Check if there are any clients to sync
    const syncableClients = db.prepare("SELECT count(*) as count FROM clients WHERE meta_ad_account_id IS NOT NULL AND TRIM(meta_ad_account_id) != ''").get() as any;
    if (!syncableClients || syncableClients.count === 0) {
      return res.json({ shouldSync: false, reason: 'Nenhum cliente configurado para sincronização' });
    }

    res.json({ 
      shouldSync: true, 
      window: currentWindow.name, 
      currentTime: currentTimeStr,
      nextExpected: windows.find(w => w.start > currentTimeStr)?.start || windows[0].start
    });
  });

  app.post("/api/sync-all-clients", async (req, res) => {
    const secret = req.headers["x-internal-sync-secret"] || req.body.secret;
    const windowName = req.body.window;
    const AUTO_SYNC_SECRET = process.env.AUTO_SYNC_SECRET || "radar-secret-123";

    if (secret !== AUTO_SYNC_SECRET) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    // Check if a sync is already running (Lock)
    const runningSync = db.prepare("SELECT * FROM sync_summaries WHERE status = 'running'").get();
    if (runningSync) {
      return res.status(409).json({ error: "Uma sincronização já está em andamento" });
    }

    const clients = db.prepare("SELECT * FROM clients WHERE meta_ad_account_id IS NOT NULL AND TRIM(meta_ad_account_id) != ''").all() as any[];
    
    if (clients.length === 0) {
      console.log("[AutoSync] No clients with Meta Ad Account ID found to sync.");
      return res.status(400).json({ error: "Nenhum cliente com ID de Conta de Anúncios configurado para sincronizar." });
    }

    console.log("[AutoSync] Starting batch synchronization...");
    
    const summaryId = db.prepare("INSERT INTO sync_summaries (status) VALUES ('running')").run().lastInsertRowid;
    
    let successCount = 0;
    let errorCount = 0;
    let highCount = 0;
    let mediumCount = 0;
    let stableCount = 0;
    const criticalClients: string[] = [];
    const categories: Record<string, number> = {};

    res.json({ message: "Sync started", summaryId });

    // Run in background
    (async () => {
      for (const client of clients) {
        try {
          console.log(`[AutoSync] Processing client: ${client.name}`);
          
          // Get token from meta_tokens
          const tokenRecord = db.prepare("SELECT access_token FROM meta_tokens WHERE ad_account_id = ?").get(client.meta_ad_account_id) as { access_token: string } | undefined;
          const accessToken = tokenRecord?.access_token || client.meta_access_token;

          // 1. Fetch insights
          const insights = await fetchAccountInsights(client.meta_ad_account_id, 'last_7d', accessToken);
          const { volume, cost, main_result_label, hasEligibleCampaigns, eligibleCampaignsCount, eligibleCampaignIds } = extractMainResult(insights, client.objective);

          let adsetsResponse = [];
          try {
            const allAdsets = await fetchAdSetsTargeting(client.meta_ad_account_id, accessToken);
            adsetsResponse = allAdsets.filter((adset: any) => eligibleCampaignIds.includes(adset.campaign_id));
          } catch (adsetError) {
            console.error(`[AutoSync] Failed to fetch adsets for client ${client.id}:`, adsetError);
          }
          
          const data: any = insights.data && insights.data.length > 0 ? insights.data[0] : {};

          // 2. Save snapshot
          const snapshotId = db.prepare(`
            INSERT INTO meta_account_snapshots (
              client_id, meta_ad_account_id, period_label, result_label, spend, impressions, reach, clicks, ctr, cpc, cpm, frequency, results_count, cost_per_result, has_eligible_campaigns, eligible_campaigns_count, raw_response_json, adset_level_data_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            client.id, client.meta_ad_account_id, 'last_7d', main_result_label,
            parseFloat(data.spend || '0'), parseInt(data.impressions || '0'), parseInt(data.reach || '0'),
            parseInt(data.clicks || '0'), parseFloat(data.ctr || '0'),
            parseFloat(data.cpm || '0'), parseFloat(data.frequency || '0'), volume, cost,
            hasEligibleCampaigns ? 1 : 0,
            eligibleCampaignsCount,
            JSON.stringify(insights),
            JSON.stringify(adsetsResponse)
          ).lastInsertRowid;

          const snapshot = db.prepare("SELECT * FROM meta_account_snapshots WHERE id = ?").get(snapshotId) as any;

          // 3. Detect relevant change
          const previousSnapshot = db.prepare(`
            SELECT * FROM meta_account_snapshots 
            WHERE client_id = ? AND id < ? 
            ORDER BY id DESC LIMIT 1
          `).get(client.id, snapshotId) as any;

          let performanceTrend = 'stable';
          let relevantChange = false;

          if (previousSnapshot) {
            const costDiff = ((snapshot.cost_per_result - previousSnapshot.cost_per_result) / previousSnapshot.cost_per_result) * 100;
            const volumeDiff = ((snapshot.results_count - previousSnapshot.results_count) / previousSnapshot.results_count) * 100;

            if (costDiff > 20 || volumeDiff < -20) {
              performanceTrend = 'down';
              relevantChange = true;
            } else if (costDiff < -20 || volumeDiff > 20) {
              performanceTrend = 'up';
              relevantChange = true;
            }
          }

          // 4. Generate Analysis - REMOVED FROM BACKEND (Moved to Frontend)
          /*
          const analysis = await generatePriorityAnalysis(client, snapshot);
          ...
          */

          // Update client status to indicate sync is done but analysis is pending
          db.prepare(`
            UPDATE clients SET 
              last_auto_sync_at = CURRENT_TIMESTAMP,
              last_auto_sync_status = 'success',
              last_auto_sync_message = 'Sincronização concluída. Aguardando análise da IA...',
              updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
          `).run(client.id);

          successCount++;
          // We can't count priorities here anymore as they are generated on frontend
          stableCount++; 

        } catch (err: any) {
          console.error(`[AutoSync] Error processing client ${client.name}:`, err);
          errorCount++;
          db.prepare(`
            UPDATE clients SET 
              last_auto_sync_at = CURRENT_TIMESTAMP,
              last_auto_sync_status = 'error',
              last_auto_sync_message = ?
            WHERE id = ?
          `).run(err.message || 'Erro desconhecido', client.id);
        }
      }

      const nextSync = new Date();
      nextSync.setHours(nextSync.getHours() + 12);

      db.prepare(`
        UPDATE sync_summaries SET 
          completed_at = CURRENT_TIMESTAMP,
          total_clients = ?,
          success_count = ?,
          error_count = ?,
          high_priority_count = ?,
          medium_priority_count = ?,
          stable_count = ?,
          critical_clients_json = ?,
          problem_categories_json = ?,
          status = 'completed',
          next_expected_sync_at = ?
        WHERE id = ?
      `).run(
        clients.length, successCount, errorCount, highCount, mediumCount, stableCount,
        JSON.stringify(criticalClients), JSON.stringify(categories),
        nextSync.toISOString(), summaryId
      );

      // Update global sync state
      db.prepare(`
        UPDATE global_sync_state SET 
          last_global_sync_at = CURRENT_TIMESTAMP,
          last_global_sync_window = ?,
          last_global_sync_date = ?,
          last_global_sync_status = 'success'
        WHERE id = 1
      `).run(windowName || 'Manual', new Date().toISOString().split('T')[0]);

      console.log(`[AutoSync] Batch synchronization completed. Success: ${successCount}, Failed: ${errorCount}`);
    })();
  });

  app.post("/api/sync-summaries/log", (req, res) => {
    const { total, success, error, high, medium, stable, criticalClients, categories, windowName } = req.body;
    
    const nextSync = new Date();
    nextSync.setHours(nextSync.getHours() + 12);

    db.prepare(`
      INSERT INTO sync_summaries (
        status, completed_at, total_clients, success_count, error_count,
        high_priority_count, medium_priority_count, stable_count,
        critical_clients_json, problem_categories_json, next_expected_sync_at
      ) VALUES (
        'completed', CURRENT_TIMESTAMP, ?, ?, ?, ?, ?, ?, ?, ?, ?
      )
    `).run(
      total || 0, success || 0, error || 0, high || 0, medium || 0, stable || 0,
      JSON.stringify(criticalClients || []), JSON.stringify(categories || {}),
      nextSync.toISOString()
    );

    db.prepare(`
      UPDATE global_sync_state SET 
        last_global_sync_at = CURRENT_TIMESTAMP,
        last_global_sync_window = ?,
        last_global_sync_date = ?,
        last_global_sync_status = 'success'
      WHERE id = 1
    `).run(windowName || 'Manual', new Date().toISOString().split('T')[0]);

    res.json({ success: true });
  });

  app.get("/api/clients", (req, res) => {
    const period = req.query.period as string;
    
    let query = `
      SELECT 
        c.*, 
        a.nivel_prioridade as priority, 
        a.score_prioridade as priority_score,
        a.score_tecnico,
        a.motivo_prioridade as priority_reason, 
        a.acao_recomendada as recommended_action,
        a.problema_principal as main_problem,
        a.categoria_problema as problem_category,
        a.performance_trend,
        a.relevant_change,
        a.change_summary,
        a.causa_provavel,
        a.ajuste_prioritario as priority_adjustment,
        s.created_at as last_update,
        s.cost_per_result as last_cost_per_result,
        s.results_count as last_result_volume,
        s.ctr as last_ctr,
        s.frequency as last_frequency,
        s.result_label as last_result_label,
        s.period_label as last_period_label,
        s.has_eligible_campaigns as has_eligible_campaigns,
        a.nivel_confianca_analise,
        a.contexto_do_dia,
        l.status as sync_status,
        l.mensagem as sync_message
      FROM clients c
      LEFT JOIN (
        SELECT a1.client_id, MAX(a1.id) as max_id 
        FROM ai_priority_analyses a1
        ${period ? `JOIN meta_account_snapshots s1 ON a1.snapshot_id = s1.id WHERE s1.period_label = ?` : ''}
        GROUP BY a1.client_id
      ) latest_a ON c.id = latest_a.client_id
      LEFT JOIN ai_priority_analyses a ON latest_a.max_id = a.id
      LEFT JOIN (
        SELECT s2.client_id, MAX(s2.id) as max_id
        FROM meta_account_snapshots s2
        ${period ? `WHERE s2.period_label = ?` : ''}
        GROUP BY s2.client_id
      ) latest_s ON c.id = latest_s.client_id
      LEFT JOIN meta_account_snapshots s ON latest_s.max_id = s.id
      LEFT JOIN (
        SELECT client_id, MAX(id) as max_id
        FROM sync_logs
        GROUP BY client_id
      ) latest_l ON c.id = latest_l.client_id
      LEFT JOIN sync_logs l ON latest_l.max_id = l.id
      ORDER BY 
        CASE 
          WHEN a.nivel_prioridade = 'Alta' AND a.relevant_change = 1 THEN 1
          WHEN a.nivel_prioridade = 'Alta' THEN 2
          WHEN a.nivel_prioridade = 'Média' AND a.relevant_change = 1 THEN 3
          WHEN a.nivel_prioridade = 'Média' THEN 4
          WHEN a.nivel_prioridade = 'Baixa' THEN 5
          ELSE 6
        END ASC,
        a.score_tecnico DESC,
        c.name ASC
    `;

    try {
      const clients = period 
        ? db.prepare(query).all(period, period) 
        : db.prepare(query).all();
      res.json(clients);
    } catch (error) {
      console.error("Error fetching clients:", error);
      res.status(500).json({ error: "Failed to fetch clients" });
    }
  });

  app.post("/api/clients", (req, res) => {
    console.log("Registering client:", req.body);
    try {
      const { 
        name, segment, city, responsible, operator, meta_ad_account_id, objective, tipo_publico, initial_notes, status,
        investimento_diario_planejado, investimento_mensal_planejado, investimento_inclui_imposto_meta, importancia_estrategica,
        valor_imposto_diario, valor_para_anuncios_diario, valor_total_diario_com_imposto,
        valor_imposto_mensal, valor_para_anuncios_mensal, valor_total_mensal_com_imposto, meta_access_token
      } = req.body;
      const info = db.prepare(
        `INSERT INTO clients (
          name, segment, city, responsible, operator, meta_ad_account_id, objective, tipo_publico, initial_notes, status,
          investimento_diario_planejado, investimento_mensal_planejado, investimento_inclui_imposto_meta, importancia_estrategica,
          valor_imposto_diario, valor_para_anuncios_diario, valor_total_diario_com_imposto,
          valor_imposto_mensal, valor_para_anuncios_mensal, valor_total_mensal_com_imposto, meta_access_token
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        name, segment, city, responsible, operator, meta_ad_account_id, objective, tipo_publico || 'medio_popular', initial_notes, status || 'Ativo',
        investimento_diario_planejado, investimento_mensal_planejado, investimento_inclui_imposto_meta ? 1 : 0, importancia_estrategica,
        valor_imposto_diario, valor_para_anuncios_diario, valor_total_diario_com_imposto,
        valor_imposto_mensal, valor_para_anuncios_mensal, valor_total_mensal_com_imposto, meta_access_token
      );
      console.log("Client registered with ID:", info.lastInsertRowid);
      res.json({ id: info.lastInsertRowid });
    } catch (error) {
      console.error("Error registering client:", error);
      res.status(500).json({ error: "Failed to register client" });
    }
  });

  app.put("/api/clients/:id", (req, res) => {
    const { id } = req.params;
    try {
      const { 
        name, segment, city, responsible, operator, meta_ad_account_id, objective, tipo_publico, initial_notes, status,
        investimento_diario_planejado, investimento_mensal_planejado, investimento_inclui_imposto_meta, importancia_estrategica,
        valor_imposto_diario, valor_para_anuncios_diario, valor_total_diario_com_imposto,
        valor_imposto_mensal, valor_para_anuncios_mensal, valor_total_mensal_com_imposto, meta_access_token
      } = req.body;
      
      let query = `UPDATE clients SET 
          name = ?, segment = ?, city = ?, responsible = ?, operator = ?, meta_ad_account_id = ?, objective = ?, tipo_publico = ?, initial_notes = ?, status = ?,
          investimento_diario_planejado = ?, investimento_mensal_planejado = ?, investimento_inclui_imposto_meta = ?, importancia_estrategica = ?,
          valor_imposto_diario = ?, valor_para_anuncios_diario = ?, valor_total_diario_com_imposto = ?,
          valor_imposto_mensal = ?, valor_para_anuncios_mensal = ?, valor_total_mensal_com_imposto = ?,
          updated_at = CURRENT_TIMESTAMP`;
      
      const params = [
        name, segment, city, responsible, operator, meta_ad_account_id, objective, tipo_publico || 'medio_popular', initial_notes, status || 'Ativo',
        investimento_diario_planejado, investimento_mensal_planejado, investimento_inclui_imposto_meta ? 1 : 0, importancia_estrategica,
        valor_imposto_diario, valor_para_anuncios_diario, valor_total_diario_com_imposto,
        valor_imposto_mensal, valor_para_anuncios_mensal, valor_total_mensal_com_imposto
      ];

      if (meta_access_token !== undefined) {
        query += `, meta_access_token = ?`;
        params.push(meta_access_token);
      }

      query += ` WHERE id = ?`;
      params.push(id);

      db.prepare(query).run(...params);
      res.json({ success: true });
    } catch (error) {
      console.error("Error updating client:", error);
      res.status(500).json({ error: "Failed to update client" });
    }
  });

  app.delete("/api/clients/:id", (req, res) => {
    const { id } = req.params;
    console.log(`Attempting to delete client with ID: ${id}`);
    try {
      const deleteActionPlans = db.prepare("DELETE FROM action_plans WHERE client_id = ?");
      const deleteAlignmentMessages = db.prepare("DELETE FROM alignment_messages WHERE client_id = ?");
      const deletePriorityAnalyses = db.prepare("DELETE FROM ai_priority_analyses WHERE client_id = ?");
      const deleteAnalyses = db.prepare("DELETE FROM ai_analyses WHERE client_id = ?");
      const deleteStatusUpdates = db.prepare("DELETE FROM status_updates WHERE client_id = ?");
      const deleteSnapshots = db.prepare("DELETE FROM meta_account_snapshots WHERE client_id = ?");
      const deleteSyncLogs = db.prepare("DELETE FROM sync_logs WHERE client_id = ?");
      const deleteSyncErrors = db.prepare("DELETE FROM sync_errors WHERE client_id = ?");
      const deleteAiLogs = db.prepare("DELETE FROM ai_logs WHERE client_id = ?");
      const deleteClient = db.prepare("DELETE FROM clients WHERE id = ?");

      const transaction = db.transaction(() => {
        deleteActionPlans.run(id);
        deleteAlignmentMessages.run(id);
        deletePriorityAnalyses.run(id);
        deleteAnalyses.run(id);
        deleteStatusUpdates.run(id);
        deleteSnapshots.run(id);
        deleteSyncLogs.run(id);
        deleteSyncErrors.run(id);
        deleteAiLogs.run(id);
        deleteClient.run(id);
      });

      transaction();
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting client:", error);
      res.status(500).json({ error: "Failed to delete client" });
    }
  });

  app.get("/api/clients/:id", (req, res) => {
    const client = db.prepare("SELECT * FROM clients WHERE id = ?").get(req.params.id);
    if (!client) return res.status(404).json({ error: "Client not found" });

    const snapshots = db.prepare(`
      SELECT s.*, 
        a.nivel_prioridade as priority, 
        a.score_prioridade as priority_score, 
        a.score_tecnico,
        a.criativo_saturado,
        a.oportunidade_escala,
        a.data_confidence,
        a.motivo_prioridade as priority_reason, 
        a.causa_provavel as probable_cause, 
        a.risco_conta as account_risk, 
        a.acao_recomendada as recommended_action, 
        a.responsavel_sugerido as suggested_responsible, 
        a.observacao_estrategica as strategic_obs, 
        a.categoria_problema,
        a.performance_trend,
        a.relevant_change,
        a.change_summary,
        COALESCE(ap.problema_principal, a.problema_principal) as problema_principal,
        COALESCE(ap.explicacao_diagnostico, a.explicacao_diagnostico) as explicacao_diagnostico,
        COALESCE(ap.ajuste_prioritario, a.ajuste_prioritario) as ajuste_prioritario,
        COALESCE(ap.lista_otimizacoes_imediatas, a.lista_otimizacoes_imediatas) as lista_otimizacoes_imediatas,
        COALESCE(ap.lista_testes_recomendados, a.lista_testes_recomendados) as lista_testes_recomendados,
        COALESCE(ap.acao_para_operador, a.acao_para_operador) as acao_para_operador,
        COALESCE(ap.acao_para_analista, a.acao_para_analista) as acao_para_analista,
        COALESCE(ap.acao_para_lider, a.acao_para_lider) as acao_para_lider,
        COALESCE(ap.alerta_estrategico, a.alerta_estrategico) as alerta_estrategico,
        COALESCE(ap.nivel_confianca_analise, a.nivel_confianca_analise) as nivel_confianca_analise,
        a.acao_imediata_hoje,
        a.acao_teste_3_dias,
        a.acao_estrategica_acompanhamento,
        a.contexto_do_dia,
        a.melhor_publico,
        a.pior_publico,
        a.observacao_publico,
        COALESCE(am.message_text, a.mensagem_alinhamento) as mensagem_alinhamento
      FROM meta_account_snapshots s
      LEFT JOIN ai_priority_analyses a ON s.id = a.snapshot_id
      LEFT JOIN action_plans ap ON a.id = ap.analysis_id
      LEFT JOIN alignment_messages am ON a.id = am.analysis_id
      WHERE s.client_id = ?
      ORDER BY s.created_at DESC
    `).all(req.params.id);

    res.json({ ...client, updates: snapshots });
  });

  app.post("/api/prepare-analysis-data", async (req, res) => {
    const { clientId, snapshotId } = req.body;
    
    try {
      const client = db.prepare("SELECT * FROM clients WHERE id = ?").get(clientId) as any;
      const snapshot = db.prepare("SELECT * FROM meta_account_snapshots WHERE id = ?").get(snapshotId) as any;
      
      if (!client || !snapshot) {
        return res.status(404).json({ error: "Client or Snapshot not found" });
      }

      // 1. Technical Calculations
      const previousSnapshot = db.prepare(`
        SELECT * FROM meta_account_snapshots 
        WHERE client_id = ? AND id < ? 
        ORDER BY id DESC LIMIT 1
      `).get(clientId, snapshotId) as any;

      let performanceTrend = 'stable';
      let relevantChange = false;
      let changeSummary = '';
      let probableCause = '';
      let contexto_do_dia = null;
      let contextData = null;

      if (snapshot.period_label === 'today') {
        try {
          const tokenRecord = db.prepare("SELECT access_token FROM meta_tokens WHERE ad_account_id = ?").get(client.meta_ad_account_id) as { access_token: string } | undefined;
          const accessToken = tokenRecord?.access_token || client.meta_access_token;

          const [yesterdayRes, last3dRes, last7dRes] = await Promise.all([
            fetchAccountInsights(client.meta_ad_account_id, 'yesterday', accessToken),
            fetchAccountInsights(client.meta_ad_account_id, 'last_3d', accessToken),
            fetchAccountInsights(client.meta_ad_account_id, 'last_7d', accessToken)
          ]);
          
          const yestData = extractMainResult(yesterdayRes, client.objective);
          const l3dData = extractMainResult(last3dRes, client.objective);
          const l7dData = extractMainResult(last7dRes, client.objective);
          
          const yestRaw = yesterdayRes.data && yesterdayRes.data.length > 0 ? yesterdayRes.data[0] : {} as any;
          const l3dRaw = last3dRes.data && last3dRes.data.length > 0 ? last3dRes.data[0] : {} as any;
          const l7dRaw = last7dRes.data && last7dRes.data.length > 0 ? last7dRes.data[0] : {} as any;
          
          contextData = {
            yesterday: {
              spend: parseFloat(yestRaw.spend || '0'),
              results_count: yestData.volume,
              cost_per_result: yestData.cost,
              ctr: parseFloat(yestRaw.ctr || '0'),
              frequency: parseFloat(yestRaw.frequency || '0')
            },
            last_3d_avg: {
              spend: parseFloat(l3dRaw.spend || '0') / 3,
              results_count: l3dData.volume / 3,
              cost_per_result: l3dData.cost,
              ctr: parseFloat(l3dRaw.ctr || '0'),
              frequency: parseFloat(l3dRaw.frequency || '0')
            },
            last_7d_avg: {
              spend: parseFloat(l7dRaw.spend || '0') / 7,
              results_count: l7dData.volume / 7,
              cost_per_result: l7dData.cost,
              ctr: parseFloat(l7dRaw.ctr || '0'),
              frequency: parseFloat(l7dRaw.frequency || '0')
            }
          };
        } catch (e) {
          console.error("Error fetching context data for today:", e);
        }
      }

      if (previousSnapshot) {
        const costDiff = previousSnapshot.cost_per_result > 0 
          ? ((snapshot.cost_per_result - previousSnapshot.cost_per_result) / previousSnapshot.cost_per_result) * 100 
          : 0;
        const volumeDiff = previousSnapshot.results_count > 0 
          ? ((snapshot.results_count - previousSnapshot.results_count) / previousSnapshot.results_count) * 100 
          : 0;
        const ctrDiff = previousSnapshot.ctr > 0 
          ? ((snapshot.ctr - previousSnapshot.ctr) / previousSnapshot.ctr) * 100 
          : 0;
        const freqDiff = previousSnapshot.frequency > 0 
          ? ((snapshot.frequency - previousSnapshot.frequency) / previousSnapshot.frequency) * 100 
          : 0;
        const cpmDiff = previousSnapshot.cpm > 0 
          ? ((snapshot.cpm - previousSnapshot.cpm) / previousSnapshot.cpm) * 100 
          : 0;

        const changes = [];
        if (Math.abs(costDiff) > 20) {
          relevantChange = true;
          changes.push(`${costDiff > 0 ? 'Aumento' : 'Queda'} de ${Math.abs(costDiff).toFixed(1)}% no custo por resultado`);
          if (costDiff > 20) performanceTrend = 'down';
          if (costDiff < -20) performanceTrend = 'up';
        }
        if (Math.abs(volumeDiff) > 20) {
          relevantChange = true;
          changes.push(`${volumeDiff > 0 ? 'Aumento' : 'Queda'} de ${Math.abs(volumeDiff).toFixed(1)}% no volume de resultados`);
          if (volumeDiff < -20) performanceTrend = 'down';
          if (volumeDiff > 20) performanceTrend = 'up';
        }
        if (Math.abs(ctrDiff) > 20) {
          relevantChange = true;
          changes.push(`${ctrDiff > 0 ? 'Melhora' : 'Queda'} de ${Math.abs(ctrDiff).toFixed(1)}% no CTR`);
        }
        if (Math.abs(freqDiff) > 20) {
          relevantChange = true;
          changes.push(`${freqDiff > 0 ? 'Aumento' : 'Queda'} de ${Math.abs(freqDiff).toFixed(1)}% na frequência`);
        }
        if (Math.abs(cpmDiff) > 20) {
          relevantChange = true;
          changes.push(`${cpmDiff > 0 ? 'Aumento' : 'Queda'} de ${Math.abs(cpmDiff).toFixed(1)}% no CPM`);
        }

        changeSummary = changes.join('. ');
        
        if (costDiff > 20 && ctrDiff < -20) {
          probableCause = "Aumento de custo por mensagem devido queda no CTR.";
        } else if (costDiff > 20 && freqDiff > 20) {
          probableCause = "Aumento de custo devido à alta frequência (saturação).";
        } else if (costDiff > 20 && cpmDiff > 20) {
          probableCause = "Aumento de custo devido ao aumento do leilão (CPM).";
        }
      }

      // 2. Technical Score Calculation
      // Weights: CTR 30%, Cost 30%, Freq 20%, Trend 20%
      
      const tipoPublico = client.tipo_publico || 'medio_popular';
      const params = AUDIENCE_PARAMS[tipoPublico] || AUDIENCE_PARAMS['medio_popular'];

      let ctrScore = Math.min((snapshot.ctr / params.ctrAcceptable) * 100, 100) * 0.3;
      
      // Cost score: lower is better. We use costAcceptable as the benchmark.
      let costScore = Math.max(0, (1 - (snapshot.cost_per_result / (params.costAcceptable * 1.5))) * 100) * 0.3; 
      
      let freqScore = Math.max(0, (1 - (snapshot.frequency / 4)) * 100) * 0.2; // 4.0 freq as bad limit
      
      let trendScore = 50; // Neutral
      if (performanceTrend === 'up') trendScore = 100;
      if (performanceTrend === 'down') trendScore = 0;
      trendScore = trendScore * 0.2;

      // 4. Data Confidence
      let dataConfidence = 'HIGH';
      if (snapshot.has_eligible_campaigns === 0) {
        dataConfidence = 'LOW';
      } else if (!previousSnapshot || snapshot.results_count < 5) {
        dataConfidence = 'MEDIUM';
      }

      // Apply context logic for "today"
      if (contextData) {
        const todayCost = snapshot.cost_per_result;
        const avg7dCost = contextData.last_7d_avg.cost_per_result;
        const avg3dCost = contextData.last_3d_avg.cost_per_result;
        const yesterdayCost = contextData.yesterday.cost_per_result;
        
        if (todayCost > 0 && avg7dCost > 0) {
          if (todayCost < avg7dCost * 0.9) {
            contexto_do_dia = 'melhor_que_media';
          } else if (todayCost > avg7dCost * 1.15) {
            contexto_do_dia = 'abaixo_da_media';
          } else {
            contexto_do_dia = 'dentro_da_media';
          }
        } else {
          contexto_do_dia = 'dentro_da_media';
        }

        if (contexto_do_dia === 'melhor_que_media') {
          costScore = Math.max(costScore, 20); // Boost score
          performanceTrend = 'up';
          relevantChange = false; // It's good, don't alert as bad
        } else if (contexto_do_dia === 'abaixo_da_media') {
          if (todayCost > yesterdayCost && todayCost > avg3dCost) {
             // Really bad
             costScore = Math.min(costScore, 5); 
             performanceTrend = 'down';
             relevantChange = true;
          } else if (todayCost > yesterdayCost && todayCost <= avg7dCost) {
             // Rule 1: Se hoje estiver com custo por mensagem acima de ontem, mas ainda melhor que a média dos últimos 7 dias, não gerar score alto automaticamente.
             contexto_do_dia = 'dentro_da_media';
             relevantChange = false;
             performanceTrend = 'stable';
          }
        }
        
        // Rule 4: Se o dia ainda estiver em andamento e houver pouco volume de dados, considerar baixa confiança parcial e evitar decisões agressivas.
        if (snapshot.spend < contextData.last_7d_avg.spend * 0.3) {
          dataConfidence = 'LOW';
          relevantChange = false;
          performanceTrend = 'stable';
          contexto_do_dia = 'dentro_da_media';
        }
      }

      let scoreTecnico = Math.round(ctrScore + costScore + freqScore + trendScore);
      
      // Ensure score is within 0-100
      scoreTecnico = Math.max(0, Math.min(100, scoreTecnico));

      // 3. Detect Saturation and Scale
      const criativoSaturado = snapshot.frequency > 3 && (previousSnapshot ? ((snapshot.ctr - previousSnapshot.ctr) / previousSnapshot.ctr) * 100 < -20 : false);
      
      // Scale Opportunity: cost < benchmark (10), CTR > 1%, freq < 2, trend up or stable
      const oportunidadeEscala = snapshot.cost_per_result < 10 && snapshot.ctr > 1 && snapshot.frequency < 2 && performanceTrend !== 'down';

      res.json({
        client,
        snapshot,
        previousSnapshot,
        scoreTecnico,
        performanceTrend,
        relevantChange,
        changeSummary,
        probableCause,
        criativoSaturado,
        oportunidadeEscala,
        dataConfidence,
        contexto_do_dia,
        contextData
      });
    } catch (error: any) {
      console.error("Error preparing analysis data:", error);
      res.status(500).json({ error: "Internal server error", details: error.message });
    }
  });

  app.post("/api/save-analysis", async (req, res) => {
    const { clientId, snapshotId, aiResponse, technicalData, promptUsado, tokensUtilizados } = req.body;
    
    try {
      const { scoreTecnico, performanceTrend, relevantChange, changeSummary, probableCause, criativoSaturado, oportunidadeEscala, dataConfidence, contexto_do_dia } = technicalData;

      const analysisId = db.prepare(`
        INSERT INTO ai_priority_analyses (
          client_id, snapshot_id, score_prioridade, nivel_prioridade, motivo_prioridade, causa_provavel, 
          risco_conta, acao_recomendada, responsavel_sugerido, observacao_estrategica, categoria_problema,
          performance_trend, relevant_change, change_summary, problema_principal, explicacao_diagnostico,
          ajuste_prioritario, lista_otimizacoes_imediatas, lista_testes_recomendados, acao_para_operador,
          acao_para_analista, acao_para_lider, alerta_estrategico, nivel_confianca_analise, 
          acao_imediata_hoje, acao_teste_3_dias, acao_estrategica_acompanhamento, mensagem_alinhamento,
          score_tecnico, criativo_saturado, oportunidade_escala, data_confidence, contexto_do_dia,
          melhor_publico, pior_publico, observacao_publico
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        clientId, snapshotId, scoreTecnico, aiResponse.nivel_prioridade, aiResponse.motivo_prioridade, aiResponse.causa_provavel || probableCause,
        aiResponse.risco_conta, aiResponse.acao_recomendada, aiResponse.responsavel_sugerido, aiResponse.observacao_estrategica, aiResponse.categoria_problema,
        performanceTrend, relevantChange ? 1 : 0, changeSummary, aiResponse.problema_principal, aiResponse.explicacao_diagnostico,
        aiResponse.ajuste_prioritario, JSON.stringify(aiResponse.lista_otimizacoes_imediatas), JSON.stringify(aiResponse.lista_testes_recomendados),
        aiResponse.acao_para_operador, aiResponse.acao_para_analista, aiResponse.acao_para_lider, aiResponse.alerta_estrategico, aiResponse.nivel_confianca_analise || dataConfidence,
        aiResponse.acao_imediata_hoje, aiResponse.acao_teste_3_dias, aiResponse.acao_estrategica_acompanhamento, aiResponse.mensagem_alinhamento,
        scoreTecnico, criativoSaturado ? 1 : 0, oportunidadeEscala ? 1 : 0, dataConfidence, contexto_do_dia,
        aiResponse.melhor_publico, aiResponse.pior_publico, aiResponse.observacao_publico
      ).lastInsertRowid;

      if (promptUsado) {
        db.prepare(`
          INSERT INTO ai_logs (client_id, prompt_usado, resposta_ia, tokens_utilizados)
          VALUES (?, ?, ?, ?)
        `).run(clientId, promptUsado, JSON.stringify(aiResponse), tokensUtilizados || 0);
      }

      res.json({ success: true, analysisId });
    } catch (error) {
      console.error("Error saving analysis:", error);
      res.status(500).json({ error: "Internal server error" });
    }
  });

  app.post("/api/clients/:id/sync", async (req, res) => {
    try {
      const { id } = req.params;
      const { datePreset = 'last_7d' } = req.body;
      
      const client: any = db.prepare("SELECT * FROM clients WHERE id = ?").get(id);
      if (!client) return res.status(404).json({ error: "Client not found" });
      if (!client.meta_ad_account_id) return res.status(400).json({ error: "Client has no Meta Ad Account ID" });

      console.log(`[SYNC] Starting sync for client ${id} (${client.meta_ad_account_id}) with preset ${datePreset}`);
      const logInsert = db.prepare("INSERT INTO sync_logs (client_id, meta_ad_account_id, status, mensagem) VALUES (?, ?, ?, ?)");
      const logUpdate = db.prepare("UPDATE sync_logs SET status = ?, mensagem = ?, completed_at = CURRENT_TIMESTAMP WHERE id = ?");
      
      const logInfo = logInsert.run(client.id, client.meta_ad_account_id, 'PENDING', 'Sync started');
      const logId = logInfo.lastInsertRowid;

      try {
        const tokenRecord = db.prepare("SELECT access_token FROM meta_tokens WHERE ad_account_id = ?").get(client.meta_ad_account_id) as { access_token: string } | undefined;
        const accessToken = tokenRecord?.access_token || client.meta_access_token;

        const insightsResponse = await fetchAccountInsights(client.meta_ad_account_id, datePreset, accessToken);
        const { volume, cost, main_result_label, hasEligibleCampaigns, eligibleCampaignsCount, eligibleCampaignIds } = extractMainResult(insightsResponse, client.objective);

        let adsetsResponse = [];
        try {
          const allAdsets = await fetchAdSetsTargeting(client.meta_ad_account_id, accessToken);
          adsetsResponse = allAdsets.filter((adset: any) => eligibleCampaignIds.includes(adset.campaign_id));
        } catch (adsetError: any) {
          console.error(`[SYNC] Failed to fetch adsets for client ${id}:`, adsetError);
        }
        
        const data: any = insightsResponse.data && insightsResponse.data.length > 0 ? insightsResponse.data[0] : {};
        
        const snapshotData = {
          spend: parseFloat(data.spend || '0'),
          impressions: parseInt(data.impressions || '0'),
          reach: parseInt(data.reach || '0'),
          clicks: parseInt(data.clicks || '0'),
          ctr: parseFloat(data.ctr || '0'),
          cpm: parseFloat(data.cpm || '0'),
          frequency: parseFloat(data.frequency || '0'),
          results_count: volume,
          cost_per_result: cost,
          result_label: main_result_label,
          period_label: datePreset,
          has_eligible_campaigns: hasEligibleCampaigns,
          eligible_campaigns_count: eligibleCampaignsCount
        };

        const snapshotInsert = db.prepare(`
          INSERT INTO meta_account_snapshots (
            client_id, meta_ad_account_id, period_label, result_label, spend, impressions, reach, clicks, ctr, cpc, cpm, frequency, results_count, cost_per_result, has_eligible_campaigns, eligible_campaigns_count, raw_response_json, adset_level_data_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          client.id, client.meta_ad_account_id, datePreset, main_result_label, snapshotData.spend, snapshotData.impressions, snapshotData.reach, snapshotData.clicks, snapshotData.ctr, snapshotData.cpm, snapshotData.frequency, snapshotData.results_count, snapshotData.cost_per_result, hasEligibleCampaigns ? 1 : 0, eligibleCampaignsCount, JSON.stringify(insightsResponse), JSON.stringify(adsetsResponse)
        );

        const snapshotId = snapshotInsert.lastInsertRowid;

        db.prepare("UPDATE clients SET updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(client.id);
        
        logUpdate.run('SUCCESS', 'Sync completed successfully', logId);
        console.log(`[SYNC] Sync completed successfully for client ${id}`);

        res.json({ success: true, snapshotId, snapshotData, clientData: client });
      } catch (error: any) {
        console.error(`[SYNC] Error syncing client ${id}:`, error);
        
        // Log Sync Error
        try {
          db.prepare(`
            INSERT INTO sync_errors (client_id, erro, mensagem, contexto)
            VALUES (?, ?, ?, ?)
          `).run(id, "SYNC_ERROR", error?.message || 'Unknown error', `Ad Account: ${client?.meta_ad_account_id || 'Unknown'}`);

          logUpdate.run('ERROR', error?.message || 'Unknown error', logId);
        } catch (logErr) {
          console.error("Failed to log sync error:", logErr);
        }
        res.status(500).json({ error: error?.message || "Failed to sync Meta data" });
      }
    } catch (outerError: any) {
      console.error(`[SYNC] Outer error syncing client ${req.params.id}:`, outerError);
      res.status(500).json({ error: "Internal server error during sync" });
    }
  });

  app.post("/api/clients/:id/save-analysis", async (req, res) => {
    const { id } = req.params;
    const { snapshotId, aiAnalysis } = req.body;
    
    try {
      const snapshot = db.prepare("SELECT * FROM meta_account_snapshots WHERE id = ?").get(snapshotId) as any;
      const client = db.prepare("SELECT * FROM clients WHERE id = ?").get(id) as any;

      db.prepare(`
        INSERT INTO ai_priority_analyses (
          client_id, snapshot_id, score_prioridade, nivel_prioridade, motivo_prioridade, causa_provavel, 
          risco_conta, acao_recomendada, responsavel_sugerido, observacao_estrategica, categoria_problema, 
          performance_trend, relevant_change, change_summary
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id, snapshotId, aiAnalysis.score_prioridade, aiAnalysis.nivel_prioridade, aiAnalysis.motivo_prioridade,
        aiAnalysis.causa_provavel, aiAnalysis.risco_conta, aiAnalysis.acao_recomendada, aiAnalysis.responsavel_sugerido,
        aiAnalysis.observacao_estrategica, aiAnalysis.categoria_problema, aiAnalysis.performance_trend || 'stable', 
        aiAnalysis.relevant_change ? 1 : 0, aiAnalysis.change_summary || ""
      );
      res.json({ success: true });
    } catch (error: any) {
      console.error(`[AI] Error saving analysis for client ${id}:`, error);
      res.status(500).json({ error: error.message || "Failed to save analysis" });
    }
  });

  app.get("/api/clients/:id/latest-snapshot", (req, res) => {
    const { id } = req.params;
    try {
      const client: any = db.prepare("SELECT * FROM clients WHERE id = ?").get(id);
      if (!client) return res.status(404).json({ error: "Client not found" });

      const latestSnapshot: any = db.prepare(`
        SELECT * FROM meta_account_snapshots
        WHERE client_id = ?
        ORDER BY created_at DESC LIMIT 1
      `).get(id);

      if (!latestSnapshot) return res.status(400).json({ error: "Este cliente ainda não possui snapshot sincronizado." });

      const latestAnalysis: any = db.prepare(`
        SELECT * FROM ai_priority_analyses
        WHERE client_id = ? AND snapshot_id = ?
        ORDER BY created_at DESC LIMIT 1
      `).get(id, latestSnapshot.id);

      if (!latestAnalysis) return res.status(400).json({ error: "A análise ainda não foi gerada." });

      res.json({ success: true, client, latestSnapshot, latestAnalysis });
    } catch (error: any) {
      console.error(`[AI] Error fetching latest snapshot for client ${id}:`, error);
      res.status(500).json({ error: error.message || "Failed to fetch latest snapshot" });
    }
  });

  app.post("/api/clients/:id/save-plan", (req, res) => {
    const { id } = req.params;
    const { analysisId, actionPlan } = req.body;
    
    try {
      const analysis = db.prepare("SELECT * FROM ai_priority_analyses WHERE id = ?").get(analysisId) as any;
      if (!analysis) return res.status(404).json({ error: "Analysis not found" });

      db.prepare(`
        INSERT INTO action_plans (
          client_id, snapshot_id, analysis_id, problema_principal, explicacao_diagnostico, ajuste_prioritario, 
          lista_otimizacoes_imediatas, lista_testes_recomendados, acao_para_operador, acao_para_analista, 
          acao_para_lider, alerta_estrategico, nivel_confianca_analise, source
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual')
      `).run(
        id, analysis.snapshot_id, analysisId, actionPlan.problema_principal, actionPlan.explicacao_diagnostico,
        actionPlan.ajuste_prioritario, JSON.stringify(actionPlan.lista_otimizacoes_imediatas || []),
        JSON.stringify(actionPlan.lista_testes_recomendados || []), actionPlan.acao_para_operador,
        actionPlan.acao_para_analista, actionPlan.acao_para_lider, actionPlan.alerta_estrategico,
        actionPlan.nivel_confianca_analise
      );

      res.json({ success: true });
    } catch (error: any) {
      console.error(`[AI] Error saving action plan for client ${id}:`, error);
      res.status(500).json({ error: error.message || "Failed to save action plan" });
    }
  });

  app.get("/api/clients/:id/latest-analysis", (req, res) => {
    const { id } = req.params;
    try {
      const client: any = db.prepare("SELECT * FROM clients WHERE id = ?").get(id);
      if (!client) return res.status(404).json({ error: "Client not found" });

      const latestAnalysis: any = db.prepare(`
        SELECT a.*, s.spend, s.results_count, s.cost_per_result, s.period_label, s.impressions, s.reach, s.clicks, s.ctr
        FROM ai_priority_analyses a
        JOIN meta_account_snapshots s ON a.snapshot_id = s.id
        WHERE a.client_id = ?
        ORDER BY a.created_at DESC LIMIT 1
      `).get(id);

      if (!latestAnalysis) {
        return res.status(400).json({ error: "Nenhuma análise encontrada para este cliente. Sincronize primeiro." });
      }

      res.json({ success: true, client, latestAnalysis });
    } catch (error: any) {
      console.error(`[AI] Error fetching latest analysis for client ${id}:`, error);
      res.status(500).json({ error: error.message || "Failed to fetch latest analysis" });
    }
  });

  app.post("/api/clients/:id/save-alignment", (req, res) => {
    const { id } = req.params;
    const { analysisId, message } = req.body;
    
    try {
      const analysis = db.prepare("SELECT * FROM ai_priority_analyses WHERE id = ?").get(analysisId) as any;
      if (!analysis) return res.status(404).json({ error: "Analysis not found" });

      db.prepare(`
        INSERT INTO alignment_messages (
          client_id, snapshot_id, analysis_id, message_text, source
        ) VALUES (?, ?, ?, ?, 'manual')
      `).run(id, analysis.snapshot_id, analysisId, message);

      res.json({ success: true });
    } catch (error: any) {
      console.error(`[AI] Error saving alignment message for client ${id}:`, error);
      res.status(500).json({ error: error.message || "Failed to save alignment message" });
    }
  });

  app.post("/api/meta/test", async (req, res) => {
    const { adAccountId, meta_access_token } = req.body;
    try {
      let tokenToUse = meta_access_token;
      if (!tokenToUse) {
        const tokenRecord = db.prepare("SELECT access_token FROM meta_tokens WHERE ad_account_id = ?").get(adAccountId) as { access_token: string } | undefined;
        tokenToUse = tokenRecord?.access_token;
      }
      
      const data = await fetchAccountInsights(adAccountId, 'today', tokenToUse);
      res.json({ success: true, data });
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Failed to connect to Meta API" });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
