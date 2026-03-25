import axios from 'axios';

const META_API_VERSION = process.env.META_API_VERSION || 'v19.0';

export async function fetchAccountInsights(adAccountId: string, datePreset: string = 'last_7d', clientToken?: string) {
  const META_ACCESS_TOKEN = clientToken || process.env.META_ACCESS_TOKEN;
  if (!META_ACCESS_TOKEN) {
    throw new Error("META_ACCESS_TOKEN is not configured in the environment variables or client.");
  }

  const url = `https://graph.facebook.com/${META_API_VERSION}/${adAccountId}/insights`;
  const params = {
    access_token: META_ACCESS_TOKEN,
    date_preset: datePreset,
    fields: 'campaign_id,campaign_name,objective,spend,impressions,reach,clicks,inline_link_clicks,actions',
    level: 'campaign',
    filtering: JSON.stringify([
      { field: 'campaign.effective_status', operator: 'IN', value: ['ACTIVE'] }
    ]),
    limit: 1000
  };

  try {
    const response = await axios.get(url, { params });
    const allCampaigns = response.data.data || [];

    // Filter campaigns: contains [MENSAGEM] (Active is already filtered by API)
    const eligibleCampaigns = allCampaigns.filter((camp: any) => 
      camp.campaign_name && 
      camp.campaign_name.toUpperCase().includes('[MENSAGEM]')
    );

    const eligibleCampaignsCount = eligibleCampaigns.length;
    const hasEligibleCampaigns = eligibleCampaignsCount > 0;
    
    // We only use eligible campaigns for calculations as per business rule
    const targetCampaigns = eligibleCampaigns;

    let totalSpend = 0;
    let totalImpressions = 0;
    let totalReach = 0;
    let totalClicks = 0;
    let totalInlineLinkClicks = 0;
    
    // For messages
    let messagesVolume = 0;
    let messagesSpend = 0;
    
    // For leads
    let leadsVolume = 0;
    let leadsSpend = 0;
    
    // For purchases
    let purchasesVolume = 0;
    let purchasesSpend = 0;

    for (const camp of targetCampaigns) {
      const spend = parseFloat(camp.spend || '0');
      const impressions = parseInt(camp.impressions || '0');
      const reach = parseInt(camp.reach || '0');
      const clicks = parseInt(camp.clicks || '0');
      
      const actions = camp.actions || [];
      const getActionValue = (keyword: string) => {
        if (!actions || !Array.isArray(actions)) return 0;
        const action = actions.find((a: any) => a.action_type === keyword || (a.action_type && a.action_type.includes(keyword)));
        if (action && action.value) {
          const val = parseFloat(action.value);
          return isNaN(val) ? 0 : val;
        }
        return 0;
      };

      const getExactActionValue = (actionTypes: string[]) => {
        if (!actions || !Array.isArray(actions)) return 0;
        for (const type of actionTypes) {
          const action = actions.find((a: any) => a.action_type === type);
          if (action && action.value) {
            const val = parseFloat(action.value);
            if (!isNaN(val)) return val;
          }
        }
        return 0;
      };

      // Improved link clicks detection: use the maximum of inline_link_clicks and link_click action
      // This is more robust for different campaign types and matches Ads Manager "Link Clicks" more closely
      const inlineLinkClicks = parseInt(camp.inline_link_clicks || '0');
      const actionLinkClicks = getActionValue('link_click');
      const effectiveLinkClicks = Math.max(inlineLinkClicks, actionLinkClicks);
      
      totalSpend += spend;
      totalImpressions += impressions;
      totalReach += reach;
      totalClicks += clicks;
      totalInlineLinkClicks += effectiveLinkClicks;

      // To avoid double counting, we check for specific message action types first.
      // If none found, we fallback to a generic search.
      let campMessages = getExactActionValue([
        'onsite_conversion.messaging_conversation_started_7d',
        'onsite_conversion.messaging_first_reply',
        'onsite_conversion.messaging_conversation_started_28d'
      ]);
      
      if (campMessages === 0) {
        campMessages = getActionValue('message');
      }

      const campLeads = getActionValue('lead');
      const campPurchases = getActionValue('purchase');

      const objective = (camp.objective || '').toUpperCase();
      
      // For messages
      messagesVolume += campMessages;
      messagesSpend += spend;

      // For leads
      if (objective === 'LEAD_GENERATION' || objective === 'OUTCOME_LEADS') {
        leadsVolume += campLeads;
        leadsSpend += spend;
      }

      // For purchases
      if (objective === 'CONVERSIONS' || objective === 'OUTCOME_SALES') {
        purchasesVolume += campPurchases;
        purchasesSpend += spend;
      }
    }

    const ctr = totalImpressions > 0 ? (totalInlineLinkClicks / totalImpressions) * 100 : 0;
    const cpm = totalImpressions > 0 ? (totalSpend / totalImpressions) * 1000 : 0;
    const frequency = totalReach > 0 ? totalImpressions / totalReach : 0;

    // We return a single object in the data array to mimic the account level response
    return {
      data: [{
        spend: totalSpend.toString(),
        impressions: totalImpressions.toString(),
        reach: totalReach.toString(),
        clicks: totalInlineLinkClicks.toString(), 
        ctr: ctr.toString(), 
        cpm: cpm.toString(),
        frequency: frequency.toString(),
        
        // Custom aggregated fields for extractMainResult
        _messagesVolume: messagesVolume,
        _messagesSpend: messagesSpend,
        _leadsVolume: leadsVolume,
        _leadsSpend: leadsSpend,
        _purchasesVolume: purchasesVolume,
        _purchasesSpend: purchasesSpend,
        _inlineLinkClicks: totalInlineLinkClicks,
        _totalSpend: totalSpend,
        _hasEligibleCampaigns: hasEligibleCampaigns,
        _eligibleCampaignsCount: eligibleCampaignsCount,
        _eligibleCampaignIds: eligibleCampaigns.map((c: any) => c.campaign_id)
      }]
    };
  } catch (error: any) {
    const metaError = error.response?.data?.error;
    if (metaError) {
      console.error("Meta API Error:", JSON.stringify(metaError, null, 2));
      throw new Error(`Meta API Error: ${metaError.message} (Type: ${metaError.type}, Code: ${metaError.code})`);
    }
    console.error("Error fetching Meta insights:", error.message);
    throw new Error("Failed to fetch Meta insights");
  }
}

export async function fetchAdSetsTargeting(adAccountId: string, clientToken?: string) {
  const META_ACCESS_TOKEN = clientToken || process.env.META_ACCESS_TOKEN;
  if (!META_ACCESS_TOKEN) {
    throw new Error("META_ACCESS_TOKEN is not configured in the environment variables or client.");
  }

  const url = `https://graph.facebook.com/${META_API_VERSION}/${adAccountId}/adsets`;
  const params = {
    access_token: META_ACCESS_TOKEN,
    fields: 'id,name,campaign_id,targeting,status,insights.date_preset(last_7d){spend,impressions,reach,clicks,inline_link_clicks,ctr,cpm,frequency,actions}',
    filtering: JSON.stringify([
      { field: 'effective_status', operator: 'IN', value: ['ACTIVE'] },
      { field: 'campaign.effective_status', operator: 'IN', value: ['ACTIVE'] }
    ]),
    limit: 1000
  };

  try {
    const response = await axios.get(url, { params });
    return response.data.data || [];
  } catch (error: any) {
    const metaError = error.response?.data?.error;
    if (metaError) {
      console.error("Meta API Error fetching adsets:", JSON.stringify(metaError, null, 2));
      throw new Error(`Meta API Error: ${metaError.message} (Type: ${metaError.type}, Code: ${metaError.code})`);
    }
    console.error("Error fetching Meta adsets:", error.message);
    throw new Error("Failed to fetch Meta adsets");
  }
}

export async function exchangeCodeForToken(code: string, redirectUri: string) {
  const url = `https://graph.facebook.com/${META_API_VERSION}/oauth/access_token`;
  const params = {
    client_id: process.env.META_APP_ID,
    redirect_uri: redirectUri,
    client_secret: process.env.META_APP_SECRET,
    code: code
  };

  try {
    const response = await axios.get(url, { params });
    return response.data;
  } catch (error: any) {
    console.error("Error exchanging code for token:", error.response?.data || error.message);
    throw new Error("Failed to exchange code for token");
  }
}

export async function fetchUserAdAccounts(accessToken: string) {
  const url = `https://graph.facebook.com/${META_API_VERSION}/me/adaccounts`;
  const params = {
    access_token: accessToken,
    fields: 'id,name,account_id,account_status,currency,timezone_name',
    limit: 100
  };

  try {
    const response = await axios.get(url, { params });
    return response.data.data || [];
  } catch (error: any) {
    console.error("Error fetching user ad accounts:", error.response?.data || error.message);
    throw new Error("Failed to fetch user ad accounts");
  }
}

export function extractMainResult(insights: any, objective: string) {
  if (!insights || !insights.data || insights.data.length === 0) {
    return { volume: 0, cost: 0, main_result_label: "Sem dados", hasEligibleCampaigns: false, eligibleCampaignsCount: 0, eligibleCampaignIds: [] };
  }

  const data = insights.data[0];
  const hasEligibleCampaigns = data._hasEligibleCampaigns || false;
  const eligibleCampaignsCount = data._eligibleCampaignsCount || 0;
  const eligibleCampaignIds = data._eligibleCampaignIds || [];

  let volume = 0;
  let cost = 0;
  let main_result_label = "Desconhecido";

  // Prioritize message results if eligible campaigns are found
  if (hasEligibleCampaigns) {
    volume = data._messagesVolume || 0;
    cost = volume > 0 ? data._messagesSpend / volume : 0;
    main_result_label = "Conversas Iniciadas";
  } else if (objective.toLowerCase().includes('mensagem') || objective.toLowerCase().includes('whatsapp')) {
    volume = data._messagesVolume || 0;
    cost = volume > 0 ? data._messagesSpend / volume : 0;
    main_result_label = "Conversas Iniciadas";
  } else if (objective.toLowerCase().includes('lead')) {
    volume = data._leadsVolume || 0;
    cost = volume > 0 ? data._leadsSpend / volume : 0;
    main_result_label = "Leads";
  } else if (objective.toLowerCase().includes('venda') || objective.toLowerCase().includes('compra')) {
    volume = data._purchasesVolume || 0;
    cost = volume > 0 ? data._purchasesSpend / volume : 0;
    main_result_label = "Compras";
  } else if (objective.toLowerCase().includes('tráfego') || objective.toLowerCase().includes('clique')) {
    volume = data._inlineLinkClicks || 0;
    cost = volume > 0 ? data._totalSpend / volume : 0;
    main_result_label = "Cliques no Link";
  } else {
    volume = data._inlineLinkClicks || 0;
    cost = volume > 0 ? data._totalSpend / volume : 0;
    main_result_label = "Desconhecido";
  }

  if (volume === 0 && cost === 0 && !hasEligibleCampaigns) {
    main_result_label = "Desconhecido";
  }

  return { volume, cost, main_result_label, hasEligibleCampaigns, eligibleCampaignsCount, eligibleCampaignIds };
}


