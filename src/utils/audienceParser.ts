export function parseAudienceData(adsetsJson: string | null, objective: string = '') {
  if (!adsetsJson) return null;
  
  try {
    const adsets = JSON.parse(adsetsJson);
    if (!Array.isArray(adsets) || adsets.length === 0) return null;

    const audiences = adsets.map((adset: any) => {
      const t = adset.targeting || {};
      
      let type = 'indefinido';
      
      // Meta API targeting structure is complex, we do our best to infer
      const hasCustom = t.custom_audiences && t.custom_audiences.length > 0;
      const hasLookalike = hasCustom && t.custom_audiences.some((c: any) => c.name && c.name.toLowerCase().includes('lookalike') || c.name && c.name.toLowerCase().includes('lal'));
      const hasRemarketing = hasCustom && t.custom_audiences.some((c: any) => c.name && (c.name.toLowerCase().includes('envolvimento') || c.name.toLowerCase().includes('visitou') || c.name.toLowerCase().includes('videoview') || c.name.toLowerCase().includes('remarketing')));
      const hasInterests = t.flexible_spec && t.flexible_spec.length > 0;
      
      const geo = t.geo_locations;
      const isLocal = geo && (geo.cities || geo.regions || geo.custom_locations || geo.zips);

      let typesCount = 0;
      if (hasLookalike) typesCount++;
      if (hasCustom && !hasLookalike && !hasRemarketing) typesCount++;
      if (hasRemarketing) typesCount++;
      if (hasInterests) typesCount++;

      if (typesCount > 1) {
        type = 'misto';
      } else if (hasLookalike) {
        type = 'lookalike';
      } else if (hasRemarketing) {
        type = 'remarketing';
      } else if (hasCustom) {
        type = 'personalizado';
      } else if (hasInterests) {
        type = 'interesse';
      } else if (isLocal) {
        type = 'regional';
      } else {
        type = 'aberto';
      }

      let performance = null;
      if (adset.insights && adset.insights.data && adset.insights.data.length > 0) {
        const data = adset.insights.data[0];
        const spend = parseFloat(data.spend || '0');
        const ctr = parseFloat(data.ctr || '0');
        const cpm = parseFloat(data.cpm || '0');
        
        const actions = data.actions || [];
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

        let messagesVolume = getExactActionValue([
          'onsite_conversion.messaging_conversation_started_7d',
          'onsite_conversion.messaging_first_reply',
          'onsite_conversion.messaging_conversation_started_28d'
        ]);
        if (messagesVolume === 0) messagesVolume = getActionValue('message');
        
        const leadsVolume = getActionValue('lead');
        const purchasesVolume = getActionValue('purchase');
        const linkClicks = Math.max(parseInt(data.inline_link_clicks || '0'), getActionValue('link_click'));

        let results = 0;
        let resultLabel = 'Desconhecido';

        if (objective.toLowerCase().includes('mensagem') || objective.toLowerCase().includes('whatsapp')) {
          results = messagesVolume;
          resultLabel = 'Conversas';
        } else if (objective.toLowerCase().includes('lead')) {
          results = leadsVolume;
          resultLabel = 'Leads';
        } else if (objective.toLowerCase().includes('venda') || objective.toLowerCase().includes('compra')) {
          results = purchasesVolume;
          resultLabel = 'Compras';
        } else if (objective.toLowerCase().includes('tráfego') || objective.toLowerCase().includes('clique')) {
          results = linkClicks;
          resultLabel = 'Cliques';
        } else {
          results = linkClicks;
          resultLabel = 'Cliques';
        }

        const costPerResult = results > 0 ? spend / results : 0;

        performance = {
          spend,
          results,
          costPerResult,
          resultLabel,
          ctr,
          cpm
        };
      }

      return {
        name: adset.name,
        type,
        age: `${t.age_min || 18}-${t.age_max || 65}+`,
        genders: t.genders ? (t.genders.includes(1) && t.genders.includes(2) ? 'Todos' : t.genders.includes(1) ? 'Homens' : 'Mulheres') : 'Todos',
        isLocal: !!isLocal,
        performance
      };
    });

    const typesCount = audiences.reduce((acc: any, curr: any) => {
      acc[curr.type] = (acc[curr.type] || 0) + 1;
      return acc;
    }, {});

    const predominantType = Object.entries(typesCount).sort((a: any, b: any) => b[1] - a[1])[0]?.[0] || 'indefinido';

    return {
      total_active: audiences.length,
      types_count: typesCount,
      predominant_type: predominantType,
      details: audiences
    };
  } catch (e) {
    console.error("Error parsing audience data:", e);
    return null;
  }
}
