const Database = require('better-sqlite3');
const db = new Database('radar.db');
const row = db.prepare('SELECT adset_level_data_json FROM meta_account_snapshots ORDER BY id DESC LIMIT 1').get();

function parseAudienceData(adsetsJson) {
  if (!adsetsJson) return null;
  
  try {
    const adsets = JSON.parse(adsetsJson);
    if (!Array.isArray(adsets) || adsets.length === 0) return null;

    const audiences = adsets.map((adset) => {
      const t = adset.targeting || {};
      
      let type = 'indefinido';
      
      const hasCustom = t.custom_audiences && t.custom_audiences.length > 0;
      const hasLookalike = hasCustom && t.custom_audiences.some((c) => c.name && c.name.toLowerCase().includes('lookalike') || c.name && c.name.toLowerCase().includes('lal'));
      const hasRemarketing = hasCustom && t.custom_audiences.some((c) => c.name && (c.name.toLowerCase().includes('envolvimento') || c.name.toLowerCase().includes('visitou') || c.name.toLowerCase().includes('videoview') || c.name.toLowerCase().includes('remarketing')));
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

      return {
        name: adset.name,
        type,
        age: `${t.age_min || 18}-${t.age_max || 65}+`,
        genders: t.genders ? (t.genders.includes(1) && t.genders.includes(2) ? 'Todos' : t.genders.includes(1) ? 'Homens' : 'Mulheres') : 'Todos',
        isLocal: !!isLocal
      };
    });

    const typesCount = audiences.reduce((acc, curr) => {
      acc[curr.type] = (acc[curr.type] || 0) + 1;
      return acc;
    }, {});

    const predominantType = Object.entries(typesCount).sort((a, b) => b[1] - a[1])[0]?.[0] || 'indefinido';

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

console.log(JSON.stringify(parseAudienceData(row.adset_level_data_json), null, 2));
