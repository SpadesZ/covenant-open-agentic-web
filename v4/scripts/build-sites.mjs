// Build both data sites with tessera-pack: rows + terms + the steward evaluator in one coded-tool bundle,
// pinned in the manifest with an SRI digest. Output: v4/public/<site>/.
// Air: real MOENV 2025 data. Clinic: synthetic and deterministic.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { packSite } from '../tessera-pack/pack.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const districts = ['Beitou', 'Datong', 'Shilin', 'Songshan', 'Wanhua', 'Zhongshan', 'Zhongzheng'];

function rng(seed) {
  return () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296;
}

// Real data: daily PM2.5 means for Taipei's seven MOENV stations in 2025 (see scripts/prepare_air.py).
function airRows() {
  return JSON.parse(fs.readFileSync(path.join(root, 'data/taipei-pm25-2025.json'), 'utf8')).rows;
}

// Synthetic clinic visits. Generated independently of air quality on purpose, so the demo cannot show a built-in correlation.
function clinicRows() {
  const random = rng(29);
  const rows = [];
  const bands = ['0-17', '18-39', '40-64', '65+'];
  for (const district of districts) for (let week = 1; week <= 52; week++) {
    const visits = 25 + Math.floor(random() * 30);
    for (let i = 0; i < visits; i++) {
      rows.push({ visit_id: rows.length + 1, patient_id: Math.floor(random() * 40000), district, week, age_band: bands[Math.floor(random() * bands.length)], sex: random() < 0.5 ? 'F' : 'M', respiratory: random() < 0.22 ? 1 : 0 });
    }
  }
  return rows;
}


const sites = {
  air: {
    terms: {
      publisher: 'Taipei air stations (demo republication)', dataset: 'daily-pm25-2025', version: 'moenv-2025', rowId: 'reading_id', rowNoun: 'daily readings',
      licence: 'Source: Ministry of Environment, Taiwan, air-quality monitoring data 2025, Open Government Data License v1. Daily means computed by this demo; not an official service.',
      columns: { reading_id: { role: 'identifier' }, date: { role: 'dimension' }, district: { role: 'dimension' }, week: { role: 'dimension' }, station: { role: 'dimension' }, pm25: { role: 'measure', unit: 'µg/m³' }, valid_hours: { role: 'measure', unit: 'hours' } },
      rules: { aggregateOnly: true, minGroupSize: 5, maxGroupColumns: 3, groupable: ['district', 'week', 'station'], measurable: ['pm25', 'valid_hours'] },
      // The Open Government Data License v1 requires naming the source. The caller's code attaches this; no model is asked to.
      obligations: { attribution: 'Air-quality data: Ministry of Environment, Taiwan, 2025 monitoring data, Open Government Data License v1. Daily means computed by Covenant.' }
    },
  },
  clinic: {
    terms: {
      publisher: 'Northside Clinics (sample)', dataset: 'outpatient-visits', version: '2026.11-synthetic', rowId: 'visit_id', rowNoun: 'visits',
      licence: 'Synthetic individual-level sample. Use only in aggregate; never attempt to identify a person.',
      columns: { visit_id: { role: 'identifier' }, patient_id: { role: 'identifier' }, district: { role: 'dimension' }, week: { role: 'dimension' }, age_band: { role: 'quasi-identifier' }, sex: { role: 'quasi-identifier' }, respiratory: { role: 'measure', unit: 'visits' } },
      rules: { aggregateOnly: true, minGroupSize: 11, minSensitiveCount: { respiratory: 5 }, maxGroupColumns: 3, groupable: ['district', 'week', 'age_band', 'sex'], measurable: ['respiratory'] }
    },
  }
};

const model = process.argv.includes('--model') ? process.argv[process.argv.indexOf('--model') + 1] : 'qwen2.5:7b';
const rowsBySite = { air: airRows(), clinic: clinicRows() };
const sampleQueries = { air: ['Average PM2.5 by district.'], clinic: ['Visits and respiratory visits by district.'] };

for (const [name, site] of Object.entries(sites)) {
  const result = packSite({ name, terms: site.terms, rows: rowsBySite[name], out: path.join(root, 'public', name), model, sampleQueries: sampleQueries[name] });
  console.log(`${name}: ${rowsBySite[name].length} rows, bundle ${result.bytes} bytes, ${result.integrity.slice(0, 22)}…`);
}
